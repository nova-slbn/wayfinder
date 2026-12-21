// The star's seven navigation gestures. All coordinates are relative to
// the crease which carries the leaf's name, including during interruption.
import {type Scene,type XY,type Point,POINTS,ease} from './geometry';
export type Figure=Point|'all'|'settings'|'fold';
const TAU=2*Math.PI;
const pol=(a:number,r:number):XY=>[Math.cos(a)*r,Math.sin(a)*r];
const mix=(a:XY,b:XY,t:number):XY=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const step=(a:number,b:number,t:number)=>ease((t-a)/(b-a));
export function figure(g:CanvasRenderingContext2D,w:number,h:number,s:Scene,kind:Figure,t:number){
 const lasting=kind!=="all"&&kind!=="settings"&&kind!=="fold"&&s.leaves[kind].w>30;
 if(t<=0||t>1||(t===1&&!lasting))return;
 const violet='#735eb0', dark='#3f3265', light='#ccd8eb',steel='#6087c1',ink='#191420',rain='#4f92af',deep='#273a42';
 const a=step(0,.32,t),b=step(.61,1,t), lift=a*(1-b);
 const size=Math.min(w*.46,h*.46,425),O:XY=[0,0];
 const dest=kind==='all'||kind==='fold'||kind==='settings'?s.control:s.tags[kind];
 const dock:XY=kind==='fold'?[s.needle.x,s.needle.y]:[dest.x+dest.w*.5,dest.y+dest.h*.5];
 const active=POINTS.filter(p=>s.leaves[p].w>30);
 const leaf=kind!=="all"&&kind!=="settings"&&kind!=="fold"?s.leaves[kind]:null;
 const mobile=w<930,compact=active.length>1;
 const where:XY=leaf?[leaf.x+leaf.w/2,mobile?leaf.y-19:leaf.y-56-(compact?11:Math.min(44,(leaf.y-56)*.29))]:dock;
 const reach=mobile?27:compact?23:Math.min(leaf?leaf.w*.32:75,Math.max(42,where[1]*1.02));
 const pivot:XY=mix(mix(dock,where,b),[w/2,h/2],lift);
 // The title shares the moving ridge, even as the rest of the page settles.
 if(lasting&&leaf){
  const dx=leaf.x+leaf.w*.5,dy=mobile?leaf.y-3:leaf.y-50;
  const width=Math.min(leaf.w*.28,124);
  g.save();g.globalAlpha=(1-lift*.62)*step(0,.15,t);
  for(const sign of [-1,1]){
   const v:XY=[dx+sign*width,dy-2];
   const cusp:XY=[dx+sign*width*.35,dy-9];
   g.beginPath();g.moveTo(dx,dy);g.lineTo(...v);g.lineTo(...pivot);g.closePath();
   g.fillStyle=sign>0?'#382c5a':'#6751a4';g.fill();
   g.beginPath();g.moveTo(dx,dy);g.lineTo(...cusp);g.lineTo(...pivot);g.closePath();g.fillStyle=sign>0?'#88a5d1':'#806cb7';g.fill();
  }
  g.restore();
 }
 if(lasting)t=Math.min(t,.565);
 const poly=(color:string,...q:XY[])=>{
   g.beginPath();q.forEach(([x,y])=>g.lineTo(x,y));g.closePath();
   g.fillStyle=color;g.fill();
   const shade=g.createLinearGradient(...q[0],...q[1]);
   shade.addColorStop(0,'#0e0a125c');shade.addColorStop(.77,'#c2d1e70a');shade.addColorStop(1,'#c4dbe431');
   g.fillStyle=shade;g.fill();
 };
 const pleat=(root:XY,tip:XY,elbow:XY,c:string,d:string)=>{
  const ridge=mix(tip,elbow,.34);
  poly(c,root,tip,ridge);poly(d,root,ridge,elbow);
  poly('#e3eaf4c0',root,tip,mix(tip,ridge,.053));
 };
 g.save();
 g.globalAlpha=lift*.47;g.fillStyle='#13111c';g.fillRect(0,0,w,h);
 g.globalAlpha=step(0,.15,t)*(1-step(.8,1,t));
 g.translate(...pivot);
 const k=(1-lift)*(lasting?reach:size*.12)+size*lift;
 g.scale(k,k*(lasting?1-b*.30:1));
 // A small, scored pentagon holds the hinge of each configuration.
 function seal(scale:number,spin:number){
  for(let j=0;j<5;j++){
   const ang=-TAU/4+j*TAU/5+spin;
   const p=pol(ang,scale),r=pol(ang+.628,scale*.5),l=pol(ang-.628,scale*.5);
   poly(j%2?violet:steel,O,p,l);poly(dark,O,p,r);
   poly(light,p,mix(p,l,.44),mix(p,O,.24));
  }
 }
 if(kind==='maps'){
  // Wing attachment. Two skinny accordion blanks swing off the same spine.
  for(const sign of [-1,1]){
   g.save();g.scale(sign,1);
   const joint:XY=[.045,.16];
   const swing=step(.04,.48,t)*(1-step(.58,.95,t));
   g.translate(...joint);g.rotate(-1.08*(1-swing)-.12);g.translate(-joint[0],-joint[1]);
   for(let i=6;i>=0;i--){
    const reach=1.07-.077*i;
    const tip:XY=[reach,-.65+i*.166*swing];
    const heel:XY=[reach-.19,-.42+i*.16*swing];
    pleat(joint,tip,heel,i===0?light:i%2?violet:steel,i%2?dark:'#554388');
    poly(ink,joint,mix(heel,tip,.15),heel);
   }
   g.restore();
  }
  seal(.34,t*1.4);
 }else if(kind==='sketches'){
  // The black-to-white sweep of the title card, folded like a lightning pleat.
  g.rotate(-.22);
  for(let i=0;i<7;i++){
   const f=step(.03*i,.22+.04*i,t),u=-1+i*.29;
   const root:XY=[u,.43+(i%2)*.14],tip:XY=[u+.46*f,(-.56+.16*(i%3))*f];
   const turn:XY=[u+.3,.32-.17*(i%3)];
   pleat(root,tip,turn, t<.3+i*.032?ink:light,i%2?violet:'#5e85c0');
   poly(steel,root,[u-.1,.62],mix(root,tip,.45));
  }
  pleat([-1.06,.06],[1.14,-.18],[.32,.12],violet,dark);
  pleat([-.92,.36],[1.22,.22],[.71,.38],light,steel);
 }else if(kind==='journal'){
  // Three reaction panes crease into one page.
  for(let i=0;i<3;i++){
   const skew=(i-1)*(1-step(.14,.58,t))*.5;
   const top=(i-1.5)*.45;
   const p:XY=[-.93+skew,top+.19],q:XY=[.93+skew,top-.19],r:XY=[q[0],q[1]+.43],z:XY=[p[0],p[1]+.43];
   poly(ink,p,q,r,z);
   pleat(p,q,z,[steel,rain,violet][i],[dark,deep,dark][i]);
   pleat(r,z,q,['#6550a1','#2f5464','#483873'][i],ink);
   poly(light,mix(p,z,.73),mix(p,q,.58),mix(z,r,.57));
   poly(ink,mix(p,z,.73),mix(p,q,.55),mix(z,r,.41));
  }
 }else if(kind==='library'){
  // A nested launch, each hull shedding its next smaller copy.
  for(let i=0;i<5;i++){
   g.save();
   const v=step(.035*i,.37+.06*i,t);
   g.rotate(-.43+.59*v+i*.16);
   g.translate((i-2)*.28*v,(2-i)*.16*v);
   const r=(.79-.135*i)*(.5+.5*v);
   g.scale(r,r);
   for(let n=0;n<5;n++){
    const angle=TAU*n/5-TAU/4;
    const tip=pol(angle,1),l=pol(angle-.628,.57),q=pol(angle+.628,.57);
    poly(ink,O,l,tip,q);
    poly(i%2?rain:steel,O,mix(O,tip,.89),mix(O,l,.83));
    poly(i%2?deep:violet,O,mix(O,tip,.89),mix(O,q,.83));
   }
   g.restore();
  }
 }else if(kind==='fold'){
  // Distant lights fold down to the last guiding star.
  const gather=step(.1,.82,t);
  for(let i=0;i<38;i++){
   const u=i*2.4+t*.4,r=(.33+.94*(i%11)/10)*(1-gather);
   g.save();g.translate(...pol(u,r));
   seal((.018+.045*(i%7)/6)*(1-gather),u);g.restore();
  }
  for(let i=0;i<5;i++){
   const ang=i*TAU/5-TAU/4;
   const root=pol(ang,.65*(1-gather));
   pleat(root,pol(ang,.79-.28*gather),pol(ang+.61,.55-.3*gather),light,steel);
   pleat(root,pol(ang,.79-.28*gather),pol(ang-.61,.55-.3*gather),violet,dark);
  }
 }else if(kind==='all'){
  // Five stellar sails spiral up to a single common hub.
  for(let i=0;i<5;i++){
   const ang=i*TAU/5+2.2*ease(t);
   for(let j=0;j<8;j++){
    const q=ang-.15*j;
    pleat(pol(q,.13+j*.092),pol(q-.22,.38+j*.093),pol(q+.24,.29+j*.077),[steel,rain,'#96afcd',violet,'#a496cc'][i],j%2?dark:ink);
   }
  }
  seal(.38,2*ease(t));
 }else if(kind==='settings'){
  // Key turn and segmented power dial.
  for(let j=0;j<30;j++){
   const q=j*TAU/30-2.3*ease(t);
   pleat(pol(q,.29),pol(q+.3,.68),pol(q+.48,.67),j<30*t?rain:light,deep);
  }
  g.rotate(-1.58+ease(t)*2.19);
  pleat([0,-.83],[-.17,.45],[.17,.45],steel,violet);
  seal(.21,0);
 }else{
  // Combination: the two side pockets close, then a third wedge locks in.
  const close=step(.14,.43,t),key=step(.37,.54,t);
  for(const sign of [-1,1]){
   g.save();g.scale(sign,1);g.translate(.42*(1-close),0);
   pleat([0,.63],[.87,-.43],[0,-.09],violet,dark);
   pleat([0,.23],[.96,-.55],[.57,.16],steel,violet);
   pleat([0,.15],[.83,-.4],[.18,.16],ink,'#312a46');
   g.restore();
  }
  g.translate(0,-.85*(1-key));seal(.38,-.4*(1-key));
 }
 g.restore();
}
