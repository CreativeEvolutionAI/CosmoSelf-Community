import {galaxy,planet,loadSkyImages,SkyMotion,onSkyResume,sizeSurface,skyContext,pointOn} from './graph-sky.js';
import {paintSky,strokeSkyRoute} from './graph-painter.js';
import {chooseBend} from './contacts-layout.js';
import {hash} from './graph-layout.js';
import {icon,node} from './ui.js';
import {pick,t} from './i18n.js';

const $=id=>document.getElementById(id);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const tau=Math.PI*2;
const font='system-ui,"PingFang SC",sans-serif';
const overlaps=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;

export class ContactsSky {
  constructor(onChoose,onBack){
    this.stage=$('contacts-stage');this.canvas=$('contacts-canvas');this.ctx=skyContext(this.canvas);
    this.fx=new SkyMotion($('contacts-lights'));this.choose=onChoose;
    this.media=matchMedia('(prefers-reduced-motion: reduce)');
    this.contrast=matchMedia('(prefers-contrast: more)');
    this.contrast.addEventListener('change',()=>this.draw());
    const plane=$('contacts-surface');
    this.zoom=window.d3.zoom().scaleExtent([.6,5])
      .on('zoom',event=>this.moveCamera(event.transform))
      .on('end',()=>{
        clearTimeout(this.settle);
        if(this.moving)this.settle=setTimeout(()=>{this.moving=false;this.draw();},32);
      });
    this.surface=window.d3.select(plane).call(this.zoom).on('dblclick.zoom',null);
    this.camera=window.d3.zoomIdentity;
    // WebKit emits GestureEvents for a Mac trackpad pinch. D3 handles touchscreens and wheel events.
    let pinchStart=null;
    plane.addEventListener('gesturestart',event=>{
      if(event.touches?.length || navigator.maxTouchPoints && 'ontouchstart' in window)return;
      event.preventDefault();this.surface.interrupt();pinchStart=this.camera.k;
    },{passive:false});
    plane.addEventListener('gesturechange',event=>{
      if(pinchStart===null || !Number.isFinite(event.scale))return;
      event.preventDefault();
      const rect=plane.getBoundingClientRect();
      const point=Number.isFinite(event.clientX)&&Number.isFinite(event.clientY)
        ?[event.clientX-rect.left,event.clientY-rect.top]:[this.w/2,this.h/2];
      this.surface.call(this.zoom.scaleTo,pinchStart*event.scale,point);
    },{passive:false});
    plane.addEventListener('gestureend',event=>{
      if(pinchStart!==null)event.preventDefault();
      pinchStart=null;
    },{passive:false});
    const hit=(x,y)=>this.points?.findLast(p=>Math.hypot(p.x-x,p.y-y)<p.r+6 ||
      p.label && x>=p.label.x && y>=p.label.y && x<=p.label.x+p.label.w && y<=p.label.y+p.label.h);
    const locate=e=>{
      const rect=plane.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
      const k=this.camera.k/(this.painted?.k||this.camera.k);
      const px=(x-this.camera.x)/k+(this.painted?.x||0),py=(y-this.camera.y)/k+(this.painted?.y||0);
      return {x,y,item:hit(px,py),px,py};
    };
    const clearHover=()=>{
      if(!this.hover&&!this.hoverEdge)return;
      this.hover=null;this.hoverEdge=null;$('contacts-tip').hidden=true;this.draw();
    };
    plane.addEventListener('pointermove',e=>{
      if(e.buttons||this.moving)return;
      const {x,y,item,px,py}=locate(e);
      const route=item?null:this.routeAt(px,py),tip=$('contacts-tip');
      if(item||route){
        const text=item?[item.name,item.tie].filter(Boolean).join(' · '):route.title;
        if(tip.textContent!==text)tip.textContent=text;
        tip.hidden=false;
        tip.style.left=clamp(x+11,4,this.w-tip.offsetWidth-5)+'px';
        tip.style.top=Math.max(4,y-tip.offsetHeight-7)+'px';
      }else tip.hidden=true;
      if(this.hover!==item?.key||this.hoverEdge!==route?.edge){
        this.hover=item?.key;this.hoverEdge=route?.edge;this.draw();
      }
    });
    plane.addEventListener('pointerleave',clearHover);
    this.canvas.addEventListener('blur',clearHover);
    plane.addEventListener('click',e=>{
      if(e.defaultPrevented)return;
      const {item}=locate(e);
      if(item)this.choose(item);
    });
    this.canvas.addEventListener('keydown',e=>{
      if(e.metaKey || e.ctrlKey || e.altKey)return;
      if(e.key==='Escape')onBack();
      else if(e.key==='Enter'&&this.hover){const p=this.points.find(n=>n.key===this.hover);if(p)this.choose(p);}
      else if(['ArrowRight','ArrowDown','ArrowLeft','ArrowUp'].includes(e.key)&&this.points?.length){
        const direction=['ArrowRight','ArrowDown'].includes(e.key)?1:-1;
        const at=this.points.findIndex(n=>n.key===this.hover);
        this.hoverEdge=null;this.hover=this.points[(at+direction+this.points.length)%this.points.length].key;this.draw();
      }else if(['+','=','-','0'].includes(e.key))this.adjust(e.key==='0'?0:e.key==='-'?1/1.35:1.35);
      else return;
      e.preventDefault();
    });
    $('contacts-in').onclick=()=>this.adjust(1.35);$('contacts-out').onclick=()=>this.adjust(1/1.35);
    $('contacts-fit').onclick=()=>this.adjust(0);
    $('contacts-motion').onclick=()=>{localStorage.setItem('archive-map-motion',this.motion?'off':'on');this.motionChanged();};
    this.media.addEventListener('change',()=>this.motionChanged());
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.stop();});
    onSkyResume([this.canvas,this.fx.canvas],()=>{
      if(!this.visible || document.hidden)return;
      cancelAnimationFrame(this.frame);this.frame=0;
      this.fx.stop();this.resize(true);
    });
    this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(this.stage);
  }
  get motion(){
    const stored=localStorage.getItem('archive-map-motion');
    return stored===null?!this.media.matches:stored==='on';
  }
  motionChanged(){
    const b=$('contacts-motion');b.setAttribute('aria-pressed',String(this.motion));b.title=t(this.motion?'skyPause':'skyPlay');
    b.replaceChildren(icon(this.motion?'pause':'play'),node('span','',b.title));
    if(!this.motion){this.animation?.cancel();this.fx.stop();}
    this.draw();
  }
  activate(){
    this.visible=true;this.resize(true);this.motionChanged();
    loadSkyImages().then(()=>this.draw());
  }
  stop(){this.surface.interrupt();clearTimeout(this.settle);this.moving=false;this.painted=null;this.canvas.style.transform='';this.fx.stop();cancelAnimationFrame(this.frame);this.frame=0;this.animation?.cancel();}
  deactivate(){this.visible=false;this.stop();this.hover=null;this.hoverEdge=null;$('contacts-tip').hidden=true;}
  resize(renew=false){
    const {width,height}=this.stage.getBoundingClientRect();
    if(!width||!height)return;
    if(width!==this.w||height!==this.h)this.bends=new Map();
    this.w=width;this.h=height;this.ratio=Math.min(2,devicePixelRatio||1);
    sizeSurface(this.canvas,Math.round(width*this.ratio),Math.round(height*this.ratio),renew);
    this.fx.resize(width,height,this.ratio,renew);
    this.draw();
  }
  routeAt(x,y){
    let closest=null,best=25;
    for(const route of this.routes||[]){
      if(x<route.left-5||x>route.right+5||y<route.top-5||y>route.bottom+5)continue;
      const steps=Math.max(4,Math.min(28,Math.ceil(route.length/22)));
      let ax=route.x0,ay=route.y0;
      for(let i=1;i<=steps;i++){
        const b=pointOn(route,i/steps),dx=b.x-ax,dy=b.y-ay;
        const t=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1),0,1);
        const d=(x-ax-t*dx)**2+(y-ay-t*dy)**2;
        if(d<best){best=d;closest=route;}
        ax=b.x;ay=b.y;
      }
    }
    return closest;
  }
  zoomReadout(){
    const z=this.camera.k;
    const percent=Math.round(z*100)+'%',fit=$('contacts-fit');
    if(fit.textContent!==percent)fit.textContent=percent;
    const plus=$('contacts-in'),minus=$('contacts-out');
    if(plus.disabled!==(z>=4.999))plus.disabled=z>=4.999;
    if(minus.disabled!==(z<=.601))minus.disabled=z<=.601;
  }
  moveCamera(camera){
    const previous=this.camera;this.camera=camera;
    if(previous&&previous.k===camera.k&&previous.x===camera.x&&previous.y===camera.y)return;
    clearTimeout(this.settle);
    if(!this.moving){this.fx.stop();this.hover=null;this.hoverEdge=null;$('contacts-tip').hidden=true;}
    this.moving=true;this.zoomReadout();
    if(!this.painted){this.draw();return;}
    const k=camera.k/this.painted.k,x=camera.x-k*this.painted.x,y=camera.y-k*this.painted.y;
    this.canvas.style.transform='translate3d('+x+'px,'+y+'px,0) scale('+k+')';
    const displacement=Math.max(Math.abs(x+(k-1)*this.w/2),Math.abs(y+(k-1)*this.h/2));
    if((k>1.45||k<.78||displacement>95)&&performance.now()-this.lastPaint>70)this.draw();
  }
  adjust(factor){
    const target=this.motion?this.surface.transition().duration(220):this.surface;
    if(factor)target.call(this.zoom.scaleBy,factor,[this.w/2,this.h/2]);
    else target.call(this.zoom.transform,window.d3.zoomIdentity);
  }
  show(scene){
    const changed=this.scene?.id!==scene.id;
    this.scene=scene;this.bends=new Map();this.hoverEdge=null;
    this.routeOrder=[...scene.lines].sort((a,b)=>Number(b.type==='relation')-Number(a.type==='relation'));
    if(changed){
      this.hover=null;this.painted=null;this.routes=[];this.points=[];$('contacts-tip').hidden=true;this.surface.interrupt().call(this.zoom.transform,window.d3.zoomIdentity);
      if(this.visible&&this.motion&&!document.hidden){
        this.animation?.cancel();
        this.animation=this.canvas.animate([{opacity:.55},{opacity:1}],{duration:320,easing:'ease-out'});
      }
    }
    this.draw();
  }
  draw(){
    if(this.frame||!this.visible||document.hidden||!this.w)return;
    this.frame=requestAnimationFrame(()=>{this.frame=0;this.paint();});
  }
  paint(){
    const c=this.ctx,w=this.w,h=this.h,z=this.camera.k,scene=this.scene;
    this.painted=this.camera;this.lastPaint=performance.now();this.canvas.style.transform='';
    c.setTransform(this.ratio,0,0,this.ratio,0,0);c.clearRect(0,0,w,h);
    paintSky(c,{width:w,height:h,camera:{x:-this.camera.x*.8,y:-this.camera.y*.8}});
    if(!scene){this.points=[];this.fx.stop();return;}
    const narrow=w<510, cx=w*.5,cy=h*.51;
    const rx=Math.max(85,w/2-(narrow?40:66)),ry=Math.max(57,h/2-(narrow?65:87));
    const items=scene.nodes;
    const maxOnRing=narrow&&scene.level!=='home'?8:12;
    const rings=items.length<=maxOnRing?1:items.length<=maxOnRing*2.5?2:3;
    const capacities=Array.from({length:rings},(_,i)=>i+1);
    const divisor=capacities.reduce((a,b)=>a+b,0);
    let cursor=0;
    const project=(n,x,y,r)=>({...n,x:this.camera.applyX(x),y:this.camera.applyY(y),r:r*z**.49});
    const points=[project(scene.center,cx,cy,clamp(Math.min(w,h)*(scene.level==='person'?.067:.078),19,52))];
    const maxCount=items.reduce((max,n)=>Math.max(max,n.count||1),1);
    for(let ring=0;ring<rings;ring++){
      const count=ring===rings-1?items.length-cursor:Math.round(items.length*capacities[ring]/divisor);
      const d=rings===1?.91:(ring+1)/rings*.95;
      for(let i=0;i<count;i++){
        const n=items[cursor++],angle=-Math.PI/2+(i+(ring%2)*.5)*tau/Math.max(1,count);
        const r=n.type==='group'?(narrow?8:12)+(narrow?12:19)*Math.sqrt(n.count/maxCount):
          n.type==='event'?5.5:clamp(5.5+Math.sqrt(Math.max(0,n.score||0))*.58,5.5,12);
        points.push(project(n,cx+Math.cos(angle)*rx*d,cy+Math.sin(angle)*ry*d,r));
      }
    }
    c.setLineDash([]);
    const byKey=new Map(points.map(n=>[n.key,n])),flow=[],captions=[];
    const contrast=this.contrast.matches,neighbors=new Set();
    this.routes=[];
    const focused=Boolean(this.hover||this.hoverEdge);
    const touches=a=>this.hover===a.a||this.hover===a.b||this.hoverEdge===a;
    const large=points.length>120||scene.lines.length>180;
    const budget=Math.max(60,Math.min(160,Math.round(w*h/4200)));
    let remaining=budget,remainingFocused=budget;
    // Preserve every edge in the inspector. Reserve a separate drawing budget for a focused node.
    const edges=large?this.routeOrder.filter(a=>{
      if(touches(a))return remainingFocused-- > 0;
      return remaining-- > 0;
    }):scene.lines;
    for(const a of [...edges].sort((a,b)=>Number(touches(a))-Number(touches(b))||Number(a.type==='relation')-Number(b.type==='relation'))){
      const p=byKey.get(a.a),q=byKey.get(a.b);if(!p||!q)continue;
      const dx=q.x-p.x,dy=q.y-p.y,l=Math.hypot(dx,dy);if(l<2)continue;
      const effect=a.type==='relation',warm=a.type==='event',hot=touches(a);
      if(hot){neighbors.add(p.key);neighbors.add(q.key);}
      if(!this.bends.has(a))this.bends.set(a,chooseBend(p,q,points,points[0]));
      const bend=this.bends.get(a),cx=(p.x+q.x)/2-dy*bend,cy=(p.y+q.y)/2+dx*bend;
      const inset=(n)=>Math.min(.38,(n.r+1)/Math.max(1,Math.hypot(cx-n.x,cy-n.y)));
      const u=inset(p),v=inset(q),x0=p.x+(cx-p.x)*u,y0=p.y+(cy-p.y)*u,x1=q.x+(cx-q.x)*v,y1=q.y+(cy-q.y)*v;
      const line={x0,y0,x1,y1,cx,cy,length:l,phase:(hash(p.key+q.key)%991)/991,
        period:3.8+Math.min(2,l/220),light:hot?.72:.25,forward:a.forward,reverse:a.reverse,meet:0};
      const distance=clamp((l/Math.min(w,h)-.32)/.97,0,1);
      const ink=warm?'#edb580':hot?'#b5dcff':effect?'#90b9db':'#8597b2';
      const emphasis=hot?.80:focused?.095:effect?.36:warm?.32:.22;
      c.globalAlpha=Math.min(1,emphasis*(contrast?1.6:1))*(1-(hot?.36:.67)*distance);
      c.lineCap='round';c.lineWidth=hot?1.35:effect?.95:.8;
      c.setLineDash(effect?[]:warm?[4,5]:[1,5]);
      strokeSkyRoute(c,line,ink,distance);
      const kind=effect?(scene.level==='home'?pick('跨星群人物关系','Cross-cluster link'):pick('人物关系','Personal link')):
        warm?pick('互动事件','Interaction'):pick('分类归属','Membership');
      this.routes.push({...line,edge:a,title:[p.name+' ↔ '+q.name,kind,a.label].filter(Boolean).join(' · '),
        left:Math.min(x0,x1,cx),right:Math.max(x0,x1,cx),top:Math.min(y0,y1,cy),bottom:Math.max(y0,y1,cy)});
      if((!focused||hot)&&l>22&&(effect||hot||warm)){
        line.light=(hot?.89:.52)*(1-.52*distance);line.meet=Number(warm);flow.push(line);
      }
      if(effect){
        if(a.label&&l>100&&(hot||(!narrow&&scene.level==='person'&&items.length<17))){
          captions.push({x:(x0+x1+2*line.cx)/4,y:(y0+y1+2*line.cy)/4-6,text:a.label,hot});
        }
      }
    }
    c.globalAlpha=1;c.setLineDash([]);
    for(const p of points){
      const isCenter=p===points[0],hot=this.hover===p.key;
      const near=neighbors.has(p.key);
      if(p.x+p.r+40<0||p.y+p.r+40<0||p.x-p.r-40>w||p.y-p.r-40>h)continue;
      c.globalAlpha=hot?1:focused?(near?.93:.29):(contrast?.9:isCenter?.64:.73);
      if(p.type==='group'||p.type==='universe'){
        const kind=p.type==='universe'?'m74':p.plate||'m13';
        galaxy(c,{...p,item:{kind,tilt:((hash(p.key)%55)-27)*Math.PI/180,color:p.color,members:[]}},1);
      }else{
        planet(c,{...p,item:{kind:p.type==='event'?'meeting':'note',groupNode:{color:p.color}}});
      }
      c.globalAlpha=1;
      if(hot){
        c.strokeStyle='#b2cce099';c.lineWidth=1;
        c.beginPath();c.arc(p.x,p.y,p.r+5,0,tau);c.stroke();
      }
    }
    const boxes=[{x:0,y:0,w:w-72,h:58},{x:w-100,y:0,w:100,h:46},{x:0,y:h-38,w,h:38}];
    for(const p of points)boxes.push({x:p.x-p.r,y:p.y-p.r,w:p.r*2,h:p.r*2});
    const onScreen=points.filter(p=>p.x>=-p.r&&p.x<=w+p.r&&p.y>=-p.r&&p.y<=h+p.r);
    const priority=onScreen.sort((a,b)=>(b.key===this.hover)-(a.key===this.hover)||Number(neighbors.has(b.key))-Number(neighbors.has(a.key)));
    if(large)priority.length=Math.min(priority.length,budget);
    for(const p of priority){
      const isCenter=p===points[0],isGroup=p.type==='group',hot=this.hover===p.key;
      const size=isCenter?16:isGroup?(narrow?11:13):hot?13:12, rowH=size+4;
      c.font=(isCenter||isGroup||hot?'620 ':'510 ')+size+'px '+font;
      let name=p.name;
      const limit=isCenter?200:isGroup?(narrow?84:130):narrow?86:147;
      if(c.measureText(name).width>limit){
        let text='';for(const char of name){if(c.measureText(text+char+'…').width>limit)break;text+=char;}name=text+'…';
      }
      const sub=isGroup&&(hot||z>=1.3||contrast)?pick(p.count+' 人',p.count+' people'):'';
      const width=Math.max(22,c.measureText(name).width+7),height=rowH+(sub?13:0);
      const left=clamp(p.x-width/2,3,Math.max(3,w-width-3));
      const coords=[[left,p.y+p.r+6],[left,p.y-p.r-height-6],
        [p.x+p.r+4,p.y-height/2],[p.x-width-p.r-4,p.y-height/2]];
      const box=coords.map(([x,y])=>({x,y,w:width,h:height})).find(b=>b.x>=2&&b.y>=0&&b.x+b.w<=w-2&&b.y+b.h<=h&&!boxes.some(o=>overlaps(b,o)));
      if(!box)continue;
      boxes.push(box);p.label=box;
      const x=box.x+box.w/2,y=box.y+rowH/2;
      c.textAlign='center';c.textBaseline='middle';c.lineJoin='round';c.lineWidth=2.5;c.strokeStyle='#0a1221';
      c.fillStyle=hot||contrast?'#e5edf8':focused&&!neighbors.has(p.key)?'#7c8b9f':isCenter?'#cbd6e6':'#afbfd1';c.strokeText(name,x,y);c.fillText(name,x,y);
      if(sub){c.font='500 10px '+font;c.fillStyle='#bfcee3';c.strokeText(sub,x,y+rowH);c.fillText(sub,x,y+rowH);}
    }
    c.font='500 10px '+font;c.textAlign='center';c.textBaseline='middle';
    for(const cap of captions.sort((a,b)=>Number(b.hot)-Number(a.hot)).slice(0,6)){
      const chars=Array.from(cap.text),text=chars.length>14?chars.slice(0,13).join('')+'…':cap.text;
      const width=c.measureText(text).width+10,box={x:cap.x-width/2,y:cap.y-9,w:width,h:17};
      if(box.x<2||box.x+width>w-2||box.y<10||box.y+17>h-8||boxes.some(o=>overlaps(o,box)))continue;
      boxes.push(box);c.fillStyle=cap.hot?'#17273cf5':'#152136ce';c.beginPath();c.roundRect(box.x,box.y,width,17,4);c.fill();
      c.fillStyle=cap.hot?'#e6f6ff':'#b9d1e5';c.fillText(text,cap.x,cap.y);
    }
    this.points=points;
    this.zoomReadout();
    this.fx.update({lines:flow,limit:focused?4:3,updates:[]},this.visible&&this.motion&&!this.moving&&!document.hidden);
  }
}
