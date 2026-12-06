import {format, locale, longTime, pick, t} from './i18n.js';
import {action, channelName, icon, node} from './ui.js';
import {recentUpdate} from './graph-layout.js';

export const number = value => value.toLocaleString(locale());
export function titleOf(item) {
  if(!item.cluster) return item.title;
  if(item.name) return item.parent && /^\d{2}_/.test(item.name)
    ? item.name.replace(/^\d{2}_/,'').replaceAll('_',' ') : item.name;
  if(item.parent) return pick('本级笔记','Notes in this folder');
  return channelName(item.source);
}
export const colorOf = item => item.cluster ? item.color : item.groupNode.color;
const swatch = item => {
  const dot=node('i','map-swatch');
  dot.style.setProperty('--swatch',colorOf(item));
  return dot;
};

function heading(panel,kind,title,glyph,meta='') {
  const label=node('div','map-eyebrow',kind);
  label.prepend(icon(glyph));
  panel.append(label,node('h3','map-title',title));
  if(meta) panel.append(node('p','map-meta',meta));
}

function figures(panel,values) {
  const grid=node('dl','map-figures');
  for(const [label,count] of values){
    const cell=node('div');
    cell.append(node('dt','',label),node('dd','',number(count)));
    grid.append(cell);
  }
  panel.append(grid);
}

function section(panel,label,count) {
  const block=node('section','map-section');
  const head=node('h4','',label);
  if(count!==undefined) head.append(node('small','',number(count)));
  block.append(head);panel.append(block);
  return block;
}

function chart(panel,label,rows) {
  if(!rows.length) return;
  const block=section(panel,label);
  const largest=Math.max(1,...rows.map(r=>r.count));
  for(const row of rows){
    const line=node('div','map-bar-row');
    const caption=node('div','map-bar-label');
    const name=node('span','',row.label);
    name.title=row.label;
    caption.append(name,node('strong','',number(row.count)));
    const track=node('div','map-bar-track'), bar=node('i');
    bar.style.setProperty('--bar',row.color);
    bar.style.width=row.count/largest*100+'%';
    track.append(bar);line.append(caption,track);block.append(line);
  }
}

function list(panel,label,rows,g,describe=row=>row) {
  if(!rows.length) return;
  const block=section(panel,label,rows.length);
  const append=(start,pageSize=12)=>{
    const end=Math.min(start+pageSize,rows.length);
    for(const source of rows.slice(start,end)){
      const row=describe(source);
      const button=node('button','map-list-row');
      button.type='button';button.title=[titleOf(row.item),row.hint].filter(Boolean).join(' · ');
      button.append(swatch(row.item),node('span','map-list-label',titleOf(row.item)));
      if(row.hint) button.append(node('small','',row.hint));
      button.onclick=()=>g.locate(row.item);
      block.append(button);
    }
    if(end<rows.length){
      const more=action(pick('显示更多','Show more')+' ('+number(rows.length-end)+')','down','button compact map-more');
      more.onclick=()=>{more.remove();append(end);};
      block.append(more);
    }
  };
  append(0,Math.max(12,g.listSizes?.get(label)||0));
}

const member = item=>({item,hint:item.cluster
  ? pick(number(item.members.length)+' 篇',number(item.members.length)+(item.members.length===1?' note':' notes'))
  : String(item.degree)});

function overview(panel,g) {
  const m=g.model;
  heading(panel,pick('个人知识','Personal knowledge'),pick('星图总览','Atlas overview'),'people');
  if(!m.nodes.size){panel.append(node('p','map-meta',t('graphEmpty')));return;}
  panel.append(node('p','map-meta',pick('滚轮或双指缩放，拖动平移。双击星群可展开笔记。','Scroll or pinch to zoom, drag to pan, and double-click a cluster to explore.')));
  figures(panel,[[pick('可见笔记','Visible notes'),m.nodes.size],[pick('笔记关系','Connections'),m.edges.length]]);
  const pairs=[];
  for(const a of m.roots){
    for(const [b,count] of a.peers) if(a.id<b.id) pairs.push({label:titleOf(a)+' ↔ '+titleOf(b),count,color:a.color});
  }
  pairs.sort((a,b)=>b.count-a.count);
  if(pairs.length) chart(panel,pick('星群之间的关系','Links between clusters'),pairs.slice(0,4));
  list(panel,pick('浏览星群','Browse clusters'),m.roots,g,member);
  const now=Date.now()/1000;
  const recent=Array.from(m.nodes.values()).filter(n=>recentUpdate(n.modified,now)).sort((a,b)=>b.modified-a.modified);
  list(panel,pick('24 小时内更新','Updated in the last 24 hours'),recent,g,item=>({item,
    hint:format(item.modified,{hour:'2-digit',minute:'2-digit',hour12:false})}));
}

function groupPanel(panel,g,group) {
  heading(panel,pick('星群','Cluster'),titleOf(group),group.folder?'folder':'graph',group.folder || channelName(group.source));
  const peers=Array.from(group.peers).sort((a,b)=>b[1]-a[1]);
  const external=peers.reduce((sum,p)=>sum+p[1],0);
  figures(panel,[[pick('笔记','Notes'),group.members.length],[pick('相邻星群','Linked clusters'),peers.length]]);
  panel.append(g.trail.at(-1)?.entered===group.id
    ? action(pick('返回上一级','Back one level'),'up','button map-primary',()=>g.back())
    : action(pick('进入星群','Explore cluster'),'graph','button map-primary',()=>g.enterGroup(group)));
  chart(panel,pick('关系分布','Connection breakdown'),[
    {label:pick('群内关系','Within this cluster'),count:group.internal,color:group.color},
    {label:pick('跨群关系','To other clusters'),count:external,color:'#7ab4c5'}]);
  list(panel,pick('关联星群','Connected clusters'),peers.map(([item,count])=>({item,hint:String(count)})),g);
  list(panel,group.children.length ? pick('下级文件夹','Subfolders') : pick('群内笔记','Notes in cluster'),
    group.children.length?group.children:group.members,g,member);
}

function notePanel(panel,g,note) {
  heading(panel,pick('笔记','Note'),note.title,'note',note.path);
  const date=note.event ? format(note.event,{year:'numeric',month:'short',day:'numeric'}) : '';
  panel.append(node('p','map-source', [channelName(note.source),date].filter(Boolean).join(' · ')));
  if(Number.isFinite(note.bytes)){
    const value=note.bytes<1024?number(note.bytes)+' B':new Intl.NumberFormat(locale(),{maximumFractionDigits:1}).format(note.bytes/1024)+' KiB';
    panel.append(node('p','map-meta',pick('文件大小 ','File size ')+value+
      (note.modified?' · '+pick('本机更新 ','Modified locally ')+longTime(note.modified):'')));
  }
  const actions=node('div','map-actions');
  actions.append(action(t('openRecord'),'book','button map-primary',()=>g.open(note.path)));
  if(g.mode!=='local' || g.focus!==note.path){
    actions.append(action(t('localGraph'),'graph','button compact',()=>g.localFrom(note.path)));
  }
  panel.append(actions);
  const directions=[
    {key:'in',label:pick('链接到它','Incoming links'),color:'#89aaff'},
    {key:'out',label:pick('它链接到','Outgoing links'),color:'#b4a1ff'},
    {key:'meeting',label:t('matchEdge'),color:'#e9b47f'}];
  chart(panel,pick('当前视图的关系','Connections in this view'),directions.map(d=>({...d,count:note.links.filter(l=>l[d.key]).length})));
  if(!note.links.length){panel.append(node('p','map-meta',t('graphNoLinks')));return;}
  const rows=[...note.links].sort((a,b)=>b.note.degree-a.note.degree || a.note.title.localeCompare(b.note.title)).map(link=>{
    const hints=[];
    if(link.in || link.out) hints.push(link.in && link.out ? '↔' : link.in ? '←' : '→');
    if(link.meeting) hints.push(t('matchEdge'));
    return {item:link.note,hint:hints.join(' · ')};
  });
  list(panel,t('graphRelated'),rows,g);
}

export function renderInspector(g,keepPosition=false) {
  const panel=g.inspect;
  const scroll=keepPosition?panel.scrollTop:0;
  g.listSizes=keepPosition?new Map(Array.from(panel.querySelectorAll('.map-section'),block=>[
    block.querySelector('h4')?.firstChild?.textContent,block.querySelectorAll('.map-list-row').length])):null;
  panel.replaceChildren();panel.scrollTop=0;
  if(!g.model) return;
  if(g.query){
    heading(panel,pick('图谱搜索','Graph search'),pick('搜索结果','Search results'),'search');
    const hits=Array.from(g.model.nodes.values()).filter(note=>g.matches(note)).sort((a,b)=>b.degree-a.degree);
    if(hits.length) list(panel,t('graphSearch'),hits,g,member);
    else panel.append(node('p','map-meta',t('graphTooFew')));
    panel.scrollTop=scroll;
    return;
  }
  if(g.selection?.cluster) groupPanel(panel,g,g.selection);
  else if(g.selection) notePanel(panel,g,g.selection);
  else overview(panel,g);
  panel.scrollTop=scroll;
}
