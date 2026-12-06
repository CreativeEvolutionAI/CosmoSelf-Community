import {pick,t} from './i18n.js';
import {action,icon,node} from './ui.js';
import {preparedGraph,localSlice,unpackGraph} from './graph-layout.js';
import {number,renderInspector,titleOf} from './graph-inspector.js';
import {paint} from './graph-painter.js';
import {loadSkyImages,SkyMotion,onSkyResume,sizeSurface,skyContext} from './graph-sky.js';

const $=id=>document.getElementById(id);
const bound=(v,low,high)=>Math.min(high,Math.max(low,v));
const initial=()=>({x:0,y:0,z:1});
const snapshot=item=>item ? (item.cluster?{group:item.id}:{path:item.path}) : null;

export class KnowledgeGraph {
  constructor({api,open,error}){
    this.api=api;this.open=open;this.error=error;
    this.pendingGraph=window.cosmosInitialGraph;
    delete window.cosmosInitialGraph;
    this.mode='global';this.focus='';this.sequence=0;this.query='';
    this.camera=initial();this.fitScale=1;this.trail=[];this.pointers=new Map();
    this.canvas=$('graph-canvas');this.context=skyContext(this.canvas);
    this.stage=$('graph-stage');this.inspect=$('graph-inspector');
    this.fade=$('graph-fade');this.effects=new SkyMotion($('graph-flow'));
    this.mediaMotion=matchMedia('(prefers-reduced-motion: reduce)');
    this.motionPreference=localStorage.getItem('archive-map-motion');
    this.observer=new ResizeObserver(()=>this.resize());
    this.observer.observe(this.stage);this.bind();
  }
  get scale(){return this.fitScale*this.camera.z;}
  get maxZoom(){return Math.max(15,10/this.fitScale);}
  get motion(){return this.motionPreference===null ? !this.mediaMotion.matches : this.motionPreference==='on';}
  project(item){return {x:this.width/2+(item.x-this.camera.x)*this.scale,
    y:this.height/2+9+(item.y-this.camera.y)*this.scale};}
  world(x,y){return {x:this.camera.x+(x-this.width/2)/this.scale,
    y:this.camera.y+(y-this.height/2-9)/this.scale};}
  matches(note){return (note.title+' '+note.path).toLocaleLowerCase().includes(this.query);}
  selected(ref){return ref?.group ? this.model.groups.get(ref.group) : ref?.path ? this.model.nodes.get(ref.path) : null;}
  remember(){return {camera:{...this.camera},selection:snapshot(this.selection)};}

  bind(){
    $('graph-motion').onclick=()=>{
      this.motionPreference=this.motion?'off':'on';localStorage.setItem('archive-map-motion',this.motionPreference);
      this.motionChanged();
    };
    this.mediaMotion.addEventListener('change',()=>this.motionChanged());
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){this.finishFlight();this.effects.stop();this.fadeAnimation?.cancel();this.arrival?.cancel();}
    });
    onSkyResume([this.canvas,this.fade,this.effects.canvas],()=>{
      if(!this.showing || document.hidden) return;
      cancelAnimationFrame(this.frame);this.frame=0;
      this.effects.stop();this.resize(true);
    });
    $('graph-guide').onkeydown=e=>{
      if(e.key==='Escape'){$('graph-guide').open=false;$('graph-guide').querySelector('summary').focus();}
    };
    $('graph-global').onclick=()=>this.toGlobal();
    $('graph-local').onclick=()=>{if(this.selection && !this.selection.cluster) this.localFrom(this.selection.path);};
    $('graph-depth').onchange=()=>this.load(null,true);
    $('graph-folder').onchange=()=>{
      this.mode='global';this.focus='';this.returnView=null;this.trail=[];this.clearQuery();this.load();
    };
    $('graph-isolated').onchange=()=>{this.trail=[];this.load();};
    $('graph-fit').onclick=()=>this.fit();
    $('zoom-in').onclick=()=>this.zoom(1.4);
    $('zoom-out').onclick=()=>this.zoom(1/1.4);
    const search=$('graph-query');
    search.oninput=()=>{this.query=search.value.trim().toLocaleLowerCase();renderInspector(this);this.draw();};
    search.onkeydown=e=>{
      if(e.key==='Escape'){this.clearQuery();renderInspector(this);this.draw();}
      if(e.key==='Enter') this.inspect.querySelector('.map-list-row')?.click();
    };
    const canvas=$('graph-surface');
    canvas.addEventListener('wheel',e=>{
      e.preventDefault();if(this.gesture) return;
      const dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?this.height:1);
      const pos=this.position(e);this.zoom(Math.exp(-bound(dy,-180,180)*(e.ctrlKey ? .009 : .0038)),pos.x,pos.y);
    },{passive:false});
    canvas.addEventListener('gesturestart',e=>{e.preventDefault();this.gesture=1;},{passive:false});
    canvas.addEventListener('gesturechange',e=>{
      e.preventDefault();
      if(this.pointers.size>=2) return;
      const pos=this.position(e);
      this.zoom(e.scale/(this.gesture||1),pos.x,pos.y);this.gesture=e.scale;
    },{passive:false});
    canvas.addEventListener('gestureend',e=>{e.preventDefault();this.gesture=0;},{passive:false});
    canvas.onpointerdown=e=>{
      if(e.button!==0) return;
      $('graph-guide').open=false;this.arrival?.cancel();
      this.stopFlight();this.canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);
      const pos=this.position(e);
      this.pointers.set(e.pointerId,{...pos,startX:pos.x,startY:pos.y,moved:false});
      if(this.pointers.size>1) for(const p of this.pointers.values()) p.moved=true;
    };
    canvas.onpointermove=e=>this.movePointer(e);
    canvas.onpointerup=e=>{
      const pointer=this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if(!this.pointers.size) this.stage.classList.remove('dragging');
      if(!pointer || pointer.moved) return;
      const pos=this.position(e), found=this.hit(pos.x,pos.y);
      this.choose(found || (this.mode==='local' ? this.model?.nodes.get(this.focus) : null));
      if(e.pointerType!=='mouse' && found){
        const now=performance.now();
        if(this.tap?.item===found && now-this.tap.time<330){this.tap=null;this.enter(found);}
        else this.tap={time:now,item:found};
      }
    };
    canvas.onlostpointercapture=canvas.onpointercancel=e=>{
      this.pointers.delete(e.pointerId);if(!this.pointers.size) this.stage.classList.remove('dragging');
    };
    canvas.onpointerleave=()=>this.hideTip();
    canvas.ondblclick=e=>{const pos=this.position(e);if(!e.pointerType || e.pointerType==='mouse')this.enter(this.hit(pos.x,pos.y));};
    canvas.onkeydown=e=>{
      if(e.metaKey || e.ctrlKey || e.altKey)return;
      const shifts={ArrowLeft:[-65,0],ArrowRight:[65,0],ArrowUp:[0,-65],ArrowDown:[0,65]};
      if(shifts[e.key]){
        e.preventDefault();this.stopFlight();
        const [x,y]=shifts[e.key];this.camera.x+=x/this.scale;this.camera.y+=y/this.scale;this.cameraMoved();return;
      }
      if(['+','=','-','0','Enter','Escape'].includes(e.key)){
        e.preventDefault();
        if(e.key==='Enter') this.enter(this.selection);
        else if(e.key==='Escape') this.back();
        else if(e.key==='0') this.fit();
        else this.zoom(e.key==='-'?1/1.4:1.4);
      }
    };
  }
  position(e){
    const rect=this.stage.getBoundingClientRect();
    return {x:Number.isFinite(e.clientX)?e.clientX-rect.left:this.width/2,
      y:Number.isFinite(e.clientY)?e.clientY-rect.top:this.height/2};
  }
  movePointer(e){
    const point=this.pointers.get(e.pointerId),pos=this.position(e);
    if(!point){
      if(e.pointerType==='touch') return;
      const found=this.hit(pos.x,pos.y);
      if(found){
        const tip=$('graph-tooltip');
        tip.textContent=titleOf(found);tip.hidden=false;
        tip.style.left=Math.max(3,Math.min(pos.x+13,this.width-tip.offsetWidth-5))+'px';
        tip.style.top=Math.max(4,pos.y-tip.offsetHeight-11)+'px';
        this.canvas.classList.add('hover-node');
        if(found!==this.hover){this.hover=found;this.draw();}
      }else this.hideTip();
      return;
    }
    const other=Array.from(this.pointers.entries()).find(([id])=>id!==e.pointerId)?.[1];
    const dx=pos.x-point.x,dy=pos.y-point.y;
    if(other){
      const oldDist=Math.hypot(point.x-other.x,point.y-other.y),dist=Math.hypot(pos.x-other.x,pos.y-other.y);
      if(oldDist>2 && dist>2) this.zoom(dist/oldDist,(point.x+other.x)/2,(point.y+other.y)/2);
      this.camera.x-=dx/(2*this.scale);this.camera.y-=dy/(2*this.scale);
    }else{
      if(!point.moved && Math.hypot(pos.x-point.startX,pos.y-point.startY)<4) return;
      this.camera.x-=dx/this.scale;this.camera.y-=dy/this.scale;
    }
    Object.assign(point,pos,{moved:true});this.hideTip();this.stage.classList.add('dragging');this.cameraMoved();
  }
  hideTip(){
    $('graph-tooltip').hidden=true;this.canvas.classList.remove('hover-node');
    if(this.hover){this.hover=null;this.draw();}
  }
  hit(x,y){
    if(this.preview){
      x=(x-this.preview.dx)/this.preview.k;
      y=(y-this.preview.dy)/this.preview.k;
    }
    let nearest=null,best=Infinity;
    for(const p of this.hitTargets||[]){
      const distance=Math.hypot(x-p.x,(y-p.y)*p.r/p.ry);
      if(distance<=Math.max(8,p.r+6) && distance<best){nearest=p.item;best=distance;}
    }
    if(nearest) return nearest;
    return (this.hitTargets||[]).find(p=>p.label && x>=p.label.x && x<=p.label.x+p.label.w && y>=p.label.y && y<=p.label.y+p.label.h)?.item;
  }
  clearQuery(){this.query='';$('graph-query').value='';}

  scope(){
    return new URLSearchParams({folder:$('graph-folder').value,focus:this.mode==='local'?this.focus:'',
      depth:$('graph-depth').value,isolated:$('graph-isolated').checked?'1':'0'});
  }
  warm(){
    if(this.model || this.showing || document.hidden) return;
    const key=String(this.scope());
    if(this.pendingGraph?.key===key) return;
    // Keep a single speculative read in memory, including while the pointer moves over the button.
    const pending={key,promise:this.api('/api/graph?'+key+'&wire=compact')};
    this.pendingGraph=pending;
    pending.promise.then(data=>{pending.revision=data.revision;},()=>{
      if(this.pendingGraph===pending)this.pendingGraph=null;
    });
    loadSkyImages();
  }
  async activate(revision){
    if(this.pendingGraph?.revision && this.pendingGraph.revision!==revision) this.pendingGraph=null;
    const reuse=this.model && this.loadedKey===String(this.scope());
    this.showing=true;this.reveal=!reuse;this.resize(true);
    this.motionPreference=localStorage.getItem('archive-map-motion');this.motionChanged();
    loadSkyImages().then(()=>{if(this.showing) this.draw();});
    const folders=this.folders ? null : this.api('/api/folders').then(result=>{
      this.folders=result.folders;this.renderFolders();
    }).catch(this.error);
    if(reuse){
      this.status();
      if(!revision || revision!==this.revision) await this.load(null,false,true);
    }else await this.load();
    await folders;
  }
  deactivate(){
    clearTimeout(this.settle);this.navigating=false;this.clearPreview();
    this.showing=false;this.sequence++;this.cancelLayout?.();this.cancelLayout=null;this.finishFlight();this.effects.stop();
    cancelAnimationFrame(this.frame);this.frame=0;this.fadeAnimation?.cancel();this.arrival?.cancel();
    this.hideTip();$('graph-guide').open=false;this.stage.setAttribute('aria-busy','false');
  }
  motionChanged(){
    const button=$('graph-motion');
    this.stage.dataset.motion=this.motion?'on':'off';
    button.setAttribute('aria-pressed',String(this.motion));button.setAttribute('aria-label',t('skyMotion'));
    button.title=t(this.motion?'skyPause':'skyPlay');
    button.replaceChildren(icon(this.motion?'pause':'play'),node('span','',button.title));
    if(!this.motion){
      this.finishFlight();this.effects.stop();this.fadeAnimation?.cancel();this.arrival?.cancel();
    }
    this.draw();
  }
  crossfade(duration=205){
    if(this.navigating || !this.motion || !this.showing || document.hidden || !this.hitTargets?.length || this.pointers.size>1) return;
    if(this.fadeAnimation?.playState==='running' && performance.now()-this.fadeStart<110) return;
    this.fadeAnimation?.cancel();
    this.copyFrame();
    this.fadeStart=performance.now();
    this.fadeAnimation=this.fade.animate([{opacity:.84},{opacity:0}],{duration,easing:'ease-out'});
  }
  copyFrame(){
    const width=Math.round(this.width),height=Math.round(this.height);
    if(this.fade.width!==width || this.fade.height!==height){this.fade.width=width;this.fade.height=height;}
    const c=skyContext(this.fade);
    c.clearRect(0,0,width,height);c.drawImage(this.canvas,0,0,width,height);
  }
  clearPreview(){
    if(!this.preview)return;
    this.preview=null;
    this.canvas.style.transform='';
  }
  cameraMoved(){
    this.navigating=true;
    clearTimeout(this.settle);
    this.settle=setTimeout(()=>{this.navigating=false;this.draw();},160);
    const base=this.paintedCamera;
    if(!base || !this.hitTargets?.length){this.draw();return;}
    // Move the painted layer directly. Its stationary parent keeps pointer coordinates stable.
    if(!this.preview){
      this.arrival?.cancel();this.fadeAnimation?.cancel();this.effects.stop();
    }
    const k=this.scale/base.scale;
    const dx=this.width/2*(1-k)+(base.x-this.camera.x)*this.scale;
    const dy=(this.height/2+9)*(1-k)+(base.y-this.camera.y)*this.scale;
    this.preview={k,dx,dy};
    this.canvas.style.transformOrigin='0 0';
    this.canvas.style.transform='translate3d('+dx+'px,'+dy+'px,0) scale('+k+')';
    const dist=Math.max(Math.abs((base.x-this.camera.x)*this.scale)/this.width,
      Math.abs((base.y-this.camera.y)*this.scale)/this.height);
    if(dist>.35 || k<.67 || k>1.5 || (performance.now()-base.time>75 && (dist>.12 || k<.9 || k>1.1)))this.draw();
  }
  renderFolders(){
    const select=$('graph-folder'),previous=select.value;
    const option=(value,label)=>{const el=node('option','',label);el.value=value;return el;};
    select.replaceChildren(option('',t('allFolders')),...(this.folders||[]).map(f=>option(f.path,f.path)));
    if(previous) select.value=previous;
  }
  setLocal(path){
    if(this.mode==='global' && this.model){
      this.returnView={...this.remember(),folder:$('graph-folder').value,trail:[...this.trail]};
    }
    this.mode='local';this.focus=path;this.trail=[];this.clearQuery();$('graph-depth').value='1';$('graph-folder').value='';
  }
  localFrom(path){this.setLocal(path);return this.load(null,true);}
  toGlobal(){
    if(this.mode==='global'){this.fit();return;}
    this.mode='global';this.focus='';this.clearQuery();
    const saved=this.returnView;this.returnView=null;this.trail=saved?.trail || [];
    $('graph-folder').value=saved?.folder||'';
    return this.load(saved,true);
  }
  refreshIfChanged(revision){
    if(!this.showing || !this.model || !revision || revision===this.revision || document.hidden ||
       this.stage.getAttribute('aria-busy')==='true' || this.flight || this.navigating || this.pointers.size ||
       performance.now()<(this.nextRefresh||0)) return;
    this.nextRefresh=performance.now()+10000;
    this.load(null,false,true);
  }
  async prepare(data){
    const focus=this.mode==='local' ? this.focus : '';
    if(data.nodes.length<1800 && data.edges.length<8000)return preparedGraph(data,focus);
    let worker;
    try{
      worker=new Worker('/graph-worker.js');
      return await new Promise((resolve,reject)=>{
        this.cancelLayout=()=>{worker.terminate();resolve(null);};
        worker.onmessage=({data:result})=>result.error?reject(Error(result.error)):resolve(result);
        worker.onerror=event=>reject(Error(event.message));
        worker.postMessage({graph:data,focus});
      });
    }catch{
      return preparedGraph(data,focus);
    }finally{
      worker?.terminate();
    }
  }
  async load(restore=null,reuse=false,quiet=false){
    const serial=++this.sequence;this.cancelLayout?.();this.cancelLayout=null;
    if(!quiet){this.stopFlight();this.hideTip();$('graph-status').textContent=t('loading');}
    const params=this.scope();
    const key=String(params);
    let view=restore || (key===this.loadedKey && this.model ? this.remember() : null);
    this.buttons();this.stage.setAttribute('aria-busy','true');
    try{
      const cache=reuse && this.globalData;
      const sameScope=cache && cache.folder===params.get('folder') && cache.isolated===params.get('isolated');
      const cached=sameScope && (this.mode==='local' ? localSlice(cache.data,this.focus,Number(params.get('depth'))) : cache.data);
      const pending=this.pendingGraph;this.pendingGraph=null;
      if(quiet && this.loadedKey===key && this.revision) params.set('since',this.revision);
      const warm=pending?.key===key ? await pending.promise.catch(()=>null) : null;
      if(serial!==this.sequence) return;
      const data=cached || unpackGraph(warm || await this.api('/api/graph?'+params+'&wire=compact'));
      if(serial!==this.sequence) return;
      if(quiet && (data.revision===this.revision || this.pointers.size || this.flight || this.navigating)) return;
      const prepared=await this.prepare(data);
      if(!prepared || serial!==this.sequence)return;
      this.cancelLayout=null;
      if(quiet && (this.pointers.size || this.flight || this.navigating))return;
      const anchor=quiet?this.selection:null;
      if(quiet){view=this.remember();this.hideTip();}
      this.revision=data.revision;
      if(this.globalData && this.globalData.data.revision!==this.revision) this.globalData=null;
      if(!this.reveal) this.crossfade(290);
      this.lastLayer=null;
      if(this.mode==='global' && !cached) this.globalData={data,folder:params.get('folder'),isolated:params.get('isolated')};
      this.model=prepared.model;this.bounds=prepared.bounds;
      this.loadedKey=key;this.resize();
      this.camera=view?.camera || {x:this.bounds.x,y:this.bounds.y,z:1};
      this.selection=this.selected(view?.selection) || (this.mode==='local'?this.model.nodes.get(this.focus):null);
      if(anchor && this.selection){
        this.camera.x+=this.selection.x-anchor.x;this.camera.y+=this.selection.y-anchor.y;
      }
      this.crumbKey='';this.legendKey='';this.buttons();this.status();renderInspector(this,quiet);this.draw();
      if(this.reveal && !view && this.mode==='global' && this.motion && this.showing && !document.hidden && this.model.nodes.size){
        this.arrival=this.canvas.animate([{opacity:.8},{opacity:1}],{duration:200,easing:'ease-out'});
      }
      this.reveal=false;
    }catch(e){
      if(serial===this.sequence && !quiet){
        this.loadedKey='';this.model=null;this.selection=null;this.bounds=null;this.crumbKey='';this.legendKey='';this.buttons();
        $('graph-status').textContent=t('genericError');
        this.inspect.replaceChildren(action(pick('重新加载图谱','Reload graph'),'sync','button compact',()=>this.load()));this.draw();this.error(e);
      }
    }finally{if(serial===this.sequence) this.stage.setAttribute('aria-busy','false');}
  }
  buttons(){
    this.stage.dataset.focused=String(Boolean(this.selection));
    $('graph-global').setAttribute('aria-pressed',String(this.mode==='global'));
    $('graph-local').setAttribute('aria-pressed',String(this.mode==='local'));
    $('graph-local').disabled=this.mode==='global' && (!this.selection || this.selection.cluster);
    $('graph-depth').hidden=this.mode!=='local';
    $('graph-isolated').closest('label').hidden=this.mode==='local';
  }
  status(){
    if(!this.model) return;
    const m=this.model;
    $('graph-status').textContent=m.nodes.size ? pick(number(m.nodes.size)+' 篇笔记 · '+number(m.edges.length)+' 条关系',
      number(m.nodes.size)+' notes · '+number(m.edges.length)+' connections') : t('graphEmpty');
    $('graph-status').title=pick('知识库共 '+number(m.allNotes)+' 篇笔记',number(m.allNotes)+' notes in the vault');
  }
  relabel(){
    this.renderFolders();this.crumbKey='';this.legendKey='';this.buttons();
    this.motionChanged();
    if(this.model){this.status();renderInspector(this);this.draw();}
  }
  resize(renew=false){
    const {width,height}=this.stage.getBoundingClientRect();
    if(!width || !height) return;
    const ratio=Math.min(2,window.devicePixelRatio||1);
    this.width=width;this.height=height;this.ratio=ratio;
    if(renew || this.canvas.width!==Math.round(width*ratio) || this.canvas.height!==Math.round(height*ratio)){
      sizeSurface(this.canvas,Math.round(width*ratio),Math.round(height*ratio),renew);
      this.fadeAnimation?.cancel();
    }
    this.effects.resize(width,height,ratio,renew);
    if(this.bounds) this.fitScale=bound(Math.min((width-48)/this.bounds.w,(height-116)/this.bounds.h),.015,2.6);
    this.draw();
  }
  stopFlight(){if(this.flight) cancelAnimationFrame(this.flight);this.flight=0;this.destination=null;}
  finishFlight(){if(this.destination) this.camera={...this.destination};this.stopFlight();}
  fly(target,duration=435){
    this.stopFlight();this.hideTip();
    const from={...this.camera};
    target.z=bound(target.z,.45,this.maxZoom);
    if(!this.motion || document.hidden){this.camera=target;this.draw();return;}
    this.destination=target;
    const start=performance.now();
    const tick=now=>{
      const part=bound((now-start)/duration,0,1),f=part*part*(3-2*part);
      this.camera={x:from.x+(target.x-from.x)*f,y:from.y+(target.y-from.y)*f,z:from.z*(target.z/from.z)**f};
      this.cameraMoved();
      if(part<1) this.flight=requestAnimationFrame(tick);else {this.flight=0;this.destination=null;}
    };
    this.flight=requestAnimationFrame(tick);
  }
  zoom(factor,x=this.width/2,y=this.height/2){
    if(!this.bounds || !Number.isFinite(factor) || factor<=0) return;
    this.stopFlight();this.hideTip();
    const before=this.world(x,y);
    this.camera.z=bound(this.camera.z*factor,.45,this.maxZoom);
    const after=this.world(x,y);
    this.camera.x+=before.x-after.x;this.camera.y+=before.y-after.y;this.cameraMoved();
  }
  fit(){
    if(!this.bounds) return;
    this.trail=[];this.clearQuery();
    this.choose(this.mode==='local'?this.model.nodes.get(this.focus):null);
    this.fly({x:this.bounds.x,y:this.bounds.y,z:1});
  }
  choose(item){
    if((item||null)!==this.selection) this.crossfade(155);
    if(item && this.query) this.clearQuery();
    this.selection=item||null;this.buttons();renderInspector(this);this.draw();
  }
  enter(item){if(item?.cluster) this.enterGroup(item);else if(item) this.open(item.path);}
  enterGroup(group){
    if(this.mode!=='global') return;
    if(this.trail.at(-1)?.entered!==group.id) this.trail.push({...this.remember(),entered:group.id});
    this.clearQuery();this.choose(group);
    const min=group.parent?3.12:1.8;
    const aperture=Math.max(80,Math.min(this.width*.40,(this.height-106)*.43));
    this.fly({x:group.x,y:group.y,z:Math.max(min,aperture/(group.r*this.fitScale))});
  }
  locate(item){
    this.clearQuery();this.choose(item);
    let z;
    if(item.cluster){
      z=item.parent?Math.max(1.82,55/(item.parent.r*this.fitScale)):1.16;
    }else if(this.mode==='local'){
      z=Math.max(1.25,this.camera.z);
    }else{
      const group=item.subgroup||item.groupNode;
      z=Math.max(item.subgroup?3.25:1.9,76/(group.r*this.fitScale),1.7/this.fitScale);
    }
    this.fly({x:item.x,y:item.y,z});
  }
  back(){
    if(this.mode==='local'){this.toGlobal();return;}
    const view=this.trail.pop();
    if(!view){this.fit();return;}
    this.clearQuery();this.choose(this.selected(view.selection));this.fly(view.camera);
  }
  centerGroup(){
    if(this.mode==='local' || this.camera.z<1.52 || !this.model) return null;
    const inside=group=>Math.hypot(group.x-this.camera.x,group.y-this.camera.y)<=group.r;
    const root=this.model.roots.find(inside);
    if(!root || root.r*this.scale<47) return null;
    if(this.camera.z>=2.75) return root.children.find(c=>inside(c) && c.r*this.scale>=58) || root;
    return root;
  }
  chrome(level){
    this.stage.dataset.level=level;
    const group=this.centerGroup(),local=this.mode==='local';
    const key=[this.mode,local?this.focus:group?.id,!!this.trail.length].join('|');
    if(this.crumbKey!==key){
      this.crumbKey=key;
      const parent=$('graph-crumb');
      const home=action(t('graph'),'people','map-crumb',()=>this.toGlobal());
      parent.replaceChildren(home);
      const add=(label,callback)=>{
        parent.append(node('span','map-separator','›'));
        const el=callback?action(label,'','map-crumb',callback):node('span','map-current',label);
        el.title=label;parent.append(el);
      };
      if(local) add(t('localGraph'));
      else if(group){
        if(group.parent) add(titleOf(group.parent),()=>this.enterGroup(group.parent));
        add(titleOf(group));
      }
      this.crumbWidth=parent.offsetWidth+22;
    }
    if(this.legendKey!==level){
      this.legendKey=level;
      const legend=$('graph-legend');legend.replaceChildren();
      const entry=(type,label)=>{const el=node('span','map-key',label);el.prepend(node('i','key-'+type));legend.append(el);};
      if(level==='clusters' || level==='mixed') entry('cluster',pick('星群','Cluster'));
      if(level!=='clusters' && level!=='empty') entry('note',pick('笔记','Note'));
      if(this.model?.edges.some(edge=>edge.meeting)) entry('meeting',t('matchEdge'));
      legend.hidden=level==='empty';
    }
    const zoom=Math.round(this.camera.z*100)+'%';
    if($('zoom-level').textContent!==zoom) $('zoom-level').textContent=zoom;
    $('zoom-in').disabled=this.camera.z>=this.maxZoom-.001;
    $('zoom-out').disabled=this.camera.z<=.451;
  }
  draw(){
    if(this.frame || !this.width || !this.context || !this.showing || document.hidden) return;
    this.frame=requestAnimationFrame(()=>{
      this.frame=0;
      this.clearPreview();
      const level=paint(this);this.chrome(level);
      this.paintedCamera={x:this.camera.x,y:this.camera.y,scale:this.scale,time:performance.now()};
      this.effects.update(this.skyScene,!this.navigating && this.motion && this.showing && !document.hidden);
    });
  }
}
