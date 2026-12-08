import {pick,language} from './i18n.js';

export async function installDesktop(canSwitch,beginWalkthrough){
  const api=window.cosmoDesktop;if(!api)return;
  const el=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e;};
  const btn=(text,fn)=>{const b=el('button',text,'button compact');b.type='button';b.onclick=async()=>{
    b.disabled=true;try{await fn();}catch(e){message.textContent=e.message;}finally{b.disabled=false;}
  };return b;};
  const dialog=el('dialog');dialog.id='desktop-manager';document.body.append(dialog);
  const message=el('p');message.id='desktop-message';message.setAttribute('role','status');
  const header=el('header'), heading=el('h2');header.append(heading,btn('×',()=>dialog.close()));
  const tabs=el('div','','actions'),body=el('div');
  dialog.append(header,tabs,message,body);
  const chip=btn('',()=>show());chip.id='desktop-switch';
  document.querySelector('.brand').after(chip);
  let data=await api.profiles(),tab='profiles',timer=0;
  const refreshChip=()=>{const name=data.list.find(p=>p.id===data.active)?.name;
    chip.textContent=(pick('角色与知识库','Roles & libraries'))+' · '+name;};
  if(data.welcome){
    const intro=el('dialog');intro.id='cosmo-intro';intro.className='orbit-intro';
    const art=el('div','','orbit-intro-art');art.setAttribute('aria-hidden','true');art.append(el('i'),el('b'),el('span'));
    const title=el('h2',pick('从一颗星，开始你的宇宙','Start with a single star'));
    const copy=el('p',pick('跟随乔布斯的笔记认识星图，或直接建立属于你的角色和知识库。','Explore the Jobs archive, or begin with a role and a library of your own.'));
    const start=btn(pick('开始我的角色','Start my own role'),async()=>{
      await api.welcomeDone(true);data.tourPending=true;intro.close();show();const input=body.querySelector('[name=role-name]');input.scrollIntoView({block:'center'});input.focus();
    });start.classList.add('primary');
    const explore=btn(pick('浏览乔布斯示例','Explore the Jobs archive'),async()=>{await api.welcomeDone(true);intro.close();beginWalkthrough();});
    const actions=el('div','','actions');actions.append(start,explore);
    intro.append(art,title,copy,actions);document.body.append(intro);intro.showModal();
    intro.addEventListener('cancel',()=>api.welcomeDone());
  }
  if(!data.welcome && data.tourPending)beginWalkthrough();
  refreshChip(); new MutationObserver(refreshChip).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  function show(which='profiles'){
    if(!dialog.open)dialog.showModal();
    tab=which;heading.textContent=pick('我的工作区','My workspace');message.textContent='';
    tabs.replaceChildren(btn(pick('角色与知识库','Roles & libraries'),()=>show()),btn(pick('组件与 CLI','Components & CLIs'),()=>show('tools')));
    clearInterval(timer);
    if(tab==='profiles')renderProfiles();
    else{renderTools();timer=setInterval(()=>renderTools().catch(e=>message.textContent=e.message),700);}
  }
  dialog.addEventListener('close',()=>clearInterval(timer));api.onManage(()=>show());
  function renderProfiles(){
    body.replaceChildren();
    for(const p of data.list){
      const row=el('div','','row group');row.append(el('strong',p.name));
      if(p.id===data.active)row.append(el('span',pick('当前角色','Current role')));
      else row.append(btn(pick('进入','Open'),async()=>{if(canSwitch())await api.switch(p.id);}));
      body.append(row);
    }
    body.append(btn(pick('在文件夹中查看当前知识库','Show current library in folder'),()=>api.reveal()));
    body.append(el('h3',pick('创建我的角色库','Create my role library')));
    const form=el('form');
    const name=el('input');name.required=true;name.maxLength=70;name.name='role-name';
    const role=el('textarea');role.rows=2;role.maxLength=2000;
    const lang=el('select');lang.append(new Option('简体中文','zh'),new Option('English','en'));lang.value=language==='en'?'en':'zh';
    const target=el('select');target.append(new Option(pick('新建空白知识库','Create a new library'),'new'),new Option(pick('选择已有 Markdown / Obsidian 文件夹','Choose an existing Markdown / Obsidian folder'),'existing'));
    for(const [title,input] of [[pick('姓名或角色名','Name or role'),name],[pick('身份、关注的问题或偏好','Role, interests or preferences'),role],[pick('语言','Language'),lang],[pick('知识库','Library'),target]]){
      const label=el('label',title);label.append(input);form.append(label);
    }
    const submit=el('button',pick('开始使用我的角色','Start using my role'),'button primary');submit.type='submit';
    form.append(submit);form.onsubmit=async e=>{
      e.preventDefault();if(!canSwitch())return;submit.disabled=true;
      try{await api.create({name:name.value,role:role.value,language:lang.value,existing:target.value==='existing'});}
      catch(ex){message.textContent=ex.message;}finally{submit.disabled=false;}
    };body.append(form);
  }
  const names={codex:'Codex','lark-cli':'Feishu / Lark',tmeet:'Tencent Meeting',dsh:'DeepSeek Harness',ollama:'Ollama',lms:'LM Studio',model:'Qwen 2.5 · 1.5B (Ollama)'};
  const labels={prepare:['准备中','Preparing'],download:['下载中','Downloading'],install:['正在配置','Configuring'],done:['已完成','Ready'],installer:['安装包已下载','Installer downloaded'],failed:['失败，可重试','Failed · retry available']};
  let stamp='';
  async function renderTools(){
    const all=await api.components();if(!dialog.open||tab!=='tools')return;
    const key=JSON.stringify(all)+language;if(key===stamp&&body.dataset.mode==='tools')return;
    stamp=key;body.dataset.mode='tools';body.replaceChildren(el('p',pick('按需安装。浏览示例和写文档可以完全离线。','Install only what you use. Browsing the sample and writing notes both work offline.')));
    const portLabel=el('label',pick('LM Studio 本机端口','LM Studio local port'));
    const port=el('input');port.type='number';port.min='1';port.max='65535';port.value=data.modelPort;
    portLabel.append(port);body.append(portLabel,btn(pick('应用端口并重连','Apply port and reconnect'),()=>canSwitch()&&api.modelPort(Number(port.value))));
    for(const t of all){
      const box=el('section','','group'),row=el('div','','row');row.append(el('strong',names[t.id]),el('small',t.phase?pick(...labels[t.phase]):t.location?pick('已连接','Connected'):pick('可选','Optional')));
      box.append(row);if(t.location)box.append(el('small',t.location));
      const busy=['prepare','download','install'].includes(t.phase);
      if(busy){const progress=el('progress');if(t.total){progress.max=t.total;progress.value=t.bytes;}box.append(progress);}
      if(t.bytes)box.append(el('small',Math.round(t.bytes/1048576)+' MB'+(t.total?' / '+Math.ceil(t.total/1048576)+' MB':'')));
      if(t.detail)box.append(el('small',t.detail));
      const actions=el('div','','actions');
      if(!busy && (!t.location||t.phase==='failed'))actions.append(btn(t.phase==='failed'?pick('重试','Retry'):pick('下载并准备','Download & prepare'),()=>api.install(t.id)));
      if(t.installer)actions.append(btn(pick('打开官方安装包','Open vendor installer'),()=>api.installer(t.id)));
      if(t.id!=='model')actions.append(btn(pick('连接已有 CLI','Link installed CLI'),()=>canSwitch()&&api.link(t.id)));
      box.append(actions);body.append(box);
    }
  }
  dialog.addEventListener('close',()=>{body.dataset.mode='';});
  tabs.addEventListener('click',()=>{body.dataset.mode='';});
  const guide=document.getElementById('setup-guide');
  if(guide){const link=btn(pick('管理组件与 CLI','Manage components & CLIs'),()=>{guide.close();show('tools');});guide.prepend(link);}
}

/** Walk through real navigation controls. Re-resolve targets when navigation redraws. */
export function installWalkthrough(canSwitch) {
  const steps = [
    ['library','打开本地知识库','Open your library','在这里读写 Markdown 笔记，也能找到每篇笔记的原始链接。','Read and edit Markdown notes here, or follow a link back to its source.'],
    ['graph','进入我的宇宙','Explore My Universe','点进一个星群，沿着连线找到与它相关的笔记。','Enter a cluster and follow a connection to a related note.'],
    ['contacts','找到合作的人','Explore your network','从团队或组织进入人物档案，查看合作事件和出处。','Open a group, then a person to see collaborations and their sources.'],
    ['models','选择回答方式','Choose how to answer','原文检索开箱可用。在这里选择 Ollama、LM Studio 或单独授权云端模型。','Passage search works immediately. Select Ollama, LM Studio or an optional cloud provider here.'],
    ['chat','问自己的知识库','Ask your library','试着问一个问题，再点回答下方的引用回到笔记。右下角的星伴也能围绕当前页面回答。','Ask a question and open a citation beneath the answer. Orbit can also work beside the page you are reading.']
  ];
  const button=(text,fn)=>{const b=document.createElement('button');b.type='button';b.className='button compact';b.textContent=text;b.onclick=fn;return b;};
  const entry=button('',()=>begin());
  entry.id='product-walk';
  const label=()=>entry.textContent=pick('产品导览','Product tour');
  label();
  document.querySelector('.brand').after(entry);
  new MutationObserver(label).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  let current=null;
  function begin() {
    if(current || !canSwitch())return;
    const focus=document.activeElement;
    const layer=document.createElement('div');layer.className='walk-layer';
    const ring=document.createElement('div');ring.className='walk-target';
    const card=document.createElement('section');card.className='walk-card';card.setAttribute('role','dialog');
    card.setAttribute('aria-labelledby','walk-title');
    const counter=document.createElement('small'),title=document.createElement('h2'),copy=document.createElement('p');
    title.id='walk-title';const actions=document.createElement('div');actions.className='actions';
    const skip=button(pick('退出导览','Skip tour'),()=>end(true));
    const back=button(pick('上一步','Back'),()=>draw(index-1));
    const next=button('',()=>target()?.click());next.classList.add('primary');
    const announce=document.createElement('div');announce.setAttribute('aria-live','polite');announce.append(counter,title,copy);
    actions.append(skip,back,next);card.append(announce,actions);layer.append(ring,card);document.body.append(layer);
    let index=0,raf=0,prev='',advanceTimer;
    const target=()=>document.querySelector('#navigation [data-view="'+steps[index][0]+'"]');
    const controls=new AbortController();
    function layout(){
      const t=target();
      if(t){
        const r=t.getBoundingClientRect(),cw=card.offsetWidth,ch=card.offsetHeight;
        const key=[r.x,r.y,r.width,r.height,innerWidth,innerHeight,cw,ch].join(',');
        if(key!==prev){
          prev=key;Object.assign(ring.style,{left:(r.left-3)+'px',top:(r.top-3)+'px',width:(r.width+6)+'px',height:(r.height+6)+'px'});
          const fits=r.right+cw+24<innerWidth;
          card.style.left=Math.max(8,Math.min(innerWidth-cw-8,fits?r.right+15:r.left))+'px';
          card.style.top=Math.max(8,Math.min(innerHeight-ch-8,fits?r.top-12:r.bottom+10))+'px';
        }
      }
      raf=requestAnimationFrame(layout);
    }
    function draw(i){
      index=i;prev='';const s=steps[i];
      counter.textContent=pick('产品导览','Product tour')+' · '+(i+1)+' / '+steps.length;
      title.textContent=pick(s[1],s[2]);copy.textContent=pick(s[3],s[4]);back.disabled=i===0;
      next.textContent=i===steps.length-1?pick('打开对话并完成','Open chat & finish'):pick('打开并继续','Open & continue');
      target()?.scrollIntoView({block:'nearest'});next.focus({preventScroll:true});
    }
    function end(restore){
      clearTimeout(advanceTimer);cancelAnimationFrame(raf);controls.abort();layer.remove();current=null;
      if(window.cosmoDesktop)window.cosmoDesktop.tourDone().catch(console.error);
      if(restore&&focus?.isConnected)focus.focus({preventScroll:true});
    }
    document.addEventListener('click',event=>{
      const matched=event.target.closest('#navigation [data-view]');
      if(matched===target() && matched){
        clearTimeout(advanceTimer);
        advanceTimer=setTimeout(()=>index===steps.length-1?end(false):draw(index+1),100);
      }else if(!card.contains(event.target)){event.preventDefault();event.stopImmediatePropagation();}
    },{capture:true,signal:controls.signal});
    document.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();end(true);}
      if(event.key==='Tab'){const buttons=[skip,back,next].filter(b=>!b.disabled);
        const i=buttons.indexOf(document.activeElement);event.preventDefault();
        buttons[(i+(event.shiftKey?-1:1)+buttons.length)%buttons.length].focus();}
    },{capture:true,signal:controls.signal});
    current=layer;draw(0);layout();
  }
  return begin;
}
