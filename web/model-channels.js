import {pick} from './i18n.js';

export function installModelChannels({api, notify, openLibrary}) {
  const byId=id=>document.getElementById(id);
  const dialog=byId('model-channel-dialog'), select=byId('runtime-model');
  let channel, revision=0;
  const providers={
    ollama:{name:'Ollama', url:'https://docs.ollama.com/quickstart', help:()=>pick('启动 Ollama，下载并加载一个本机模型。选好后，打开笔记并点击「询问本地模型」。','Start Ollama and install a local model. Choose it here, open a note, then select Ask a local model.')},
    lm:{name:'LM Studio', url:'https://lmstudio.ai/docs/developer/openai-compat', help:()=>pick('在 LM Studio 的 Developer 页面启动本地服务器并加载模型。在这里重新检测后选中模型，即可对打开的笔记提问。','In LM Studio, open Developer, load a model and start the local server. Detect the model here, then ask a question inside a note.')},
    harness:{name:'DeepSeek Harness', url:'https://github.com/deepseek-ai/deepseek-harness', help:()=>pick('安装 dsh，选择本机模型，生成启动命令，在终端运行。Harness 可通过只读 MCP 搜索、读取笔记和查询关联。','Install dsh, choose a local model and generate a launch command to run in your terminal. Harness can search, read and follow related notes over read-only MCP.')}
  };
  async function detect() {
    const request=++revision, provider=providers[channel], harness=channel==='harness';
    byId('runtime-command').hidden=true;
    byId('runtime-title').textContent=provider.name;
    byId('runtime-help').textContent=provider.help();
    byId('runtime-doc').href=provider.url;
    byId('runtime-endpoint').textContent='';
    byId('runtime-status').textContent=pick('正在检测本机服务…','Detecting local services…');
    const action=byId('runtime-action');
    action.textContent=harness?(window.cosmoDesktop?pick('连接并启动 Harness','Connect & launch Harness'):pick('生成启动命令','Generate launch command')):pick('使用此模型，打开知识库','Use model and open library');
    select.replaceChildren();action.disabled=true;
    try {
      const [setup,result]=await Promise.all([api('/api/setup'),api('/api/models')]);
      if(request!==revision || !dialog.open)return;
      const models=result.models.filter(m=>harness || (channel==='lm')===m.startsWith('Local API · '));
      select.replaceChildren(...models.map(m=>new Option(m,m)));
      const preferred=localStorage.getItem('cosmos-ollama-model');
      if(models.includes(preferred)) select.value=preferred;
      byId('runtime-endpoint').textContent=harness?'stdio · MCP':channel==='lm'?'127.0.0.1:'+setup.model_port+'/v1':'127.0.0.1:11434';
      const status=models.length?pick('检测到 '+models.length+' 个本机模型',models.length+' local model(s) detected'):pick('尚未检测到可用模型','No local models detected');
      byId('runtime-status').textContent=harness?(setup.harness_cli?pick('已发现 dsh','dsh detected'):pick('未在服务路径发现 dsh','dsh unavailable on service PATH'))+' · '+status:status;
      action.disabled=!models.length;
    } catch(e){if(request===revision)byId('runtime-status').textContent=e.message;}
  }
  for(const button of document.querySelectorAll('[data-runtime]')){
    button.onclick=()=>{channel=button.dataset.runtime;dialog.showModal();detect();};
  }
  byId('runtime-recheck').onclick=detect;
  byId('runtime-close').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>revision++);
  select.onchange=()=>{byId('runtime-command').hidden=true;};
  byId('runtime-action').onclick=async()=>{
    const model=select.value;
    if(!model)return;
    if(channel!=='harness'){localStorage.setItem('cosmos-ollama-model',model);dialog.close();await openLibrary();return;}
    const request=revision;
    try{
      const result=await api('/api/setup/harness',{model});
      if(request!==revision || model!==select.value)return;
      const field=byId('runtime-command');field.value=result.command;field.hidden=false;
      if(window.cosmoDesktop){await window.cosmoDesktop.harness();byId('runtime-status').textContent=pick('已启动本机 Harness','Local Harness launched');}else field.select();
    }catch(e){notify(e.message);}
  };
}
