// The five exposed linings are cut from the same stock as the points.
import {POINTS, SIDE, type Scene,type Point,type XY,ease} from './geometry';
import {figure} from './figures';


// Movement changes which lining is exposed, using the same lightness order
// across all five pages. Rose sits on the workshop return and journal hinge.
const swatches:Record<Point,string[]> = {
 workshop:['#c6cde7','#818eb0','#66567d','#454566','#32384f','#171b2c'],
 maps:['#b2cfdf','#6b98ad','#4f698a','#374856','#263847','#172330'],
 journal:['#d6b4c6','#a37e9d','#80546e','#544362','#3a3249','#221c2e'],
 library:['#d2c7e7','#9d91c2','#74698f','#514569','#38324c','#201b31'],
 sketches:['#c8d6f1','#899dcc','#6d78a5','#514b74','#353956','#1a1f36']
};
type G=CanvasRenderingContext2D;
type Fill=string|CanvasGradient;
const ramp=(a:number,b:number,t:number)=>ease((t-a)/(b-a));
const mix=(a:XY,b:XY,u:number):XY=>[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u];
let fibres:HTMLCanvasElement|undefined;
function paper(g:G,w:number,h:number){
 if(!fibres){
  const c=document.createElement('canvas'); c.width=c.height=300;
  const ctx=c.getContext('2d')!,im=ctx.createImageData(300,300);
  let seed=93;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<im.data.length;i+=4){
   const n=rand()<.5?255:0;
   im.data[i]=im.data[i+1]=im.data[i+2]=n; im.data[i+3]=rand()*21;
  }
  ctx.putImageData(im,0,0);
  for(let i=0;i<2100;i++){
   const x=rand()*300,y=rand()*300;
   ctx.strokeStyle=i%2?'#e4eaf419':'#0e0c1028';ctx.lineWidth=.42;
   ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+rand()*8-4,y+rand()*4-2);ctx.stroke();
  }
  fibres=c;
 }
 g.save();g.globalCompositeOperation='overlay';g.fillStyle=g.createPattern(fibres,'repeat')!;g.fillRect(0,0,w,h);g.restore();
}
function tools(g:G){
 const trace=(p:XY[])=>{g.beginPath();for(const v of p)g.lineTo(...v);g.closePath()};
 const poly=(ink:Fill,...p:XY[])=>{trace(p);g.fillStyle=ink;g.fill()};
 const line=(ink:Fill,weight:number,...p:XY[])=>{g.beginPath();for(const v of p)g.lineTo(...v);g.strokeStyle=ink;g.lineWidth=weight;g.stroke()};
 const grad=(a:XY,b:XY,...inks:string[])=>{const f=g.createLinearGradient(...a,...b);inks.forEach((c,i)=>f.addColorStop(i/(inks.length-1),c));return f};
 const edge=(a:XY,b:XY,c:XY,hi:string,lo:string)=>{
   const v=mix(b,c,.5);
   poly(grad(a,v,hi,lo),a,b,c);
   poly('#0d0a1136',a,c,v);line('#e1e8f373',.88,a,v);
 };
 const gem=(a:XY,r:number,col:string)=>{
  const [x,y]=a;
  poly(col,[x-r,y],[x,y-r*1.4],[x+r,y],[x,y+r*1.4]);poly('#25203565',[x-r,y],[x+r,y],[x,y+r*1.4]);
 };
 return {trace,poly,line,grad,edge,gem};
}
export function ground(g:G,w:number,h:number){
 const f=g.createRadialGradient(w*.48,h*.43,1,w*.5,h*.46,Math.max(w,h)*.66);
 f.addColorStop(0,'#252936');f.addColorStop(.51,'#151b26');f.addColorStop(1,'#090c17');
 g.fillStyle=f;g.fillRect(0,0,w,h);
 const {line}=tools(g);
 // Scattered flecks in the dark paper.
 for(let i=1;i<164;i++){
  const x=w*(.5+.5*Math.sin(i*23.83)),y=h*(.5+.5*Math.sin(i*8.87+2));
  line(i%4?'#899dcc36':'#c29bad60',i%9?.7:1.3,[x,y],[x+1+i%3,y-1]);
 }
}
export function finish(g:G,w:number,h:number,s:Scene){
 const t=s.drive;
 const opening=s.quiet?ease(t):ramp(.68,.94,t);
 const strength=s.quiet?ramp(.05,.72,t):ramp(.728,.818,t);
 const {trace,poly,line,grad,edge,gem}=tools(g);
 if(strength>0){
  g.save();
  g.globalAlpha=strength;
  const narrow=w<930, {x,y,w:ww,h:hh}=s.work;
  const right=x+ww, mid=x+ww/2, floor=y+hh;
  const top=y-64;
  const L=x-(narrow?10:23),R=right+(narrow?10:23);
  const active=POINTS.filter(p=>s.leaves[p].w>2);
  const wide=active.length===1;
  const a=active[0]??'workshop';
  const colors=swatches[wide?a:'workshop'];
  const [lit,fire,shade,deep]=colors;
  const topY=s.control.y-11;
  const crown=narrow?5:Math.min(topY,top-8);
  const hem=narrow?floor+59:floor+124;
  // A broad return under the working surface. The corner pleats share
  // their roots with the crown and open out to the two reading margins.
  const ml:XY=[L,top],mr:XY=[R,top];
  const sl:XY=[L-(narrow?0:23),floor+(narrow?43:79)],sr:XY=[R+(narrow?0:23),sl[1]];
  const body:XY[]=[ml,[L+(narrow?0:42),crown],[R-(narrow?0:42),crown],mr,sr,[right,hem],[x,hem],sl];
  g.save();g.shadowColor='#08070bba';g.shadowBlur=22;g.shadowOffsetY=12;
  poly(grad(ml,sr,deep,'#1f1b2b',deep),...body);g.restore();
  for(const sign of [-1,1]){
   const left=sign<0,outer=left?L:R;
   const ox=left?x:right;
   const sh=left?sl:sr;
   const vt:XY=[outer,top],tip:XY=[outer-sign*(narrow?0:42),crown];
   const reach=narrow?0:Math.min(60,Math.max(0,left?L-5:w-R-5));
   const end:XY=[outer+sign*reach,crown+(wide&&a==='maps'?-15:wide&&a==='library'?32:19)];
   const root:XY=[mid+sign*ww*.105,crown+1];
   if(!narrow){
    edge(vt,end,tip,lit,fire);
    edge(root,tip,vt,fire,shade);
    poly(grad(tip,root,shade,deep),tip,root,mix(vt,root,.48));
    poly('#18131f77',vt,root,mix(root,vt,.66),mix(vt,[mid,top],.43));
    line('#d7dbf085',1,vt,root);
    line('#b6c8e252',.9,[mid,crown+48],[outer-sign*20,crown+48]);
    gem([mid,crown+48],3,lit);
    // Laminated tips keep the five-point silhouette legible in profile.
    const ankle:XY=[outer+sign*reach,hem+9],foot:XY=[ox,hem];
    edge(sh,foot,ankle,fire,deep);
    edge([mid,hem-37],foot,sh,shade,deep);
    poly(fire,ankle,mix(ankle,foot,.42),mix(ankle,sh,.54));
    line('#9fb6d975',1,foot,[mid,hem-5]);
   }
   const ridge:XY=[outer+sign*(narrow?0:13),floor-4];
   poly(grad(vt,sh,shade,fire,deep),vt,ridge,sh,[ox,floor+26]);
  }
  // The floor is one sheet. Its long bevels are inside the actual work bounds.
  const endY=floor+(narrow?35:67);
  const lip:XY=[mid,endY+(narrow?4:16)];
  const frame:XY[]=[ml,mr,[R+(narrow?0:12),endY],lip,[L-(narrow?0:12),endY]];
  poly('#372e51',...frame.map(([u,v]):XY=>[u,v+5]));
  poly('#899dcc',...frame.map(([u,v]):XY=>[u,v+2]));
  poly(grad(ml,sr,'#bac8e6','#e9edff','#d9e1f4','#a6b6d6'),...frame);
  line('#edf1ff',1.6,ml,mr);
  for(const sign of [-1,1]){
   const ux=sign<0?x:right,ox=sign<0?L:R;
   const pt:XY=[ox,top];
   poly('#65567e29',pt,[ox+sign*(narrow?0:12),endY],[ux,floor]);
   poly('#f3f7f975',pt,[ux,y],[ux,floor]);
   if(ww>470){
    const c:XY=[mid+sign*Math.min(ww*.31,162),y-30];
    const v:XY=[ux-sign*6,y-30];
    line('#3755838a',.9,c,v);gem(c,2.6,'#80546e');
   }
   if(!narrow){
    const far:XY=[ux-sign*6,floor+5];
    line('#53628553',.9,[mid,floor+5],far);
   }
  }
  if(!narrow){
   const z:XY=[mid,hem-20];
   for(const side of [-1,1]){
    edge(z,[mid+68*side,hem-33],[mid+25*side,hem-3],lit,fire);
    line('#a5bbdcbb',.8,[mid+side*28,hem-14],[mid+side*86,hem-16]);
   }
  }else{
   // Turned edge below the phone navigation.
   line('#a5bbdc',1,[L,top],[R,top]);
   poly(grad([0,hem],[0,hem+20],deep,shade),[L,endY],lip,[R,endY],[R,hem+21],[L,hem+21]);
   poly(grad([0,h-55],[0,h],deep,'#17141b'),[10,h-54],[w-10,h-54],[w-10,h-3],[10,h-3]);
   line('#8da9d2aa',.9,[10,h-54],[w-10,h-54]);

  }
  // One distinct spine for each destination, folded from its own lining.
  for(const p of active){
   const r=s.leaves[p],sgn=SIDE[p]==='left'?-1:1;
   const amount=Math.min(1,r.w/Math.min(205,w*.2));
   const [hi,midInk,lo,shadow,paperInk,foot]=swatches[p];
   const X=r.x,W=r.w,Y=r.y,H=r.h, X1=X+W,Y1=Y+H,cx=X+W/2;
   if(W<34)continue;
   g.save();g.globalAlpha*=amount;
   const compact=!wide||narrow;
   const crease=narrow?Y:Y-56;
   const topLift=narrow?0:compact?15:Math.min(74,(crease-8)*.74);
   const height=crease-topLift;
   const join=sgn<0?X1:X;
   const far=sgn<0?X:X1;
   const layers=p==='library'?5:p==='maps'?6:p==='journal'?3:p==='sketches'?4:3;
   if(!narrow){
    const j0:XY=[join,Math.max(Y,top)],j1:XY=[join,Math.min(Y1,endY)];
    const v0:XY=[sgn<0?L:R,top],v1:XY=[sgn<0?L-12:R+12,endY];
    if(j1[1]>j0[1]){
     for(let i=0;i<layers;i++){
      const u=i/layers,v=(i+1)/layers;
      const p0=mix(v0,j0,u),p1=mix(v1,j1,u),q0=mix(v0,j0,v),q1=mix(v1,j1,v);
      poly(grad(p0,q0,i%2?hi:lo,i%2?lo:shadow),p0,q0,q1,p1);
      poly('#1f1a2c42',p0,q1,p1);
      line('#d5dfef68',.84,p0,p1);
     }
    }
   }
   const cut=Math.min(27,W*.08);
   const rect:XY[]=[[X,crease],[X1,crease],[X1,Y1-cut],[X1-cut,Y1],[X+cut,Y1],[X,Y1-cut]];
   if(!narrow)for(let i=layers;i>=1;i--){
    const run=i/layers;
    const off=sgn*run*Math.min(21,w*.018);
    const liftY=run*(compact?8:20);
    const tip:XY=[far+off,crease-liftY*(p==='maps'?2:1)];
    const bot:XY=[far+off,Y1-cut-liftY*(p==='library'?1.6:.74)];
    const apex:XY=[join,Y1-cut];
    poly(grad(tip,bot,midInk,shadow,lo),[cx,crease],tip,bot,apex);
    line('#bacbe485',1,tip,bot);
    edge([far,Y1-cut],bot,[far+off,Y1+run*13],midInk,shadow);
   }
   g.save();g.shadowColor='#0c0a11b0';g.shadowBlur=14;g.shadowOffsetY=7;
   poly(grad([X,Y],[X1,Y1],paperInk,foot,paperInk),...rect);g.restore();
   trace(rect);g.save();g.clip();
   poly(grad([X,Y],[X+14,Y],'#d8e2f019','#e4eef300'),[X,Y],[X+14,Y],[X+14,Y1],[X,Y1]);
   poly(grad([X1-20,Y],[X1,Y],'#0d0a1100','#0d0a1147'),[X1-20,Y],[X1,Y],[X1,Y1],[X1-20,Y1]);
   line(hi+'44',.75,[X+7,Y],[X+7,Y1-16],[X+21,Y1-5],[X1-20,Y1-5],[X1-7,Y1-16],[X1-7,Y]);
   g.restore();
   if(!narrow){
    // Lift the two ends of the page to meet the moving crease.
    const rootHeight=Math.min(50,topLift*.72);
    for(const sign of [-1,1]){
     const shoulder:XY=[cx+sign*W*.335,crease-topLift*.5];
     const outer:XY=[cx+sign*W*.46,crease];
     edge([cx,crease-rootHeight],shoulder,outer,lo,shadow);
     poly(grad(shoulder,[cx,crease],lo,shadow),[cx,crease-rootHeight],outer,[cx,crease+12]);
    }
    // The backing fans are part of the title fold. Each tip grows
    // out of the same hinge that receives the moving figure.
    for(const sign of [-1,1]){
     const border=sign<0?X:X1;
     const anchor:XY=[cx,crease+14];
     const outer:XY=[border,crease+1];
     const halo:XY=[border+sign*12,height+(p==='maps'?0:topLift*.47)];
     for(let j=0;j<layers;j++){
      const u=j/layers,v=(j+1)/layers;
      const q:XY=[cx+sign*W*.23,crease-topLift*.32];
      const from=mix(halo,q,u),to=mix(halo,q,v);
      from[1]+=Math.sin(u*Math.PI)*topLift*(p==='sketches'?-.64:.26);
      edge(anchor,from,to,j%2?midInk:hi,lo);
     }
     edge(anchor,outer,halo,shadow,midInk);
     const turn:XY=[border-sign*cut,Y1];
     edge(turn,[border,Y1-cut],[border,Y1],lo,hi);
    }
    poly(grad([cx,crease],[cx,Y],shadow,paperInk),[X,crease],[cx,crease+5],[X1,crease],[X1,Y],[X,Y]);
    poly(lo,[X,crease],[X+cut,crease+2],[X,Y]);
    poly(lo,[X1,crease],[X1-cut,crease+2],[X1,Y]);
    line(hi+'bc',1,[X,crease],[cx,crease+5],[X1,crease]);
    line(hi+'6b',.85,[X+19,Y],[cx-7,Y]);line(hi+'6b',.85,[cx+7,Y],[X1-19,Y]);gem([cx,Y],2.9,hi);
   }else{
    for(const sign of [-1,1]){
     const outer:XY=[sign<0?X:X1,Y];
     const v:XY=[cx+sign*35,Y-14];
     edge(outer,v,[cx+sign*15,Y],hi,lo);
     poly(shadow,[cx,Y-24],v,[cx,Y]);
    }
   }
   g.restore();
   if(s.gesture?.kind!==p&&amount>.9){
     g.save();figure(g,w,h,s,p,1);g.restore();
   }
  }
  g.restore();
 }
 // The fibres belong to the paper. They are laid on a copy of what is painted,
 // kept only where that copy is painted, and put back, so nothing lands on the
 // clear desk outside the star.
 const laid=document.createElement('canvas');
 laid.width=g.canvas.width;laid.height=g.canvas.height;
 const c=laid.getContext('2d')!;
 c.drawImage(g.canvas,0,0);
 c.setTransform(g.getTransform());paper(c,w,h);c.setTransform(1,0,0,1,0,0);
 c.globalCompositeOperation='destination-in';c.drawImage(g.canvas,0,0);
 g.save();g.setTransform(1,0,0,1,0,0);g.globalCompositeOperation='copy';g.drawImage(laid,0,0);g.restore();
}
