import {layers,hash,recentUpdate} from './graph-layout.js';
import {galaxy,planet} from './graph-sky.js';
import {colorOf,number,titleOf} from './graph-inspector.js';
import {language,pick} from './i18n.js';

const tau=Math.PI*2;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const stars=Array.from({length:390},(_,i)=>({
  x:hash('sky-x '+i)/4294967296,y:hash('sky-y '+i)/4294967296,
  depth:.15+(hash('depth '+i)%100)/110,alpha:.20+hash('intensity '+i)%43/100,
  radius:i%23===0?1.05:i%4===0 ? .81:.54
}));
const font='system-ui, "PingFang SC", sans-serif';
const overlap=(a,b)=>a.x<b.x+b.w && a.x+a.w>b.x && a.y<b.y+b.h && a.y+a.h>b.y;
const within=(item,group)=>item===group || item.parent===group || item.groupNode===group || item.subgroup===group;

export function paintSky(c,g){
  const {width:w,height:h,camera}=g;
  const count=clamp(Math.round(w*h/1400),72,stars.length);
  for(let i=0;i<count;i++){
    const star=stars[i],depth=star.depth;
    const x=((star.x*w-camera.x*.063*depth)%w+w)%w;
    const y=((star.y*h-camera.y*.063*depth)%h+h)%h;
    c.globalAlpha=star.alpha;c.fillStyle=i%7===0?'#f1cbb7':'#c7daff';
    c.beginPath();c.arc(x,y,star.radius,0,tau);c.fill();
    if(i%67===0){c.globalAlpha=.28;c.fillRect(x-2.6,y-.36,5.2,.72);c.fillRect(x-.36,y-2.5,.72,5);}
  }
  c.globalAlpha=1;
}

function glyphRadius(item,g){
  const z=g.camera.z;
  if(item.cluster){
    const screen=clamp(Math.min(g.width,g.height)/510,.58,1.16);
    const area=Math.sqrt(item.members.length/g.model.largest);
    const radius=(7+65*area)*screen*clamp(z**.19,.76,1.34);
    return Math.max(5,Math.min(radius,item.r*g.scale*.66));
  }
  return Math.min((2.8+11.9*item.mass)*clamp(.9+.19*Math.log2(1+z),.91,1.48),
    Math.max(3,2.6+9.5*g.scale));
}

function lineGeometry(p,q,edge,aggregate){
  const dx=q.x-p.x,dy=q.y-p.y,length=Math.max(1,Math.hypot(dx,dy));
  const insetP=Math.min(.30,(p.r*(p.item.cluster ? .78:.85)+1)/length);
  const insetQ=Math.min(.30,(q.r*(q.item.cluster ? .78:.85)+1)/length);
  const x0=p.x+dx*insetP,y0=p.y+dy*insetP,x1=q.x-dx*insetQ,y1=q.y-dy*insetQ;
  const bend=aggregate ? .105:0;
  return {x0,y0,x1,y1,cx:(x0+x1)/2-(y1-y0)*bend,cy:(y0+y1)/2+(x1-x0)*bend,
    length,meet:edge.meet,forward:edge.forward,reverse:edge.reverse,phase:(edge.order%997)/997,
    period:2.7+Math.min(3,length/200)+(edge.order%7)*.17};
}

// Both universes use the same depth fade and halo on distant paths.
export function strokeSkyRoute(c,line,ink,distance){
  c.beginPath();c.moveTo(line.x0,line.y0);c.quadraticCurveTo(line.cx,line.cy,line.x1,line.y1);
  if(distance>.16){
    const mist=c.createLinearGradient(line.x0,line.y0,line.x1,line.y1);
    const mid=Math.round(255*(1-.83*distance)).toString(16).padStart(2,'0');
    mist.addColorStop(0,ink);mist.addColorStop(.5,ink+mid);mist.addColorStop(1,ink);
    c.strokeStyle=mist;
    const width=c.lineWidth,alpha=c.globalAlpha;
    c.lineWidth+=2.4*distance;c.globalAlpha*=.16;c.stroke();
    c.globalAlpha=alpha;c.lineWidth=width;
  }else c.strokeStyle=ink;
  c.stroke();
}

function paintEdges(c,g,edges,points,active,expanded){
  const relevant=new Set(),flow=[];
  const base=Math.min(g.width,g.height);
  const normalLimit=clamp(Math.round(g.width*g.height/3700),26,154);
  const hotLimit=Math.round(clamp(32*g.camera.z,32,145));
  const context=[],focused=[];
  for(const edge of edges){
    const {a,b}=edge;
    const hot=a===active || b===active || (expanded && within(a,active) && within(b,active));
    if(hot){relevant.add(a);relevant.add(b);}
    const rows=hot?focused:context;
    if(rows.length>=(hot?hotLimit:normalLimit)) continue;
    const p=points.get(a),q=points.get(b);
    if(!p || !q || Math.max(p.x,q.x)<0 || Math.min(p.x,q.x)>g.width || Math.max(p.y,q.y)<0 || Math.min(p.y,q.y)>g.height) continue;
    if(expanded && !within(a,active) && !within(b,active)) continue;
    rows.push({p,q,edge,hot});
  }
  for(const {p,q,edge,hot} of [...context,...focused]){
    const aggregate=p.item.cluster || q.item.cluster, meeting=edge.meet===edge.count;
    const line=lineGeometry(p,q,edge,aggregate);
    const distance=clamp((line.length/base-.32)/.97,0,1);
    const ink=meeting?'#edb580':hot?'#b5dcff':aggregate?'#90b9db':'#9bbbe0';
    const emphasis=hot?(expanded ? .39:.72):active ? .10:aggregate ? .53:.29;
    c.globalAlpha=emphasis*(1-.69*distance);
    c.setLineDash(meeting?[4,5]:[]);
    c.lineWidth=aggregate?clamp(.65+Math.log1p(edge.count)*.27,.8,2.1):hot?1.15:.8;
    strokeSkyRoute(c,line,ink,g.navigating?0:distance);
    if((!active || hot) && line.length>22){
      line.light=(hot ? .96:.79)*(1-.54*distance);flow.push(line);
    }
  }
  c.setLineDash([]);c.globalAlpha=1;
  return {relevant,flow};
}

function fitText(c,name,width) {
  // Bound shaping work for long imported titles. The inspector retains the complete title.
  const prefix=Array.from(name).slice(0,48).join('');
  if(prefix.length<name.length) name=prefix+'…';
  if(c.measureText(name).width<=width) return name;
  const chars=Array.from(name);
  let low=0,high=chars.length;
  while(low<high){
    const mid=Math.ceil((low+high)/2);
    if(c.measureText(chars.slice(0,mid).join('')+'…').width>width) high=mid-1;else low=mid;
  }
  return chars.slice(0,low).join('')+'…';
}

function caption(c,p,width,budget){
  const group=p.item.cluster;
  const size=Math.round((group?12.5:10.7)+Math.min(group?7.5:6.3,Math.log2(1+p.clues)*.82));
  const face=(group || p.hot?'600 ':'500 ')+size+'px '+font;
  const key=language+'|'+face+'|'+width;
  if(p.item.caption?.key===key) return p.item.caption;
  if(!p.hot && budget.measured>=2 && (budget.measured>=10 || performance.now()-budget.start>3.3)){
    budget.deferred=true;return null;
  }
  budget.measured++;
  c.font=face;
  const text=fitText(c,titleOf(p.item),width),textWidth=c.measureText(text).width;
  const subtitle=group?pick(number(p.item.members.length)+' 篇笔记',number(p.item.members.length)+(p.item.members.length===1?' note':' notes')):'';
  if(group) c.font='500 10.5px '+font;
  const w=Math.ceil(Math.max(textWidth,subtitle?c.measureText(subtitle).width:0))+9;
  p.item.caption={key,size,face,text,subtitle,w,h:size+(group?22:8)};
  return p.item.caption;
}

function paintLabels(c,g,items) {
  const cells=new Map();
  function occupied(box,insert=false,ignoreStars=false){
    for(let y=Math.floor(box.y/48);y<=Math.floor((box.y+box.h)/48);y++){
      for(let x=Math.floor(box.x/48);x<=Math.floor((box.x+box.w)/48);x++){
        const key=x+','+y,entries=cells.get(key);
        if(insert){if(entries) entries.push(box);else cells.set(key,[box]);}
        else if(entries?.some(other=>(!ignoreStars || !other.star) && overlap(box,other))) return true;
      }
    }
    return false;
  }
  occupied({x:0,y:0,w:Math.min(g.width-20,g.crumbWidth||175),h:69},true);
  occupied({x:g.width-103,y:0,w:103,h:47},true);
  occupied({x:g.width-138,y:g.height-49,w:138,h:49},true);
  occupied({x:0,y:g.height-41,w:Math.min(235,g.width-145),h:41},true);
  for(const p of items) occupied({x:p.x-p.r,y:p.y-p.ry,w:p.r*2,h:p.ry*2,star:true},true);
  const detail=clamp(.74+.7*Math.log2(g.camera.z),.55,2.5);
  const cap=Math.round(clamp(g.width*g.height/24500*detail,5,48));
  let total=0,attempts=0;
  const budget={measured:0,start:performance.now(),deferred:false};
  for(const p of items.sort((a,b)=>b.rank-a.rank || a.item.paintId-b.item.paintId)){
    if(total>=cap || attempts>=cap*6) break;
    if(p.outside || (!p.item.cluster && !p.hot && !p.match && !p.relevant && g.mode!=='local' && g.camera.z<2.3)) continue;
    attempts++;
    const group=p.item.cluster;
    const measured=caption(c,p,Math.min(group?210:225,Math.floor(g.width*.55)),budget);
    if(!measured) continue;
    const {size,face,text,subtitle,w,h}=measured;
    const centered={x:p.x-w/2,y:p.y+p.ry+6,w,h}, top={x:p.x-w/2,y:p.y-p.ry-6-h,w,h};
    const right={x:p.x+p.r+5,y:p.y-h/2,w,h}, left={x:p.x-p.r-w-5,y:p.y-h/2,w,h};
    const boxes=group?[centered,top,right,left]:[right,left,centered,top];
    const inside=boxes.filter(b=>b.x>=3 && b.y>=2 && b.x+b.w<=g.width-3 && b.y+b.h<=g.height-2);
    const box=inside.find(b=>!occupied(b)) || (p.hot && inside.find(b=>!occupied(b,false,true)));
    if(!box) continue;
    occupied(box,true);total++;
    c.font=face;
    c.textAlign=group?'center':'left';c.textBaseline='middle';
    const x=group?box.x+w/2:box.x+4, y=box.y+(group?size/2+3:h/2);
    c.globalAlpha=p.opacity;
    c.strokeStyle='#0b1325';c.lineWidth=3.4;c.lineJoin='round';
    c.strokeText(text,x,y);c.fillStyle=p.hot || group?'#f1f5ff':'#c9d8ec';c.fillText(text,x,y);
    if(group){
      const baseline=y+size/2+9;
      c.font='500 10.5px '+font;c.strokeText(subtitle,x,baseline);c.fillStyle='#c2d2e5';c.fillText(subtitle,x,baseline);
    }
    p.label=box;
  }
  c.globalAlpha=1;
  if(budget.deferred) g.draw();
}

export function paint(g) {
  const c=g.context;
  const local=g.mode==='local';
  const layer=g.model?.nodes.size?layers(g.model,local,g.camera.z,g.scale):null;
  if(layer && g.lastLayer && g.lastLayer!==layer.key) g.crossfade();
  g.lastLayer=layer?.key;
  c.setTransform(g.ratio,0,0,g.ratio,0,0);c.clearRect(0,0,g.width,g.height);
  if(!g.navigating) paintSky(c,g);
  if(!layer){g.hitTargets=[];g.skyScene=null;return 'empty';}
  const points=new Map(),onScreen=[];
  const clusters=layer.clusters;
  const requested=g.selection || g.hover;
  const active=requested && (requested.cluster?requested:layer.owner?.get(requested) || requested);
  let candidates=layer.visible;
  if(layer.spatial){
    candidates=[];
    const lo=g.world(-136,-136),hi=g.world(g.width+136,g.height+136);
    layer.spatial.visit((cell,x0,y0,x1,y1)=>{
      if(x1<lo.x || x0>hi.x || y1<lo.y || y0>hi.y)return true;
      if(!cell.length){for(let leaf=cell;leaf;leaf=leaf.next)candidates.push(leaf.data);}
      return false;
    });
  }
  // Crowded notes share a screen cell at this scale. Zooming separates them; search and selection stay reachable.
  const dense=layer.spatial && candidates.length>Math.max(240,g.width*g.height/1250);
  const cells=new Map(),cellSize=g.navigating?38:29;
  for(const item of candidates){
    const {x,y}=g.project(item),r=glyphRadius(item,g);
    const ry=item.cluster && item.kind==='m104'?r*.62:r;
    const p={item,x,y,r,ry,clues:item.cluster?item.clues:item.degree,hot:item===active,match:false};
    if(!layer.spatial) points.set(item,p);
    if(x<-r-14 || y<-r-14 || x>g.width+r+14 || y>g.height+r+14) continue;
    if(g.query) p.match=item.cluster?item.members.some(note=>g.matches(note)):g.matches(item);
    if(dense && !item.cluster && !p.hot){
      const cell=Math.floor(item.x*g.scale/cellSize)+','+Math.floor(item.y*g.scale/cellSize);
      const other=cells.get(cell);
      if(!other || (p.match && !other.match) || (p.match===other.match &&
         (p.clues>other.clues || (p.clues===other.clues && item.paintId<other.item.paintId))))cells.set(cell,p);
    }else onScreen.push(p);
  }
  for(const p of cells.values())onScreen.push(p);
  let edges=layer.edges;
  if(layer.spatial){
    const nearby=new Set();
    for(const p of onScreen)points.set(p.item,p);
    let crossings=0;
    for(const p of onScreen){
      for(const edge of layer.neighbors.get(p.item)||[]){
        const end=edge.a===p.item ? edge.b : edge.a;
        if(!points.has(end)){
          // Keep lines leaving the viewport without drawing every offscreen endpoint of a hub.
          if(g.navigating || crossings>=48)continue;
          const q=g.project(end),r=glyphRadius(end,g);
          if(q.x>=-r && q.y>=-r && q.x<=g.width+r && q.y<=g.height+r)continue;
          points.set(end,{...q,r,item:end});crossings++;
        }
        nearby.add(edge);
      }
    }
    edges=Array.from(nearby).sort((a,b)=>b.count-a.count || a.order-b.order);
  }
  const expanded=active?.cluster && !layer.visibleGroups.has(active);
  const {relevant,flow}=paintEdges(c,g,edges,points,active,expanded);
  const updates=[],now=Date.now()/1000;
  for(const p of onScreen){
    p.outside=expanded && !within(p.item,active);
    p.relevant=relevant.has(p.item) || (expanded && !p.outside);
    const dim=active && !p.hot && !p.relevant || g.query && !p.match;
    p.opacity=dim ? .23 : active && !p.hot ? .75 : 1;
    c.globalAlpha=p.opacity;
    if(p.item.cluster) galaxy(c,p,g.scale);
    else if(g.navigating && !p.hot && !p.match){
      c.fillStyle=p.item.groupNode.color;c.beginPath();c.arc(p.x,p.y,Math.max(2,p.r*.7),0,tau);c.fill();
    }else planet(c,p);
    if(p.hot || p.match){
      c.globalAlpha=1;c.strokeStyle=p.hot?'#d4ecffb8':'#cde3ff';c.lineWidth=p.hot?1.35:1;
      c.beginPath();c.ellipse(p.x,p.y,p.r+4,p.ry+4,0,0,tau);c.stroke();
      if(p.hot && p.item.cluster){
        c.strokeStyle='#d4ecff42';c.beginPath();c.ellipse(p.x,p.y,p.r+8,p.ry+8,0,-1.24,.73);c.stroke();
      }
    }
    if(!dim && recentUpdate(p.item.modified,now) && p.x>=4 && p.x<=g.width-4 && p.y>=4 && p.y<=g.height-4){
      updates.push({x:p.x,y:p.y,modified:p.item.modified});
    }
    p.rank=(p.hot?1e7:0)+(p.match?1e6:0)+(p.item.cluster?1e5:0)+(p.relevant?1e4:0)+p.clues;
  }
  c.globalAlpha=1;
  paintLabels(c,g,g.navigating ? onScreen.filter(p=>p.item.cluster || p.hot || p.match) : onScreen);
  g.hitTargets=onScreen;
  g.skyScene={lines:flow,limit:active?9:7,updates:updates.sort((a,b)=>b.modified-a.modified).slice(0,12)};
  return local?'local':clusters===layer.visible.length?'clusters':clusters?'mixed':'notes';
}
