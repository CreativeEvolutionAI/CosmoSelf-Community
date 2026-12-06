import {distinctRoutes} from './contacts-layout.js';
import {ContactsSky} from './contacts-sky.js';
import {action,icon,node,renderMarkdown} from './ui.js';
import {pick,t,locale} from './i18n.js';

const $=id=>document.getElementById(id);
const entry=(id,zh,en,color,match)=>({id,zh,en,color,match});
const relationFamilies=[
  entry('team','团队与同事','Team & colleagues','#9cb7ff',/团队|同事|实习|雇员|\b(team|colleagues?)\b/i),
  entry('collaboration','合作与共创','Collaboration','#95dece',/合作|协作|共创|共同作者|专业服务|\b(collaboration|collaborators?|co-creation)\b/i),
  entry('customer','客户与产品','Clients & product','#f4ba91',/客户|用户|产品反馈/),
  entry('capital','投资与金融','Investment & finance','#dbc58b',/投资|金融|基金|investment/i),
  entry('network','引荐与渠道','Introductions & channels','#d1b0f5',/引荐|渠道|推广|资源/),
  entry('learning','学术与顾问','Research & advisors','#9dcfe9',/学术|导师|顾问|研究|访谈|教育|\b(advisors?|mentors?|research)\b/i),
  entry('community','朋友与社群','Friends & community','#f0b0c9',/朋友|友人|亲属|家人|同学|校友|同行|社群|活动/),
  entry('links','交流与线索','Contacts & leads','#acbcd3',/.*/),
];
const orgFamilies=[
  entry('investment','投资与基金','Investment & funds','#c1b1f6',/投资|基金|VC|PE|CVC|创投/i),
  entry('finance','银行与金融','Banking & finance','#eac496',/银行|金融|证券|信托|保险/),
  entry('education','高校与研究','Education & research','#9ecdec',/高校|学院|大学|教育|研究|科研/),
  entry('community','协会与社群','Associations & communities','#daaecf',/协会|社群|校友|社团|社区|联盟|生态|企业网络/),
  entry('creative','影视与创意工作室','Film & creative studios','#eed19f',/影视|动画制作|创意工作室|film studio|animation studio|media company/i),
  entry('company','科技与产业公司','Technology & industry','#93d9c6',/公司|企业|产业组织|AI机构|制造|航天|technology company|semiconductor/i),
  entry('public','政府与园区','Public sector & parks','#a6b9ed',/政府|政务|园区|事业单位|地方/),
  entry('services','专业服务与媒体','Services & media','#e6b8ad',/服务|出版|媒体|法律|专利/),
  entry('other','其他与待分类','Other & unclassified','#b6bfd4',/.*/),
];
const special={
  reference:entry('reference','知识参考人物','Reference profiles','#b8b4d5'),
  untyped:entry('untyped','机构类型待补','Organization type unspecified','#aab6c8'),
  none:entry('none','未记录机构','No organization recorded','#a8b7c5'),
};
const nameOf=g=>pick(g.zh,g.en);
const countPeople=n=>pick(n+' 人',n+' people');
const distinct=items=>[...new Set(items)];
const formatCount=n=>n.toLocaleString(locale());
const emptyState=()=>({group:'',sub:'',person:'',query:''});
const sections=(root,title)=>{
  const s=node('section','map-section contact-section');s.append(node('h4','',title));root.append(s);return s;
};
function row(parent,title,subtitle,click,color,glyph=''){
  const b=node('button','map-list-row contact-row');b.type='button';b.title=[title,subtitle].filter(Boolean).join(' · ');
  const marker=glyph?icon(glyph):node('i','map-swatch');if(color)marker.style.setProperty('--swatch',color);
  b.append(marker,node('span','map-list-label',title));
  if(subtitle)b.append(node('small','',subtitle));
  b.onclick=click;parent.append(b);return b;
}
const ordered=people=>[...people].sort((a,b)=>(b.score||0)-(a.score||0)||a.name.localeCompare(b.name,locale()));
function figures(panel,rows){
  const grid=node('dl','map-figures');
  for(const [label,count] of rows){const cell=node('div');cell.append(node('dt','',label),node('dd','',formatCount(count)));grid.append(cell);}
  panel.append(grid);
}
const eventDate=e=>e.date||e.name.match(/^(\d{4}-\d{2}(?:-\d{2})?)/)?.[1]||'';

export class ContactsUniverse {
  constructor({api,openGraph}){
    this.api=api;this.openGraph=openGraph;this.state=emptyState();this.dimension='relation';this.trail=[];
    this.panel=$('contacts-panel');this.noteDialog=$('contact-reader');this.details=new Map();this.requests=0;this.noteSeq=0;
    this.sky=new ContactsSky(item=>this.follow(item),()=>this.back());
    $('contacts-by-relation').onclick=()=>this.setDimension('relation');
    $('contacts-by-org').onclick=()=>this.setDimension('org');
    $('contacts-query').oninput=e=>{this.state={...emptyState(),query:e.target.value};this.trail=[];this.render();};
    $('contacts-query').onkeydown=e=>{
      if(e.key==='Escape')this.home();
      else if(e.key==='Enter'&&this.state.query)this.panel.querySelector('.contact-row')?.click();
    };
    $('contacts-reference').onchange=()=>{this.trail=[];this.validate();this.render();};
    $('contact-note-close').onclick=()=>this.noteDialog.close();
    $('contact-note-back').onclick=()=>{this.noteTrail.pop();const prior=this.noteTrail.at(-1);if(prior)this.openNote(...prior,true);};
    this.noteDialog.addEventListener('close',()=>{this.noteSeq++;this.noteTrail=[];});
  }
  localize(){
    this.sky.motionChanged();
    if(this.active)this.render();
  }
  async activate(){
    this.active=true;this.sky.activate();
    if(this.data)this.render();
    else this.panel.replaceChildren(node('p','map-meta',t('loading')));
    await this.refresh();
  }
  deactivate(){
    this.active=false;this.requests++;this.busy=false;this.sky.deactivate();
    if(this.noteDialog.open)this.noteDialog.close();
  }
  async refresh(){
    if(!this.active||document.hidden||this.busy)return;
    this.busy=true;const serial=++this.requests;
    try{
      const data=await this.api('/api/contacts?'+new URLSearchParams({since:this.data?.revision||''}));
      if(!this.active||this.requests!==serial||!data.people)return;
      this.data=data;this.people=new Map(data.people.map(p=>[p.id,p]));this.details.clear();
      this.validate();this.render(true);
    }catch(e){
      if(this.active&&serial===this.requests&&!this.data){
        this.panel.replaceChildren(node('p','map-meta',pick('暂时无法读取 Connections 人脉库。','The Connections vault is unavailable.')),
          action(pick('重新读取','Try again'),'sync','button compact',()=>this.refresh()));
      }
    }finally{if(serial===this.requests)this.busy=false;}
  }
  visible(){return this.data.people.filter(p=>p.id!==this.data.owner&&($('contacts-reference').checked||!p.reference));}
  memberships(p){
    if(this.dimension==='relation'){
      if(p.reference)return [[special.reference,pick('知识来源','Reference')]];
      const direct=p.status==='direct'||p.status==='met';
      const labels=p.labels.length?p.labels:[direct?pick('直接互动','Direct interaction'):pick('关系类型待补','Relationship unspecified')];
      return labels.map(label=>[relationFamilies.find(g=>g.match.test(label)),label]);
    }
    if(!p.orgs.length)return [[special.none,'']];
    return p.orgs.map(name=>{
      const type=this.data.organizations[name]?.type;
      return [type?orgFamilies.find(g=>g.match.test(type)):special.untyped,name];
    });
  }
  groups(){
    const groups=new Map();
    for(const p of this.visible())for(const [family,raw] of this.memberships(p)){
      if(!groups.has(family.id))groups.set(family.id,{...family,people:new Set(),subs:new Map()});
      const g=groups.get(family.id);g.people.add(p);
      if(raw){if(!g.subs.has(raw))g.subs.set(raw,new Set());g.subs.get(raw).add(p);}
    }
    return [...groups.values()].sort((a,b)=>b.people.size-a.people.size||a.id.localeCompare(b.id));
  }
  validate(){
    if(!this.data)return;
    const groups=this.groups(),g=groups.find(g=>g.id===this.state.group);
    if(!g){this.state.group='';this.state.sub='';}else if(!g.subs.has(this.state.sub))this.state.sub='';
    const p=this.people.get(this.state.person);
    if(!p||(p.reference&&!$('contacts-reference').checked))this.state.person='';
  }
  setDimension(value){if(this.dimension!==value){this.dimension=value;this.home();}}
  home(){this.trail=[];this.state=emptyState();this.render();}
  go(state){this.trail.push({...this.state});this.state=state;this.render();}
  back(){if(this.trail.length){this.state=this.trail.pop();this.validate();this.render();}else this.home();}
  person(id){if(id!==this.state.person)this.go({...this.state,query:'',person:id});}
  follow(p){
    if(p.type==='group'){if(this.state.group!==p.id)this.go({...emptyState(),group:p.id});}
    else if(p.type==='person'||p.type==='universe'){if(p.id)this.person(p.id);}
    else if(p.type==='event')this.openNote(p.id);
  }
  openGroup(g){this.go({...emptyState(),group:g.id});}
  search(){
    const query=this.state.query.trim().toLocaleLowerCase();
    if(!query)return [];
    return ordered(this.data.people.filter(p=>($('contacts-reference').checked||!p.reference)&&
      [p.name,p.id,...p.aliases,...p.orgs,...p.labels,p.role].some(s=>s.toLocaleLowerCase().includes(query))));
  }
  current(){
    const groups=this.groups(),group=groups.find(g=>g.id===this.state.group);
    const person=this.people.get(this.state.person);
    const visible=new Set(this.visible().map(p=>p.id));if(this.data.owner)visible.add(this.data.owner);
    const edges=this.data.edges.filter(e=>visible.has(e.a)&&visible.has(e.b));
    const personNode=(p,color)=>({type:'person',key:'p/'+p.id,id:p.id,name:p.name,score:p.score,color});
    const groupNode=g=>({type:'group',key:'g/'+g.id,id:g.id,name:nameOf(g),count:g.people.size,color:g.color,
      plate:this.dimension==='org'?'m104':'m13'});
    let center,nodes,lines=[],members=[],level;
    const tiesByPeer=new Map();
    const primary=group?.color||'#9cd7e6';
    if(this.state.query.trim()){
      level='search';members=this.search();
      center={type:'universe',key:'search',id:'',name:pick('搜索结果','Search results'),color:'#aab7ef'};
      nodes=members.map(p=>personNode(p,primary));
    }else if(person){
      level='person';center=personNode(person,primary);
      const incident=edges.filter(e=>e.a===person.id||e.b===person.id);
      for(const e of incident){
        const peer=e.a===person.id?e.b:e.a;
        if(!tiesByPeer.has(peer))tiesByPeer.set(peer,[]);
        tiesByPeer.get(peer).push(e);
      }
      members=ordered(Array.from(tiesByPeer.keys(),id=>this.people.get(id)));
      nodes=members.map(p=>({...personNode(p,'#a2cbe7'),tie:distinct(tiesByPeer.get(p.id).map(e=>e.label)).join(' · ')}));
      for(const e of incident)lines.push({a:'p/'+e.a,b:'p/'+e.b,type:'relation',label:e.label});
      for(const id of this.eventsFor(person).slice(0,6)){
        const ev=this.data.events[id];
        nodes.push({type:'event',id,key:'e/'+id,name:ev.name,color:'#f2c88c'});
        lines.push({a:center.key,b:'e/'+id,type:'event'});
      }
    }else if(group){
      level='group';center=groupNode(group);
      members=ordered(this.state.sub?group.subs.get(this.state.sub)||[]:group.people);
      nodes=members.map(p=>personNode(p,primary));
    }else{
      level='home';
      const owner=this.people.get(this.data.owner);
      center={type:'universe',key:'home',id:owner?.id||'',name:owner?.name||t('contacts'),color:'#c4b6ed'};
      nodes=groups.map(groupNode);
    }
    if(level!=='person'){
      lines=nodes.map(n=>({a:center.key,b:n.key,type:'member'}));
      const keys=new Set(members.map(p=>p.id));
      for(const e of edges)if(keys.has(e.a)&&keys.has(e.b))lines.push({a:'p/'+e.a,b:'p/'+e.b,type:'relation',label:e.label});
    }
    if(level==='home'){
      // Each endpoint has one primary position on the overview. All its memberships remain browsable.
      const primaryGroup=new Map(this.visible().map(p=>[p.id,'g/'+this.memberships(p)[0][0].id]));
      if(this.data.owner)primaryGroup.set(this.data.owner,center.key);
      for(const edge of edges){
        const a=primaryGroup.get(edge.a),b=primaryGroup.get(edge.b);
        if(!a||!b||a===b)continue;
        lines.push({a,b,type:'relation'});
      }
    }
    const id=[this.dimension,level,group?.id||'',this.state.sub,person?.id||'',this.state.query.trim()].join('|');
    return {id,level,groups,group,person,members,center,nodes,lines:distinctRoutes(lines),edges,tiesByPeer};
  }
  eventsFor(person){
    return [...person.events].sort((a,b)=>eventDate(this.data.events[b]).localeCompare(eventDate(this.data.events[a])));
  }
  render(quiet=false){
    if(!this.active||!this.data)return;
    const s=this.current(),scroll=quiet?this.panel.scrollTop:0;
    this.scene=s;this.sky.show(s);$('contacts-query').value=this.state.query;
    $('contacts-by-relation').setAttribute('aria-pressed',String(this.dimension==='relation'));
    $('contacts-by-org').setAttribute('aria-pressed',String(this.dimension==='org'));
    const crumbs=$('contacts-crumb');
    crumbs.replaceChildren(action(t('contacts'),'graph','map-crumb',()=>this.home()));
    if(s.group){crumbs.append(node('span','','›'),action(nameOf(s.group),'','map-crumb',()=>{
      this.trail=[];this.state={...emptyState(),group:s.group.id};this.render();
    }));}
    if(s.person||s.level==='search')crumbs.append(node('span','','›'),node('strong','',s.center.name));
    const status=$('contacts-status');
    status.textContent=s.level==='home'?countPeople(this.visible().length)+' · '+pick(s.groups.length+' 个星群',s.groups.length+' clusters'):
      s.level==='person'?countPeople(s.members.length)+' · '+pick(s.person.events.length+' 条互动记录',s.person.events.length+' interactions'):countPeople(s.members.length);
    const key=$('contacts-key');key.replaceChildren();
    const keys=s.level==='home'?[[pick('分类归属','Membership'),'member'],[pick('跨类人物关系','Cross-category links'),'relation']]:[[pick('人物关系','Personal link'),'relation'],
      s.level==='person'?[pick('互动事件','Event'),'event']:[pick('分类归属','Membership'),'member']];
    for(const [label,kind] of keys){const item=node('span','',label);item.prepend(node('i','line-'+kind));key.append(item);}
    this.panel.replaceChildren();
    if(s.level==='person')this.personPanel(s);
    else if(s.level==='group'||s.level==='search')this.groupPanel(s);
    else this.overview(s);
    this.panel.scrollTop=scroll;
  }
  title(kind,title,meta=''){
    const p=this.panel,head=node('div','map-eyebrow',kind);head.prepend(icon('graph'));
    p.append(head,node('h3','map-title',title));if(meta)p.append(node('p','map-meta',meta));
  }
  overview(s){
    this.title(pick('Connections 人脉库','Connections vault'),t('contacts'),
      pick('选择星群查看人名，点击人物浏览合作和来源笔记。','Choose a cluster, then a person to explore their work and source notes.'));
    const pairs=new Set(s.edges.map(e=>JSON.stringify([e.a,e.b].sort())));
    figures(this.panel,[[pick('联系人','Contacts'),this.visible().length],[pick('人物连线','Person-to-person links'),pairs.size]]);
    if(this.data.owner)this.panel.append(action(pick('查看我的关系网络','Explore my network'),'graph','button map-primary',()=>this.person(this.data.owner)));
    const block=sections(this.panel,this.dimension==='relation'?t('byRelation'):t('byOrgType'));
    for(const g of s.groups)row(block,nameOf(g),countPeople(g.people.size),()=>this.openGroup(g),g.color);
    const nav=sections(this.panel,pick('切换宇宙','Switch universe'));
    row(nav,t('graph'),'',this.openGraph,null,'people');
  }
  groupPanel(s){
    const g=s.group;
    this.title(s.level==='search'?pick('人脉检索','People search'):this.dimension==='org'?t('byOrgType'):t('byRelation'),
      s.center.name,countPeople(s.members.length));
    if(g&&g.subs.size){
      const label=this.dimension==='org'?pick('具体组织 / 公司','Organization or company'):pick('原始关系标签','Source relationship tag');
      const block=sections(this.panel,label),select=node('select','contact-filter');select.setAttribute('aria-label',label);
      select.append(new Option(pick('全部','All'),''));
      const types=new Map();
      for(const [name,people] of [...g.subs].sort((a,b)=>b[1].size-a[1].size||a[0].localeCompare(b[0],locale()))){
        const type=this.dimension==='org'&&this.data.organizations[name]?.type;
        if(type&&!types.has(type)){const opt=node('optgroup');opt.label=type;types.set(type,opt);select.append(opt);}
        (types.get(type)||select).append(new Option(name+' · '+countPeople(people.size),name));
      }
      select.value=this.state.sub;select.onchange=()=>this.go({...this.state,sub:select.value,person:''});block.append(select);
      const org=this.dimension==='org'&&this.data.organizations[this.state.sub];
      if(org?.path)row(block,org.name,org.type||'',()=>this.openNote(org.path),null,'book');
    }
    const list=sections(this.panel,pick('人物','People'));
    if(!s.members.length)list.append(node('p','map-meta',pick('没有匹配的人物。','No matching profiles.')));
    for(const p of s.members)row(list,p.name,p.role||p.band||'',()=>this.person(p.id),g?.color||'#aebbe2');
    this.backButton();
  }
  backButton(){
    this.panel.append(action(pick('返回上一级','Back one level'),'up','button compact contact-back',()=>this.back()));
  }
  personPanel(s){
    const p=s.person;
    this.title(p.reference?pick('知识参考人物','Reference profile'):p.status==='provided_contact_unconfirmed'?
      pick('名片线索 · 关系待确认','Contact lead · relationship unconfirmed'):pick('人物档案','Person profile'),p.name,p.role||p.summary);
    if(p.labels.length){
      const labels=node('div','contact-tags');
      for(const label of p.labels)labels.append(node('span','',label));
      this.panel.append(labels);
    }
    const open=action(pick('打开人物笔记','Read profile note'),'book','button map-primary',()=>this.openNote(p.cards[0]));
    this.panel.append(open);
    const brief=sections(this.panel,pick('合作与进展','Collaboration & progress'));
    const details=this.details.get(p.id);
    if(details?.value)this.highlights(brief,p,details.value);
    else{
      brief.append(node('p','map-meta',p.summary||t('loading')));
      this.loadPerson(p,brief);
    }
    if(p.orgs.length){
      const block=sections(this.panel,pick('关联组织 / 公司','Associated organizations'));
      for(const name of p.orgs){
        const o=this.data.organizations[name];
        if(o?.path)row(block,name,o.type,()=>this.openNote(o.path),null,'folder');
        else block.append(node('p','map-meta',name));
      }
    }
    if(s.members.length){
      const block=sections(this.panel,pick('人物关系','Personal relationships'));
      for(const peer of s.members){
        const edges=s.tiesByPeer.get(peer.id);
        row(block,peer.name,distinct(edges.map(e=>(e.a===p.id?'→ ':'← ')+e.label)).join(' · '),()=>this.person(peer.id),'#99c4db');
        const detail=node('details','contact-evidence');detail.append(node('summary','',pick('关系依据','Relationship evidence')));
        for(const e of edges)for(const path of e.sources)row(detail,e.label+(e.confidence?' · '+e.confidence:''),path.split('/').at(-1).replace(/\.md$/,''),()=>this.openNote(path),null,'note');
        block.append(detail);
      }
    }
    const evs=this.eventsFor(p);
    if(evs.length){
      const ev=sections(this.panel,pick('互动事件','Interactions'));
      for(const path of evs){
        const e=this.data.events[path],basis=e.people.includes(p.id)?pick('列为参与人','Listed participant'):pick('人物卡引用','Cited by profile');
        row(ev,e.name,[eventDate(e),basis].filter(Boolean).join(' · '),()=>this.openNote(path),null,'link');
      }
    }
    const notes=sections(this.panel,pick('来源笔记','Source notes'));notes.dataset.sources=p.id;
    for(const path of p.cards)row(notes,path.split('/').at(-1).replace(/\.md$/,''),pick('人物卡','Profile'),()=>this.openNote(path),null,'book');
    if(details?.value)this.sources(notes,details.value);
    this.backButton();
  }
  async loadPerson(p,block){
    let pending=this.details.get(p.id);
    if(!pending){
      pending={};pending.job=this.api('/api/contacts/person?'+new URLSearchParams({id:p.id}));
      this.details.set(p.id,pending);
    }
    try{
      const data=await pending.job;
      if(this.details.get(p.id)!==pending)return;
      pending.value=data;
      if(block.isConnected&&this.active&&this.state.person===p.id){
        this.highlights(block,p,data);const notes=this.panel.querySelector('[data-sources]');if(notes)this.sources(notes,data);
      }
    }catch(e){
      if(this.details.get(p.id)===pending)this.details.delete(p.id);
      if(block.isConnected)block.append(action(pick('重新读取合作记录','Reload collaboration notes'),'sync','button compact',()=>this.render()));
    }
  }
  highlights(block,p,d){
    const h=block.firstElementChild;block.replaceChildren(h);
    if(!d.highlights.length){
      block.append(node('p','contact-summary',p.summary||pick('此人物卡尚未记录具体合作。','No collaboration has been recorded in this profile yet.')));return;
    }
    for(const [i,v] of d.highlights.entries()){
      const fold=node('details','contact-highlight');fold.open=i===0;
      fold.append(node('summary','',v.title));const content=node('div','contact-excerpt');
      const fill=()=>{
        const resolve=this.linkResolver(d.sources.filter(s=>s.origin===v.path),v.path);
        renderMarkdown(content,v.text,v.path,target=>{
          const open=resolve(target);
          if(typeof open==='function')open();else this.openNote(v.path);
        },{images:false,resolveLink:resolve});
      };
      if(fold.open)fill();
      else fold.addEventListener('toggle',()=>{if(fold.open&&!content.hasChildNodes())fill();});
      fold.append(content,action(pick('查看原文','Read source'),'note','button compact',()=>this.openNote(v.path)));block.append(fold);
    }
  }
  sources(container,details){
    const seen=new Set();
    for(const s of details.sources){
      if(seen.has(s.key)||(s.vault===this.dataVault()&&/^(01_人物|02_组织|05_关系|80_互动事件)\//.test(s.path)))continue;
      seen.add(s.key);row(container,s.title,s.vault,()=>this.openNote(s.origin,s.key),null,'note');
    }
  }
  linkResolver(sources,origin,secondary=false){
    return raw=>{
      let value=raw.split('#')[0];try{value=decodeURIComponent(value);}catch{}
      const s=sources.find(x=>x.raw.some(k=>k===raw||k===value||k.replace(/\.md$/,'')===value.replace(/\.md$/,''))||x.uri===raw);
      if(!s)return null;
      if(s.vault===this.dataVault())return ()=>this.openNote(s.path);
      return secondary?s.uri:()=>this.openNote(origin,s.key);
    };
  }
  async openNote(path,source='',back=false){
    const serial=++this.noteSeq;
    if(!this.noteDialog.open){this.noteTrail=[];this.noteDialog.showModal();}
    if(!back)this.noteTrail.push([path,source]);
    $('contact-note-title').textContent=t('loading');$('contact-note-vault').textContent='';
    $('contact-note-body').replaceChildren();$('contact-note-original').hidden=true;
    const prev=$('contact-note-back');prev.textContent=pick('返回','Back');prev.hidden=this.noteTrail.length<2;
    try{
      const record=await this.api('/api/contacts/note?'+new URLSearchParams({path,source}));
      if(!this.noteDialog.open||serial!==this.noteSeq)return;
      $('contact-note-title').textContent=record.title;$('contact-note-vault').textContent=record.vault+' / '+record.path.split('/').slice(0,-1).join(' / ');
      const original=$('contact-note-original');original.hidden=false;original.href=record.uri;original.textContent=t('openObsidian');
      const resolve=this.linkResolver(record.sources,path,Boolean(source));
      const reader=$('contact-note-body');
      renderMarkdown(reader,record.body,record.path,target=>{
        const dest=resolve(target);
        if(typeof dest==='function'){dest();return;}
        const label=target.replace(/\.md$/,'').split('/').at(-1),person=this.data.people.find(p=>p.id===label||p.name===label);
        if(person){this.openNote(person.cards[0]);return;}
        const msg=node('p','map-meta',pick('当前资料中未找到该笔记。','This note could not be located.'));reader.prepend(msg);reader.scrollTop=0;
      },{resolveLink:resolve,images:false});
      reader.scrollTop=0;
    }catch(e){if(serial===this.noteSeq){$('contact-note-title').textContent=pick('笔记暂不可用','Note unavailable');$('contact-note-body').textContent=e.message;}}
  }
  dataVault(){return this.data?.vault||'Connections';}
}
