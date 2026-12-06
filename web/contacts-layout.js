import {hash} from './graph-layout.js';

const pair=(a,b)=>JSON.stringify(a<b?[a,b]:[b,a]);

// Merge repeated evidence and keep the orientation of each original relationship.
export function distinctRoutes(lines){
  const pairs=new Map();
  for(const edge of lines){
    const key=pair(edge.a,edge.b),old=pairs.get(key);
    if(old?.type==='relation'&&edge.type==='relation'){
      if(edge.a===old.a)old.forward=1;else old.reverse=1;
      if(edge.label&&!old.labels.includes(edge.label))old.labels.push(edge.label);
    }else if(!old||edge.type==='relation'){
      pairs.set(key,{...edge,forward:1,reverse:0,labels:edge.label?[edge.label]:[]});
    }
  }
  return [...pairs.values()].map(edge=>({...edge,label:edge.labels.join(' · ')}));
}

// Compare gentle arcs on either side of the chord. Penalize crossings through another star.
export function chooseBend(p,q,points,center){
  const dx=q.x-p.x,dy=q.y-p.y,length=Math.hypot(dx,dy)||1;
  const mx=(p.x+q.x)/2,my=(p.y+q.y)/2,nx=-dy/length,ny=dx/length;
  const outward=(mx-center.x)*nx+(my-center.y)*ny;
  const sign=Math.abs(outward)>2?Math.sign(outward):hash(pair(p.key,q.key))%2?1:-1;
  // Dense scenes use an outward lane, avoiding a scan of every other star for every drawn edge.
  if(points.length>120)return sign*(.15+hash(pair(p.key,q.key))%8/100);
  const obstacles=points.filter(r=>r!==p&&r!==q&&Math.abs(r.x-mx)<Math.abs(dx)/2+length*.35+r.r&&Math.abs(r.y-my)<Math.abs(dy)/2+length*.35+r.r);
  let best=0,score=Infinity;
  for(const bend of [.19,-.19,.30,-.30,.42,-.42,.055]){
    const amount=bend*sign,cx=mx-dy*amount,cy=my+dx*amount;
    let cost=Math.abs(Math.abs(bend)-.19)*5+(bend<0?.3:0),x=p.x,y=p.y;
    for(let i=1;i<=12;i++){
      const t=i/12,u=1-t,xx=u*u*p.x+2*t*u*cx+t*t*q.x,yy=u*u*p.y+2*t*u*cy+t*t*q.y;
      const sx=xx-x,sy=yy-y,ss=sx*sx+sy*sy||1;
      for(const r of obstacles){
        const f=Math.max(0,Math.min(1,((r.x-x)*sx+(r.y-y)*sy)/ss));
        const gap=r.r+6-Math.hypot(r.x-x-sx*f,r.y-y-sy*f);
        if(gap>0)cost+=gap*gap;
      }
      x=xx;y=yy;
    }
    if(cost<score){best=amount;score=cost;}
  }
  return best;
}
