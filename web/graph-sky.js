// The photo textures are local ESA/Hubble observations. Full credits are in the map key.
const tau=2*Math.PI;
const plates=new Map(), planets=new Map(), sparks=new Map();
const plateJobs=new Map(), photos=new Map();
const canvasOf=size=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=size;return canvas;};

// Sprites are copied between surfaces; visible canvases can use WebKit’s compositor.
export function skyContext(canvas){
  return canvas.getContext('2d',!canvas.isConnected && navigator.userAgent.includes('ArchiveDesktop') ? {willReadFrequently:true} : undefined);
}

export function sizeSurface(canvas,width,height,renew=false){
  if(renew || canvas.width!==width) canvas.width=width;
  if(canvas.height!==height) canvas.height=height;
}

export function onSkyResume(canvases,restore){
  for(const canvas of canvases) canvas.addEventListener('contextrestored',restore);
  window.addEventListener('pageshow',restore);
  window.addEventListener('cosmos-texture-restored',restore);
  window.addEventListener('cosmos-window-resume',restore);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) restore();});
}

function cacheSprite(cache,key,sprite){
  cache.set(key,sprite);
  sprite.addEventListener('contextrestored',()=>{
    if(cache.get(key)!==sprite) return;
    cache.delete(key);
    window.dispatchEvent(new Event('cosmos-texture-restored'));
  },{once:true});
  return sprite;
}

function maskPlate(image,kind){
  const size=320,center=size/2,plate=canvasOf(size),c=skyContext(plate);
  const scale=size/(image.naturalWidth*(kind==='m74' ? .67:1));
  const x=kind==='m74' ? .31:.5,y=kind==='m74' ? .44:.5;
  c.drawImage(image,center-image.naturalWidth*x*scale,center-image.naturalHeight*y*scale,
    image.naturalWidth*scale,image.naturalHeight*scale);
  c.globalCompositeOperation='destination-in';
  c.translate(center,center);
  if(kind==='m104') c.scale(1,.54);
  const mask=c.createRadialGradient(0,0,0,0,0,center);
  mask.addColorStop(0,'white');mask.addColorStop(.5,'#fffffff0');mask.addColorStop(.82,'#ffffff69');mask.addColorStop(1,'#ffffff00');
  c.fillStyle=mask;c.fillRect(-size,-size*2,size*2,size*4);
  return cacheSprite(plates,kind,plate);
}

export function loadSkyImages(){
  return Promise.all(['m74','m104','m13'].map(kind=>{
    if(!plateJobs.has(kind)){
      const job=new Promise(resolve=>{
        const image=new Image();image.decoding='async';
        image.onload=()=>{photos.set(kind,image);resolve();};
        image.onerror=()=>{plateJobs.delete(kind);resolve();};
        image.src='/sky/'+kind+'.jpg';
      });
      plateJobs.set(kind,job);
    }
    return plateJobs.get(kind);
  }));
}

function glow(color){
  if(sparks.has(color)) return sparks.get(color);
  const sprite=canvasOf(80),c=skyContext(sprite);
  const halo=c.createRadialGradient(40,40,0,40,40,40);
  halo.addColorStop(0,color+'d0');halo.addColorStop(.22,color+'73');halo.addColorStop(.56,color+'22');halo.addColorStop(1,color+'00');
  c.fillStyle=halo;c.fillRect(0,0,80,80);return cacheSprite(sparks,color,sprite);
}

export function galaxy(c,p,scale){
  const {item,x,y,r}=p,image=photos.get(item.kind);
  const photo=plates.get(item.kind) || (image && maskPlate(image,item.kind));
  const haze=r*(item.kind==='m104'?1.68:1.53);
  c.drawImage(glow(item.color),x-haze,y-haze,haze*2,haze*2);
  const stride=Math.max(1,Math.ceil(item.members.length/45));
  c.fillStyle=item.color+'88';
  for(let i=1;i<item.members.length;i+=stride){
    const n=item.members[i],sx=x+(n.x-item.x)*scale*.86,sy=y+(n.y-item.y)*scale*.86;
    if(Math.abs(sx-x)+Math.abs(sy-y)<r*.95) continue;
    c.beginPath();c.arc(sx,sy,.75+(i%4)*.22,0,tau);c.fill();
  }
  if(!photo){
    const core=r*.35;c.drawImage(glow('#e3edff'),x-core,y-core,core*2,core*2);return;
  }
  c.save();c.translate(x,y);c.rotate(item.tilt);
  c.globalCompositeOperation='screen';
  const extent=r*(item.kind==='m104'?1.35:1.15);
  c.drawImage(photo,-extent,-extent,extent*2,extent*2);
  c.restore();
}

function planetSprite(color,kind){
  const key=color+kind;
  if(planets.has(key)) return planets.get(key);
  const sprite=canvasOf(96),c=skyContext(sprite);
  c.translate(48,48);
  const r=kind==='meeting'?24:29;
  c.drawImage(glow(color),-46,-46,92,92);
  function ring(from,to){
    c.save();c.rotate(-.36);c.strokeStyle=color+'dc';c.lineWidth=3.1;
    c.beginPath();c.ellipse(0,1,42,11,0,from,to);c.stroke();c.restore();
  }
  if(kind==='meeting') ring(Math.PI,tau);
  const surface=c.createRadialGradient(-r*.36,-r*.42,0,2,3,r*1.28);
  surface.addColorStop(0,'#f2f4ff');surface.addColorStop(.25,color);surface.addColorStop(.58,color);
  surface.addColorStop(.88,'#29334e');surface.addColorStop(1,'#131b34');
  c.fillStyle=surface;c.beginPath();c.arc(0,0,r,0,tau);c.fill();
  if(kind==='meeting') ring(0,Math.PI);
  if(kind==='conversation'){
    c.fillStyle='#e8f3ff';c.beginPath();c.arc(26,-23,6,0,tau);c.fill();
  }
  return cacheSprite(planets,key,sprite);
}

export function planet(c,p){
  const extent=p.r*1.58;
  c.drawImage(planetSprite(p.item.groupNode.color,p.item.kind),p.x-extent,p.y-extent,extent*2,extent*2);
}

export function pointOn(line,t){
  const u=1-t;
  return {x:u*u*line.x0+2*u*t*line.cx+t*t*line.x1,y:u*u*line.y0+2*u*t*line.cy+t*t*line.y1};
}

function pulse(c,line,t,sign,color){
  const {x,y}=pointOn(line,t);
  const tail=Math.min(.105,17/Math.max(1,line.length));
  const prior=pointOn(line,Math.max(0,Math.min(1,t-sign*tail)));
  const fade=c.createLinearGradient(prior.x,prior.y,x,y);
  fade.addColorStop(0,color+'00');fade.addColorStop(1,color+'db');
  c.strokeStyle=fade;c.lineWidth=1.6;c.beginPath();c.moveTo(prior.x,prior.y);c.lineTo(x,y);c.stroke();
  c.drawImage(glow(color),x-5,y-5,10,10);
  c.fillStyle='#edfaff';c.beginPath();c.arc(x,y,1.15,0,tau);c.fill();
}

function meteor(c,target,t,width,height){
  const length=Math.min(170,Math.max(64,width*.23));
  const dx=target.x>width*.56?-length:length,dy=target.y>height*.48?length*.45:-length*.45;
  if(t<1){
    const u=(1-t)**1.6,x=target.x-u*dx,y=target.y-u*dy;
    const tail=.22*Math.sin(t*Math.PI),tx=x-dx*tail,ty=y-dy*tail;
    const gradient=c.createLinearGradient(tx,ty,x,y);
    gradient.addColorStop(0,'#c6defa00');gradient.addColorStop(1,'#e8f9ffe8');
    c.globalAlpha=Math.sin(t*Math.PI)**.5;c.strokeStyle=gradient;c.lineWidth=1.9;
    c.beginPath();c.moveTo(tx,ty);c.lineTo(x,y);c.stroke();
    c.drawImage(glow('#cae7ff'),x-6,y-6,12,12);
  }else{
    c.globalAlpha=Math.max(0,1-(t-1)*2)*.52;
    c.strokeStyle='#c4e9ff';c.lineWidth=1;
    c.beginPath();c.arc(target.x,target.y,3+(t-1)*35,0,tau);c.stroke();
  }
  c.globalAlpha=1;
}

// Idle light only redraws the transparent foreground, independent of layout and text measurement.
export class SkyMotion {
  constructor(canvas){
    this.canvas=canvas;this.c=skyContext(canvas);this.elapsed=0;
  }
  resize(w,h,ratio,renew=false){
    // Moving pinpoints have no text. Keep Retina resolution for the static map and its labels.
    ratio=Math.min(ratio,1);
    this.width=w;this.height=h;this.ratio=ratio;
    const width=Math.round(w*ratio),height=Math.round(h*ratio);
    sizeSurface(this.canvas,width,height,renew);
  }
  stop(){
    clearTimeout(this.timer);cancelAnimationFrame(this.frame);this.timer=this.frame=0;this.running=false;this.last=0;
    if(this.width) this.c.clearRect(0,0,this.width,this.height);
  }
  update(scene,enabled){
    this.scene=scene;
    if(!enabled || !scene || (!scene.lines.length && !scene.updates.length)){if(this.running) this.stop();return;}
    if(!this.running){
      this.running=true;this.last=performance.now();
      this.tick(this.last);
    }else this.paint();
  }
  tick(now){
    if(!this.running) return;
    this.elapsed+=Math.min((now-this.last)/1000,.12);this.last=now;this.paint();
    this.timer=setTimeout(()=>{this.frame=requestAnimationFrame(time=>this.tick(time));},18);
  }
  paint(){
    const c=this.c,scene=this.scene,now=this.elapsed;
    c.setTransform(this.ratio,0,0,this.ratio,0,0);c.clearRect(0,0,this.width,this.height);
    const lines=scene.lines, limit=Math.min(scene.limit,lines.length);
    for(let slot=0;slot<limit;slot++){
      let line=lines[slot];
      const rotating=lines.length>limit;
      // Each light switches routes only during the dark gap between trips.
      const phase=rotating?now/(4.1+slot*.18)+(slot*.618)%1:now/line.period+line.phase;
      const cycle=Math.floor(phase),t=phase-cycle;
      if(t>.84) continue;
      if(rotating) line=lines[(slot+cycle*limit)%lines.length];
      const progress=t/.84;
      c.globalAlpha=line.light*Math.sin(progress*Math.PI)**.42;
      if(line.meet && (!line.forward && !line.reverse || cycle%2===0)){
        pulse(c,line,progress*.5,1,'#ffce94');pulse(c,line,1-progress*.5,-1,'#ffce94');
      }else{
        const forward=line.forward && (!line.reverse || cycle%2===0);
        pulse(c,line,forward?progress:1-progress,forward?1:-1,'#a3d8ff');
      }
    }
    c.globalAlpha=1;
    const time=now-1.2,interval=10.5;
    if(time>=0 && scene.updates.length){
      const index=Math.floor(time/interval),t=(time%interval)/1.3;
      const target=scene.updates[index%scene.updates.length];
      const age=Date.now()/1000-target.modified;
      if(t<1.5 && age>=0 && age<86400) meteor(c,target,t,this.width,this.height);
    }
  }
}
