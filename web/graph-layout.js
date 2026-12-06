const golden = Math.PI * (3 - Math.sqrt(5));
const colors = ['#b4a1ff','#81ceda','#e6a6c8','#77d5bf','#c9a3e7','#e4a0ac','#c6b1f9','#b4d496'];
const sourceColors = {tencent:'#78adff',lark:'#67d1c7',history:'#f0b67e',codex:'#a5aaff',chatgpt:'#71d5b4'};

export function hash(text) {
  let value = 2166136261;
  for (const ch of text) value = Math.imul(value ^ ch.codePointAt(0), 16777619);
  value=Math.imul(value ^ value>>>16,0x85ebca6b);
  value=Math.imul(value ^ value>>>13,0xc2b2ae35);
  return (value ^ value>>>16) >>> 0;
}

function byDegree(a,b) { return b.degree-a.degree || a.path.localeCompare(b.path); }
const bySize = (a,b) => b.members.length-a.members.length || a.id.localeCompare(b.id);
export const recentUpdate=(stamp,now=Date.now()/1000)=>Number.isFinite(stamp) && stamp<=now && now-stamp<86400;
export const noteMass=bytes=>Math.sqrt(Math.max(0,bytes||0)/(Math.max(0,bytes||0)+32768));

function cluster(id, name, source, folder, parent=null) {
  return {id, name, source, folder, parent, cluster:true, members:[], children:[], peers:new Map(),
    internal:0, color:parent?.color || sourceColors[source] || colors[hash(id)%colors.length], x:0,y:0,r:0};
}

function colorClusters(roots) {
  const used = new Set(roots.map(group=>sourceColors[group.source]).filter(Boolean));
  for(const group of roots){
    if(!sourceColors[group.source]){
      let i=hash(group.id)%colors.length;
      if(used.size<colors.length+Object.keys(sourceColors).length){
        for(let n=0; n<colors.length && used.has(colors[i]); n++) i=(i+1)%colors.length;
      }
      group.color=colors[i];
    }
    used.add(group.color);
    for(const child of group.children) child.color=group.color;
  }
}

function placeChildren(children, padding) {
  if(!children.length) return 0;
  const discs=children.map(item=>({item,r:item.r+padding}));
  globalThis.d3.packSiblings(discs);
  const bounds=globalThis.d3.packEnclose(discs);
  for(const disc of discs){ disc.item.x=disc.x-bounds.x; disc.item.y=disc.y-bounds.y; }
  return bounds.r;
}

function layoutGroup(group) {
  group.members.sort(byDegree);
  if(group.children.length){
    group.children.sort(bySize).forEach(layoutGroup);
    group.r=placeChildren(group.children,13)+12;
    return;
  }
  // Neighboring notes form pockets around actual hubs. Unlinked notes keep their own space.
  const remaining=new Set(group.members),pockets=[],loose=[];
  function pocket(members){
    const spacing=15+4*members.reduce((sum,n)=>sum+n.mass,0)/members.length;
    const phase=hash(members[0].path)/4294967296*Math.PI*2;
    members.forEach((n,i)=>{
      const distance=spacing*Math.sqrt(i), angle=phase+i*golden;
      n.x=distance*Math.cos(angle);n.y=distance*Math.sin(angle);
    });
    pockets.push({members,r:spacing*Math.sqrt(members.length)+5});
  }
  for(const hub of group.members){
    if(!remaining.delete(hub)) continue;
    const near=hub.links.map(link=>link.note).filter(n=>remaining.has(n)).sort(byDegree).slice(0,17);
    if(!near.length){loose.push(hub);continue;}
    near.forEach(n=>remaining.delete(n));
    pocket([hub,...near]);
  }
  if(loose.length) pocket(loose);
  pockets.sort((a,b)=>b.r-a.r);
  group.r=placeChildren(pockets,5)+8;
  for(const pocket of pockets) for(const note of pocket.members){note.x+=pocket.x;note.y+=pocket.y;}
}

function anchor(group, dx, dy) {
  group.x+=dx; group.y+=dy;
  if(group.children.length) group.children.forEach(child=>anchor(child,group.x,group.y));
  else for(const note of group.members){note.x+=group.x;note.y+=group.y;}
}

// The circles group notes by their actual locations. Only vault links and meeting matches create edges.
export function indexGraph(data) {
  const nodes=new Map(data.nodes.map(note=>[note.path,{...note,mass:noteMass(note.bytes),links:[],x:0,y:0}]));
  const groups=new Map();
  for(const note of nodes.values()){
    const folder=note.source==='obsidian' ? note.group || '' : '';
    const id=note.source+'|'+folder;
    if(!groups.has(id)) groups.set(id,cluster(id,folder,note.source,folder));
    note.groupNode=groups.get(id);
    note.groupNode.members.push(note);
  }
  const roots=Array.from(groups.values()).sort(bySize);
  for(const group of roots){
    if(group.source!=='obsidian' || group.members.length<18 || !group.folder) continue;
    const folders=new Map();
    for(const note of group.members){
      const parts=note.path.split('/');
      const name=parts.length>2 ? parts[1] : '';
      if(!folders.has(name)) folders.set(name,cluster(group.id+'/'+name,name,'obsidian',
        name ? group.folder+'/'+name : group.folder,group));
      folders.get(name).members.push(note);
    }
    if(folders.size<2) continue;
    group.children=Array.from(folders.values()).sort(bySize);
    for(const child of group.children){
      groups.set(child.id,child);
      for(const note of child.members) note.subgroup=child;
    }
  }
  colorClusters(roots);
  const edges=[];
  const join=(a,b)=>{
    if(a===b){a.internal++; return;}
    a.peers.set(b,(a.peers.get(b)||0)+1);
    b.peers.set(a,(b.peers.get(a)||0)+1);
  };
  for(const edge of data.edges){
    const a=nodes.get(edge.source), b=nodes.get(edge.target);
    if(!a || !b) continue;
    const meeting=edge.type==='meeting';
    const linked=edge.linked ?? !meeting;
    a.links.push({note:b,out:linked,in:!!edge.mutual,meeting});
    b.links.push({note:a,in:linked,out:!!edge.mutual,meeting});
    edges.push({a,b,meeting,linked,mutual:!!edge.mutual});
    join(a.groupNode,b.groupNode);
    const subA=a.subgroup, subB=b.subgroup;
    if(subA && subB && a.groupNode===b.groupNode) join(subA,subB);
    else {
      if(subA) subA.peers.set(b.groupNode,(subA.peers.get(b.groupNode)||0)+1);
      if(subB) subB.peers.set(a.groupNode,(subB.peers.get(a.groupNode)||0)+1);
    }
  }
  let paintId=0;
  const now=Date.now()/1000;
  for(const group of groups.values()){
    group.paintId=paintId++;
    group.clues=group.internal+Array.from(group.peers.values()).reduce((sum,n)=>sum+n,0);
    group.modified=group.members.reduce((latest,n)=>n.modified<=now?Math.max(latest,n.modified||0):latest,0);
    group.kind=group.parent?'m13':group.source==='obsidian'?'m74':'m104';
    group.tilt=(hash(group.id)%41-20)*Math.PI/180;
  }
  for(const note of nodes.values()) note.paintId=paintId++;
  return {nodes,edges,groups,roots,largest:roots[0]?.members.length||1,allNotes:data.all_notes};
}

export function globalLayout(model) {
  model.roots.forEach(layoutGroup);
  placeChildren(model.roots,30);
  model.roots.forEach(group=>anchor(group,0,0));
  return bounds(model.roots);
}

export function localLayout(model, focus) {
  const center=model.nodes.get(focus);
  if(!center) return bounds([]);
  const seen=new Set([center]);
  const first=center.links.map(link=>link.note).sort(byDegree);
  const putRing=(notes, radius, phase)=>{
    let offset=0;
    while(offset<notes.length){
      const count=Math.min(notes.length-offset,Math.max(8,Math.floor(2*Math.PI*radius/28)));
      for(let i=0;i<count;i++){
        const angle=phase+2*Math.PI*(i+.5)/count;
        const row=notes[offset+i];
        row.x=Math.cos(angle)*radius; row.y=Math.sin(angle)*radius;seen.add(row);
      }
      offset+=count;radius+=34;phase+=golden;
    }
    return radius;
  };
  const radius=putRing(first,Math.max(75,Math.min(140,first.length*5)),0);
  const outer=Array.from(model.nodes.values()).filter(note=>!seen.has(note));
  // Put second-degree notes near the direction of their first-degree neighbor.
  const angle=note=>{
    const parent=note.links.find(link=>seen.has(link.note));
    return parent ? Math.atan2(parent.note.y,parent.note.x) : 0;
  };
  outer.sort((a,b)=>angle(a)-angle(b) || byDegree(a,b));
  putRing(outer,radius+28,-Math.PI);
  return bounds(Array.from(model.nodes.values()));
}

// Drill into the same snapshot already on screen, keeping directions and meeting matches intact.
export function localSlice(data,focus,depth) {
  const adjacent=new Map();
  for(const row of data.nodes) adjacent.set(row.path,[]);
  if(!adjacent.has(focus)) return null;
  for(const edge of data.edges){
    adjacent.get(edge.source).push(edge.target);
    adjacent.get(edge.target).push(edge.source);
  }
  const paths=new Set([focus]);
  let frontier=[focus];
  for(let hop=0;hop<depth;hop++){
    const next=[];
    for(const path of frontier) for(const neighbor of adjacent.get(path)){
      if(!paths.has(neighbor)){paths.add(neighbor);next.push(neighbor);}
    }
    frontier=next;
  }
  const nodes=data.nodes.filter(row=>paths.has(row.path)).map(row=>({...row,
    degree:adjacent.get(row.path).filter(path=>paths.has(path)).length}));
  return {nodes,edges:data.edges.filter(e=>paths.has(e.source) && paths.has(e.target)),all_notes:data.all_notes,revision:data.revision};
}

function bounds(items) {
  if(!items.length) return {x:0,y:0,w:160,h:130};
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const item of items){
    const r=item.cluster ? item.r : 13;
    left=Math.min(left,item.x-r);right=Math.max(right,item.x+r);
    top=Math.min(top,item.y-r);bottom=Math.max(bottom,item.y+r);
  }
  return {x:(left+right)/2,y:(top+bottom)/2,w:Math.max(100,right-left),h:Math.max(90,bottom-top)};
}

export function layers(model,local,z,scale) {
  const ends=[];
  function visit(group){
    const expand=z >= (group.parent ? 2.75 : 1.52) && group.r*scale >= (group.parent ? 58 : 47);
    if(expand && group.children.length){group.children.forEach(visit);return;}
    ends.push({group,expand});
  }
  if(!local) model.roots.forEach(visit);
  const key=local?'local':ends.map(({group,expand})=>group.paintId*2+Number(expand)).join('.');
  if(model.layer?.key===key) return model.layer;
  const visible=local?Array.from(model.nodes.values()):[],owner=local?null:new Map();
  for(const {group,expand} of ends){
    if(expand){
      for(const note of group.members){visible.push(note);owner.set(note,note);}
    }else{
      visible.push(group);
      for(const note of group.members) owner.set(note,group);
    }
  }
  const pairs=new Map(), base=model.nodes.size+model.groups.size+1;
  for(const edge of model.edges){
    let a=local?edge.a:owner.get(edge.a), b=local?edge.b:owner.get(edge.b);
    if(a===b) continue;
    const reverse=a.paintId>b.paintId;
    if(reverse) [a,b]=[b,a];
    const id=a.paintId*base+b.paintId;
    let pair=pairs.get(id);
    if(!pair){
      pair={a,b,count:0,meet:0,forward:0,reverse:0,order:Math.imul(id,2654435761)>>>0};
      pairs.set(id,pair);
    }
    pair.count++;if(edge.meeting) pair.meet++;
    if(edge.linked) pair[reverse?'reverse':'forward']++;
    if(edge.mutual) pair[reverse?'forward':'reverse']++;
  }
  const edges=Array.from(pairs.values()).sort((a,b)=>b.count-a.count || a.order-b.order);
  const spatial=visible.length>384 ? globalThis.d3.quadtree(visible,n=>n.x,n=>n.y) : null;
  const neighbors=new Map();
  if(spatial){
    for(const edge of edges){
      for(const end of [edge.a,edge.b]){
        if(!neighbors.has(end))neighbors.set(end,[]);
        neighbors.get(end).push(edge);
      }
    }
  }
  const visibleGroups=new Set(visible.filter(item=>item.cluster));
  model.layer={visible,owner,key,edges,spatial,neighbors,visibleGroups,clusters:visibleGroups.size};
  return model.layer;
}


export function preparedGraph(data,focus){
  const model=indexGraph(data);
  const bounds=focus ? localLayout(model,focus) : globalLayout(model);
  return {model,bounds};
}

export function unpackGraph(data){
  if(data.encoding!=='indexed-edges-v1')return data;
  const edges=data.edges.map(([a,b,flags])=>({source:data.nodes[a].path,target:data.nodes[b].path,
    linked:Boolean(flags&1),mutual:Boolean(flags&2),type:flags&4?'meeting':'link'}));
  return {...data,encoding:undefined,edges};
}
