import {pick,language} from './i18n.js';
import {renderMarkdown} from './ui.js';

const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;};
const $=id=>document.getElementById(id);
const names={search:['原文检索','Source search'],local:['本地模型','Local model'],deepseek:['DeepSeek 云端','DeepSeek cloud'],openai:['OpenAI 云端','OpenAI cloud']};
const face=()=>{const f=el('span','','orbit-face');f.setAttribute('aria-hidden','true');f.append(el('i'),el('b'));return f;};
const display=p=>pick(...names[p]);
const btn=(text,fn,cls='button compact')=>{const b=el('button',text,cls);b.type='button';b.onclick=fn;return b;};

export function installOrbit({api,go,context,openNote,notify}){
  const full=$('orbit-page'),settings=$('orbit-settings'),drawer=$('orbit-drawer'),fab=$('orbit-fab');
  let thread=crypto.randomUUID(),turns=[],threads=[],mode='',busy=false,config={provider:'search',model:''};
  let attached=null,draft='',serial=0,drawSettings=0,lastView='',lastLang='';
  const pane=el('section','','orbit-chat'),rail=el('aside','','orbit-rail');
  const convo=el('div','','orbit-turns');convo.setAttribute('role','log');
  pane.append(convo);
  const composer=el('form','','orbit-compose'),meta=el('div','','orbit-meta');
  const input=el('textarea');input.rows=2;input.maxLength=4000;input.id='orbit-prompt';
  const send=el('button','','button primary');send.type='submit';send.id='orbit-send';
  const sendRow=el('div','','orbit-actions'),consent=el('input');consent.type='checkbox';
  const consentLabel=el('label','','orbit-consent');consentLabel.append(consent,el('span'));
  composer.append(meta,input,consentLabel,sendRow);pane.append(composer);
  const historyBtn=btn('',()=>go('chat'));sendRow.append(historyBtn,send);
  const fabLabel=el('span');fab.replaceChildren(face(),fabLabel);
  const dock=el('div','','orbit-dock');drawer.append(dock);
  function setControls(){
    input.placeholder=pick('问一个问题，或接着上次的回答追问…','Ask about your library, or follow up…');
    input.setAttribute('aria-label',input.placeholder);
    send.textContent=busy?pick('正在查找与回答…','Working…'):pick('发送 ↑','Send ↑');
    send.disabled=busy;historyBtn.textContent=pick('完整对话 ↗','Full conversation ↗');historyBtn.hidden=mode!=='drawer';
    const cloud=['openai','deepseek'].includes(config.provider);
    consentLabel.hidden=!cloud;consentLabel.lastChild.textContent=pick('允许本次向云端发送问题、近期对话、角色说明和引用片段','Send this question, recent turns, role and cited excerpts to the cloud');
    meta.replaceChildren(btn(display(config.provider)+(config.model?' · '+config.model:''),()=>go('models'),'orbit-link'));
    if(attached){
      const badge=btn(attached.label+' ×',()=>{attached=null;setControls();},'orbit-scope');badge.title=pick('移除此页面上下文','Remove page context');meta.append(badge);
    }else meta.append(el('span',pick('当前角色知识库','Current role library')));
  }
  async function source(ref){
    if(ref.path.startsWith('people:')){
      const doc=await api('/api/agent/source?'+new URLSearchParams({path:ref.path}));
      const dlg=el('dialog','','orbit-source');dlg.append(el('h2',doc.title),el('pre',doc.text),btn(pick('关闭','Close'),()=>dlg.close()));
      document.body.append(dlg);dlg.onclose=()=>dlg.remove();dlg.showModal();
    }else{hideDrawer();await openNote(ref.path);}
  }
  function paint(){
    setControls();convo.replaceChildren();
    if(!turns.length&&!busy){
      const empty=el('div','','orbit-empty');
      empty.append(face(),el('h2',pick('想从哪条线索开始？','What would you like to explore?')),
        el('p',pick('星伴会在这个角色的知识库里找原文，再与你一起梳理。','Orbit finds passages in this role’s library and keeps their sources within reach.')));
      const seeds=attached?[pick('这页最重要的线索是什么？','What is the strongest clue on this page?'),pick('哪些说法需要再查证？','Which claims need verification?')]:
        [pick('我的角色关注什么？','What does my role focus on?'),pick('找出两篇相关笔记，并说明它们的联系。','Find two related notes and explain their connection.')];
      for(const seed of seeds)empty.append(btn(seed,()=>{input.value=seed;input.focus();},'orbit-seed'));convo.append(empty);
    }
    for(const turn of turns){
      const q=el('div',turn.question,'orbit-question'),reply=el('article','','orbit-answer');
      const response=el('div','','orbit-response');
      reply.append(el('small','Orbit · '+display(turn.provider)),response);
      if(turn.provider==='search'&&turn.sources.length){
        for(const [i,r] of turn.sources.slice(0,3).entries()){
          const paragraph=r.excerpt.split(/\n\s*\n/).map(p=>p.trim()).find(p=>p&&!p.startsWith('#')&&!p.startsWith('[[')&&!p.startsWith('---'))||r.excerpt;
          const preview=paragraph.replace(/\[\[([^\]]+)\]\]/g,(_,v)=>v.split('|').pop()).replace(/\[([^\]]+)\]\(https?:[^)]+\)/g,'$1');
          const card=el('div','','orbit-evidence');card.append(btn('['+(i+1)+'] '+r.title,()=>source(r).catch(e=>notify(e.message)),'orbit-link'),el('p',preview.slice(0,230)+(preview.length>230?'…':'')));
          response.append(card);
        }
      }else renderMarkdown(response,turn.answer,'',target=>{
        const r=turn.sources.find(r=>r.path===target||r.title===target);
        if(r)source(r).catch(e=>notify(e.message));else notify(pick('请从本次回答的来源中选择笔记。','Choose a note from the sources for this answer.'));
      },{images:false});
      for(const [i,r] of (turn.sources||[]).entries()){
        const ref=btn('['+(i+1)+'] '+r.title,()=>source(r).catch(e=>notify(e.message)),'orbit-ref');ref.title=r.excerpt;reply.append(ref);
      }
      convo.append(q,reply);
    }
    if(busy){convo.append(el('div',draft,'orbit-question'),el('p',pick('正在检索当前知识库…','Searching this library…'),'orbit-wait'));}
    requestAnimationFrame(()=>{convo.scrollTop=convo.scrollHeight;});
  }
  function showRail(){
    rail.replaceChildren(btn(pick('＋ 新对话','＋ New chat'),()=>{
      if(busy)return;serial++;thread=crypto.randomUUID();turns=[];attached=null;input.value='';paint();showRail();
    }));
    rail.append(el('small',pick('近期对话','Recent chats')));
    for(const row of threads){
      const b=btn(row.title,async()=>{
        if(busy)return;const rev=++serial;
        try{const loaded=await api('/api/agent/chats?thread='+row.id);if(rev!==serial)return;
          thread=row.id;turns=loaded;attached=null;input.value='';paint();showRail();}catch(e){notify(e.message);}
      },'orbit-thread');b.setAttribute('aria-current',String(row.id===thread));rail.append(b);
    }
  }
  async function refresh(){
    try{[config,threads]=await Promise.all([api('/api/agent/config'),api('/api/agent/chats')]);showRail();setControls();}catch(e){notify(e.message);}
  }
  composer.onsubmit=async e=>{
    e.preventDefault();const question=input.value.trim();if(!question||busy)return;
    const cloud=['openai','deepseek'].includes(config.provider);
    if(cloud&&!consent.checked){notify(pick('请先确认本次云端发送。','Confirm cloud processing for this message.'));return;}
    if(mode==='drawer'&&attached)followPage();
    const req={thread,request:crypto.randomUUID(),question,language,context:attached?.text||'',path:attached?.path||'',consent:consent.checked?config.provider:''};
    consent.checked=false;draft=question;input.value='';busy=true;paint();
    try{const reply=await api('/api/agent/ask',req);turns.push(reply);threads=await api('/api/agent/chats');showRail();}
    catch(err){input.value=question;notify(err.message);}
    finally{busy=false;paint();input.focus();}
  };
  input.onkeydown=e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();composer.requestSubmit();}};
  function hideDrawer(){drawer.hidden=true;if(mode==='drawer')mode='';}
  function followPage(){
    const page=context();attached={label:page.title||pick('当前页面','Current page'),path:page.path||'',text:page.text||page.title||''};
  }
  document.addEventListener('click',e=>{if(mode==='drawer'&&attached&&!drawer.contains(e.target))setTimeout(()=>{if(mode==='drawer'&&attached){followPage();setControls();}},250);});
  function sidebar(){
    if(lastView==='chat'){input.focus();return;}
    followPage();
    drawer.hidden=false;mode='drawer';dock.replaceChildren(pane);paint();refresh();input.focus();
  }
  fab.onclick=()=>drawer.hidden?sidebar():hideDrawer();
  const close=btn('×',hideDrawer,'orbit-close');close.setAttribute('aria-label','Close');
  const head=el('header','','orbit-drawer-head');head.append(face(),el('strong','Orbit'),close);drawer.prepend(head);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!drawer.hidden)hideDrawer();});
  async function configure(){
    const revision=++drawSettings;
    settings.replaceChildren(el('p',pick('读取配置…','Loading settings…')));
    try{
      const [cfg,setup,models]=await Promise.all([api('/api/agent/config'),api('/api/setup'),api('/api/models')]);
      if(revision!==drawSettings)return;
      config=cfg;const box=el('div','','orbit-settings-grid'),card=el('section','','orbit-card'),tools=el('section','','orbit-card');
      card.append(el('h2',pick('对话模型','Conversation model')),el('p',pick('这项选择应用于本角色的对话页和侧边助手。','This role uses the same model in chat and in the sidebar.')));
      const select=el('select');select.id='orbit-provider';for(const key of Object.keys(names))select.append(new Option(display(key),key));select.value=cfg.provider;
      const field=(text,control)=>{const l=el('label',text);l.append(control);return l;};card.append(field(pick('处理方式','Provider'),select));
      const fields=el('div');let model,key;
      function change(){
        fields.replaceChildren();const p=select.value;
        if(p==='search'){fields.append(el('p',pick('离线返回匹配的原文和出处。配置模型后可综合回答。','Find passages offline. Choose a model to synthesize an answer.')));return;}
        model=el(p==='local'?'select':'input');model.id='orbit-model';
        if(p==='local'){
          for(const m of models.models)model.append(new Option(m,m));
          if(cfg.provider===p&&models.models.includes(cfg.model))model.value=cfg.model;
          if(!models.models.length)fields.append(el('p',pick('尚未检测到模型，请先启动 Ollama 或 LM Studio。','Start Ollama or LM Studio and load a model.')));
          fields.append(btn(pick('重新检测','Detect again'),configure));
        }else{
          model.value=cfg.provider===p?cfg.model:(p==='deepseek'?'deepseek-flash':'');model.placeholder=pick('输入账号可用的模型 ID','A model ID available to your account');
          key=el('input');key.type='password';key.autocomplete='off';key.placeholder=cfg.credentials[p]?pick('已有凭据，留空以继续使用','Key configured; leave blank to keep it'):pick('输入 API Key','Enter API key');
          if(window.cosmoDesktop){
            fields.append(field('API Key',key));
            if(cfg.credentials[p])fields.append(btn(pick('移除保存的密钥','Remove stored key'),async()=>{await window.cosmoDesktop.credential(p,'');await configure();}));
          }else fields.append(el('p',pick('从环境变量读取 API Key，或在桌面 App 中保存。','Set the provider API key in the environment or save it in the desktop app.')));
          fields.append(el('small',pick('每次云端发送都由你确认。','Each cloud request requires your confirmation.')));
        }
        fields.append(field(pick('模型','Model'),model));
      }
      select.onchange=change;change();card.append(fields);
      card.append(btn(pick('保存配置','Save configuration'),async()=>{
        try{
          const p=select.value,m=p==='search'?'':model.value.trim();
          if(p!=='search'&&!m)throw Error(pick('请选择或输入模型','Choose or enter a model'));
          if(['openai','deepseek'].includes(p)&&key?.value){await window.cosmoDesktop.credential(p,key.value.trim());key.value='';}
          config=await api('/api/agent/config',{provider:p,model:m});notify(pick('已保存本角色的配置','Settings saved for this role'));await configure();
        }catch(e){notify(e.message);}
      },'button primary'));
      tools.append(el('h2',pick('连接外部 Agent','Connect another agent')),el('p',pick('为当前角色生成只读连接。可搜索笔记、读取原文、查看关系和查询人物。','Give an agent read-only access to this role’s notes, sources, links and people.')));
      const out=el('textarea');out.readOnly=true;out.rows=6;out.setAttribute('aria-label','Agent configuration');
      const win=/windows/i.test(navigator.userAgent),quote=s=>"'"+s.replaceAll("'",win?"''":"'\\''")+"'";
      const mcp=JSON.stringify({mcpServers:{cosmoself:setup.mcp}},null,2);
      const cli=(win?'& ':'')+[setup.mcp.command,'-X','utf8',setup.mcp.args.at(-1).replace(/mcp_archive\.py$/,'knowledge_cli.py'),'--vault',setup.vault,'--state',setup.mcp.env.KNOWLEDGE_STATE,'search',pick('关键词','keyword')].map(quote).join(' ');
      const buttons=el('div','','orbit-actions');
      buttons.append(btn('MCP JSON',()=>out.value=mcp),btn('CLI',()=>out.value=cli),btn(pick('复制','Copy'),async()=>{try{await navigator.clipboard.writeText(out.value);notify(pick('已复制','Copied'));}catch{out.focus();out.select();}}));
      out.value=mcp;tools.append(buttons,out);box.append(card,tools);settings.replaceChildren(box);
    }catch(e){settings.replaceChildren(el('p',e.message),btn(pick('重试','Retry'),configure));}
  }
  function view(id){
    const changed=lastView!==id||lastLang!==language;lastView=id;lastLang=language;
    full.hidden=id!=='chat';settings.hidden=id!=='models';fab.hidden=['chat','models'].includes(id);
    fabLabel.textContent=pick('星伴','Orbit');fab.title=pick('与当前页面对话','Ask about this page');
    if(!changed)return;
    if(id==='chat'){hideDrawer();mode='full';full.replaceChildren(rail,pane);paint();showRail();refresh();}
    else if(id==='models'){hideDrawer();configure();}
    else if(!drawer.hidden){sidebar();}
  }
  return {view,sidebar};
}
