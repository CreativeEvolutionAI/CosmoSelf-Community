import {language,pick,t} from './i18n.js';

const el=id=>document.getElementById(id);
const cliHelp={
  codex:['Codex','codex login','codex'],
  lark:['Feishu / Lark','lark-cli auth login --domain vc,minutes,note,docs','lark-cli'],
  tencent:['Tencent Meeting','tmeet auth login','tmeet']
};
const installation={
  codex:'https://github.com/openai/codex',
  lark:'https://github.com/larksuite/cli',
  tencent:'https://meeting.tencent.com/meeting-cli/index.html'
};
const statusText=key=>({
  ready:pick('已验证登录','Signed in'), login:pick('需要登录','Sign-in needed'),
  checking:pick('正在检查登录','Checking sign-in'), missing:pick('未发现 CLI','CLI not found'),unavailable:pick('暂时无法验证','Could not verify'),
  demo:pick('演示库','Demo workspace')
})[key];
const noteModelHelp=()=>pick('启动 Ollama 或 LM Studio 的本地服务并加载模型，再点「重新检测」。也可在支持 MCP 的助手中使用笔记。','Load a local model in Ollama or LM Studio, start its local server and detect again. You can also use your notes in a desktop assistant that supports MCP.');

export function installGuide({api,notify,applyLanguage,openLibrary,getRecord}){
  const dialog=el('setup-guide'),askDialog=el('ask-dialog');
  let config=null, modelList=[], request=0, askRequest=0, selectedNote=null;
  const checks=new Map();
  let loginWatch=0;
  dialog.addEventListener('close',()=>loginWatch++);
  const seenKey=()=> 'cosmos-guide-v1:'+config.vault;
  function show(){
    if(!dialog.open) dialog.showModal();
    load();
  }
  function finish(){
    if(config) localStorage.setItem(seenKey(),'1');
    dialog.close();
  }
  function draw(){
    if(!config) return;
    el('guide-lang').value=language;
    el('guide-vault').textContent=config.vault;
    el('guide-vault-help').textContent=config.demo
      ?pick('打开乔布斯公开档案，从时间线进入 Macintosh 团队、产品决策和史料。带有「模拟」标记的内容为教学练习。','Explore the Steve Jobs public archive. Start with the timeline, follow a collaborator and check the source. Simulations are labeled as study exercises.')
      :pick('可以直接阅读、搜索和编辑 Markdown。桌面版可在左上角切换角色和知识库。','Read, search and edit your Markdown immediately. In the desktop app, switch workspaces above the sidebar.');
    const rows=[];
    for(const key of ['codex','lark','tencent','history','files']){
      const tool=cliHelp[key],row=document.createElement('div');row.className='guide-source';
      const label=document.createElement('label'),toggle=document.createElement('input');
      toggle.type='checkbox';toggle.checked=config.enabled.includes(key);toggle.disabled=config.demo || Boolean(tool && !config.cli[key] && !toggle.checked);
      label.append(toggle,document.createTextNode(tool?tool[0]:key==='history'?pick('历史会议笔记','Historical meeting notes'):pick('本机文件链接','Local file links')));
      toggle.onchange=async()=>{
        toggle.disabled=true;
        try{config=await api('/api/setup/schedule',{source:key,enabled:toggle.checked});}
        catch(e){notify(e.message);}
        draw();
      };
      row.append(label);
      if(tool){
        const detail=document.createElement('small');
        detail.textContent=config.demo?statusText('demo'):(!config.cli[key]?statusText('missing')+' · '+tool[2]:(statusText(checks.get(key)) || pick('已发现 CLI','CLI detected'))+' · '+tool[1]);
        row.append(detail);
        if(!config.demo && !config.cli[key]){
          const link=document.createElement('a');
          link.href=installation[key];link.target='_blank';link.rel='noopener noreferrer';
          link.textContent=pick('安装说明','Install guide');row.append(link);
        }
        if(config.cli[key] && !config.demo){
          const check=document.createElement('button');check.type='button';check.className='button compact';check.textContent=t('setupCheck');
          check.disabled=checks.get(key)==='checking';
          check.onclick=()=>checkSignIn(key,request);
          row.append(check);
          if(['login','unavailable'].includes(checks.get(key))){
            const login=document.createElement('button');login.type='button';login.className='button compact';
            login.textContent=pick('登录','Sign in');
            login.onclick=async()=>{
              login.disabled=true;
              try{
                await api('/api/setup/login',{source:key});
                notify(pick('请在官方页面完成登录，随后自动复查','Complete provider sign-in. The guide will check again.'));
                const watch=++loginWatch;
                const poll=async(left)=>{
                  if(watch!==loginWatch || !dialog.open || !left) return;
                  try{
                    const {status}=await api('/api/setup/check',{source:key});
                    if(watch!==loginWatch) return;
                    checks.set(key,status);draw();
                    if(status==='ready') return;
                  }catch{ /* A temporary status failure can be retried. */ }
                  setTimeout(()=>poll(left-1),8000);
                };
                setTimeout(()=>poll(12),8000);
              }catch(e){notify(e.message);login.disabled=false;}
            };
            row.append(login);
          }
        }
      }
      rows.push(row);
    }
    const hint=document.createElement('p');hint.className='soft-copy';
    hint.textContent=pick('勾选后每 30 分钟检查。已登录的 CLI 会自动复用授权。ChatGPT、Claude 和 Gemini 导出文件可在「渠道与同步」导入。','Select a source for checks every 30 minutes. Existing CLI sign-ins are reused. Import ChatGPT, Claude or Gemini exports in Channels & sync.');
    el('guide-sources').replaceChildren(hint,...rows);
    const selector=el('guide-harness-model'),last=selector.value;
    selector.replaceChildren(...modelList.map(v=>new Option(v,v)),new Option(pick('沿用 Harness 当前模型','Use current Harness model'),''));
    if(modelList.includes(last))selector.value=last;
    el('guide-models').textContent=modelList.length
      ? pick('已发现本机模型：','Installed local models: ')+modelList.join(', ')+pick('。打开一篇笔记，点击「询问本地模型」。','. Open a note and choose Ask a local model.')
      :noteModelHelp();
  }
  async function checkSignIn(key,id){
    checks.set(key,'checking');draw();
    let status;
    try{({status}=await api('/api/setup/check',{source:key}));}
    catch{status='unavailable';}
    if(id===request){checks.set(key,status);draw();}
  }
  async function load(){
    const id=++request;
    try{
      const [workspace,models]=await Promise.all([api('/api/setup'),api('/api/models')]);
      if(id!==request) return;
      config=workspace;modelList=models.models;draw();
      if(!config.demo){
        for(const key of Object.keys(cliHelp)){
          if(config.cli[key]) void checkSignIn(key,id);
        }
      }
    }catch(e){notify(e.message);}
  }
  el('guide-open').onclick=show;
  el('guide-close').onclick=finish;
  dialog.addEventListener('cancel',e=>{e.preventDefault();finish();});
  el('guide-start').onclick=()=>{finish();openLibrary();};
  el('guide-refresh').onclick=()=>{checks.clear();load();};
  el('guide-lang').onchange=()=>{applyLanguage(el('guide-lang').value);draw();};
  el('guide-harness').onclick=async()=>{
    try{
      const result=await api('/api/setup/harness',{model:el('guide-harness-model').value});
      const field=el('guide-harness-command');field.hidden=false;field.value=result.command;field.select();
      notify(pick('已生成配置。在终端执行所选命令。','Configuration ready. Run the selected command in your terminal.'));
    }catch(e){notify(e.message);}
  };
  el('guide-mcp').onclick=async()=>{
    if(!config) return;
    try{await navigator.clipboard.writeText(JSON.stringify({mcpServers:{cosmos:config.mcp}},null,2));notify(pick('已复制 MCP 配置','MCP configuration copied'));}
    catch{notify(pick('请查看 README 的 MCP 配置步骤','See the MCP instructions in the README'));}
  };
  el('ask-open').onclick=async()=>{
    selectedNote=getRecord();if(!selectedNote) return;
    const id=++askRequest;
    el('ask-title').textContent=selectedNote.title;
    el('ask-question').value='';el('ask-response').textContent=t('loading');el('ask-model').replaceChildren();
    el('ask-send').disabled=true;askDialog.showModal();
    try{
      const {models}=await api('/api/models');if(id!==askRequest) return;
      el('ask-model').replaceChildren(...models.map(m=>new Option(m,m)));
      const previous=localStorage.getItem('cosmos-ollama-model');
      if(models.includes(previous)) el('ask-model').value=previous;
      el('ask-response').textContent=models.length?'':noteModelHelp();el('ask-send').disabled=!models.length;
    }catch(e){if(id===askRequest) el('ask-response').textContent=e.message;}
  };
  el('ask-close').onclick=()=>askDialog.close();
  askDialog.addEventListener('close',()=>{askRequest++;});
  el('ask-send').onclick=async()=>{
    const question=el('ask-question').value.trim();if(!question){el('ask-question').focus();return;}
    const model=el('ask-model').value,id=++askRequest;
    localStorage.setItem('cosmos-ollama-model',model);el('ask-send').disabled=true;el('ask-response').textContent=t('loading');
    try{const answer=await api('/api/models/ask',{model,question,path:selectedNote.path,language});
      if(id===askRequest) el('ask-response').textContent=answer.answer;}
    catch(e){if(id===askRequest) el('ask-response').textContent=e.message;}
    finally{if(id===askRequest) el('ask-send').disabled=false;}
  };
  api('/api/setup').then(workspace=>{
    config=workspace;
    if(config.demo && !localStorage.getItem('archive-language')) applyLanguage(config.demo_language || 'en');
    document.documentElement.classList.toggle('demo-workspace', config.demo);
    if(window.cosmoDesktop || localStorage.getItem(seenKey()) || (location.hash && location.hash!=='#view=graph')) return;
    const opening=el('cosmos-opening');
    if(opening.open) opening.addEventListener('close',show,{once:true});
    else show();
  }).catch(e=>notify(e.message));
}
