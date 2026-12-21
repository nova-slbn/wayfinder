import {surgeStrip} from "./charge.mts";
import {paintPointStock} from "./diagonals.mts";
import {charge as ribbon, foldSpiral, orientMark} from "./maker.mts";
import {finish,ground} from "./stock";
import {figure} from "./figures";
import {useLayoutEffect, useRef} from "react";
import {POINTS, type XY, type Scene, ease} from "./geometry";

const TAU = Math.PI*2;
const mix = (a:XY,b:XY,k:number):XY => [a[0]+k*(b[0]-a[0]),a[1]+k*(b[1]-a[1])];
const polar = (angle:number,r:number):XY => [r*Math.cos(angle),r*Math.sin(angle)];
const step = (a:number,b:number,t:number) => ease((t-a)/(b-a));

export function Spiral({scene,width,height}:{scene:Scene;width:number;height:number}){
 const ref = useRef<HTMLCanvasElement>(null);
 useLayoutEffect(()=>{
  const canvas=ref.current!;
  const ratio=Math.min(devicePixelRatio||1,2);
  if(canvas.width!==Math.round(width*ratio)||canvas.height!==Math.round(height*ratio)){
   canvas.width=Math.round(width*ratio); canvas.height=Math.round(height*ratio);
  }
  const g=canvas.getContext('2d')!;
  g.setTransform(ratio,0,0,ratio,0,0);
  g.clearRect(0,0,width,height);
  g.save();
  if(scene.settings.w){
   const {x,y,w,h}=scene.settings;
   g.beginPath();g.rect(0,0,width,height);g.rect(x,y,w,h);g.clip("evenodd");
  }
  // During the break the torn faces cover the whole background.
  const covered=!scene.quiet && scene.drive>=.055 && scene.drive<=.715;
  if(!covered)ground(g,width,height);
  paint(g,scene,width,height);
  if(!covered || scene.drive<.115)finish(g,width,height,scene);
  g.restore();

  canvas.dataset.phase=String(scene.drive);
 },[scene,width,height]);
 return <canvas ref={ref} aria-hidden style={{position:'absolute',left:0,top:0,width,height,pointerEvents:'none'}}/>;
}

export function paint(g:CanvasRenderingContext2D,s:Scene,w:number,h:number){
 g.save();
 chargePaper(g,s,w,h);
 g.restore();
}
function chargePaper(g:CanvasRenderingContext2D,s:Scene,w:number,h:number){
 const t=s.quiet?0:s.drive;
 const R=Math.min(w*.49,h*.46,410);
 const seed=R*.235, x=w/2, y=h/2+(w<930?0:20)-R*.065;
 const at=(id:string)=>s.faces.find(f=>f.id===id)!.points;
 const face=(color:string|CanvasGradient,...pts:XY[])=>{
  g.fillStyle=color;g.beginPath();g.moveTo(...pts[0]);
  for(let i=1;i<pts.length;i++)g.lineTo(...pts[i]);
  g.closePath();g.fill();
 };
 const wash=(a:XY,b:XY,start:string,end:string)=>{
  const f=g.createLinearGradient(...a,...b);f.addColorStop(0,start);f.addColorStop(1,end);return f;
 };
 const glow=(r:number,c:string)=>{
  const f=g.createRadialGradient(0,0,0,0,0,r);
  f.addColorStop(0,c);f.addColorStop(1,'#899dcc00');g.fillStyle=f;g.fillRect(-r,-r,2*r,2*r);
 };
 const spread=s.quiet?s.drive:step(.68,.94,t);
 const charge=step(.005,.162,t), recoil=step(.44,.571,t);
 const maxZoom=1+2.26+.4;
 const zoom=1+charge*2.26+.4*step(.32,.425,t)-3.13*recoil+.47*step(.62,.83,t);
 const cover=step(0,.055,t)*(1-step(.715,.834,t));
 const D=Math.hypot(w,h);
 const noise=(i:number)=>{const v=Math.sin(i*58.321+11)*3291.451;return v-Math.floor(v)};
 const after=step(.431,.451,t)*(1-step(.451,.666,t));
 const shake=R*.035*after;
 if(cover>0){
   g.globalAlpha=cover;g.fillStyle="#090c17";g.fillRect(0,0,w,h);
   g.globalAlpha=1;
 }
 g.save();
 g.translate(x+shake*Math.sin(170*t),y+shake*Math.cos(199*t));
 g.rotate(-.22*charge+.32*recoil-.10*step(.6,.76,t));
 g.scale(zoom,zoom);g.translate(-x,-y);

 // Each half keeps the same torn edge and carries the actual point artwork.
 // The centre runs ahead of the tip. The reverse is warm cream paper.
 const V=at('collar'),O:XY=[x,y];
 const rupture=(i:number,hand:number,tip:XY,draw:()=>void)=>{
  if(t<.37){draw();return}
  const flight=Math.max(0,(t-.418-.018*noise(i*14+hand))/.244);
  if(flight>=1.17)return;
  const axis=Math.atan2(tip[1]-y,tip[0]-x);
  const cut:XY[]=[O];
  for(let n=1;n<24;n++){
   const c=mix(O,tip,n/24);
   const offset=R*(noise(31*i+n)-.5)*.096;
   cut.push([c[0]-Math.sin(axis)*offset,c[1]+Math.cos(axis)*offset]);
  }
  cut.push(tip);
  const normal=axis+hand*Math.PI/2;
  const outside=polar(normal,D*2);
  const far=(pt:XY):XY=>[pt[0]+outside[0],pt[1]+outside[1]];
  const speed=.32+noise(i*41+hand)*.39;
  const lift=Math.min(1,flight*2.7);
  const pivot=mix(O,tip,.42);
  const drift=polar(axis+hand*.44,D*speed*flight**1.56/zoom);
  const turn=hand*flight*(.95+speed);
  const angle=flight*(2.55+1.6*noise(i*11+hand));
  g.save();
  g.translate(pivot[0]+drift[0],pivot[1]+drift[1]);
  g.rotate(axis+turn);
  const enlarge=1+flight*(.63+noise(i+7)*1.32);
  g.scale(enlarge,enlarge*Math.cos(angle));
  g.rotate(-axis);
  g.translate(-pivot[0],-pivot[1]);
  const limit=Math.round(24*step(.366,.458,t));
  const path=[...cut,far(tip),far(O)];
  g.beginPath();path.forEach(([a,b])=>g.lineTo(a,b));g.closePath();g.clip();
  draw();
  if(Math.cos(angle)<0){
   const a=V[(i+5+(hand===1?0:-1))%5];
   face('#ebdfef',O,a,tip);
   face('#c29bad',pivot,a,tip);
   face('#635b79',mix(pivot,a,.68),a,tip);
  }
  if(limit>1){
   const seam=cut.slice(0,limit+1);
   const lip=seam.map((p,j):XY=>mix(p,far(p),(.0003+.004*lift)*Math.sin(Math.PI*j/limit)));
   face('#dedbf4',...seam,...lip.reverse());
   g.beginPath();seam.forEach(([u,v])=>g.lineTo(u,v));
   g.strokeStyle='#292133';g.lineWidth=1.7/zoom;g.stroke();
   g.strokeStyle='#e9edff';g.lineWidth=.8/zoom;g.stroke();
  }
  g.restore();
 };

 // A separate folded lining on each shoulder. Its edge endpoints
 // follow the actual star, including the compressed phone silhouette.
 POINTS.forEach((p,i)=>{
  const [a,u,tip,m]=at(p+'.upper'),[,,v,b]=at(p+'.lower');
  const stock=()=>{
   g.globalAlpha=1-spread;
   paintPointStock(g,tip,m,[a,u,tip,m,O],[O,m,tip,v,b],[a,u,tip,v,b,O]);
   // A short reverse fold tucks the wide end of each point into the
   // joint. Its edge grows out of the valley between adjacent tips.
   const knee=mix(b,m,.35);
   const tuck=mix(knee,O,.41);
   const fold=mix(b,O,.45);
   face(wash(b,O,'#5a71961f','#627fa76a'), b,tuck,O);
   face(wash(b,O,'#0a132700','#53689474'), b,O,mix(a,O,.54));
   face(wash(b,O,'#9eafd637','#94a6ce00'), b,mix(fold,tuck,.06),O);
   g.globalAlpha=1;
  };
  if(t<.37){stock();return}
  rupture(i,-1,tip,stock);
  rupture(i,1,tip,stock);
 });
 g.restore();
 if(t===1||s.quiet&&s.drive>.35)return;


 const wind=step(.02,.17,t);
 const r=seed*zoom*(s.quiet?1-step(0,.35,s.drive):1);
 const rush=step(.763,.858,t);
 const spin=.09*wind-.18*recoil-.37*step(.592,.822,t);
 const width=r*2.1*(1-.14*recoil);
 g.translate(x+shake*Math.sin(170*t),y+shake*Math.cos(199*t));
 const burst=step(.42,.63,t);
 const flare=step(.415,.487,t)*(1-step(.60,.795,t));
 const focus=step(.08,.31,t)*(1-step(.338,.43,t));
 // The rays converge on the same moving focus as the folded shell.
 if(flare+focus>0){
  g.globalAlpha=flare*.72+focus*.32;
  glow(D*.43,'#6c9ce2');
  for(let i=0;i<116;i++){
   const a=i*2.4+noise(i)*.13, d=noise(i+97),wide=.002+noise(i+23)**5*.077;
   const start=focus>0 ? r*(1.14+.92*d) : R*(.05+1.33*d*burst);
   const end=focus>0 ? D*.88 : start+D*(.12+noise(i+15)*.63)*step(.42,.55,t);
   const color=i%7===1?'#f7c9d6':i%5===0?'#f1f2ff':i%3?'#a8caff':'#5269c1';
   face(wash(polar(a,start),polar(a,end),color,color+'12'),polar(a,start),polar(a-wide,end),polar(a+wide*.35,end*.9));
  }
 }
 // Lift the folded ribbon from the five shoulders as the star opens.
 if(t<.86){
  g.save();g.globalAlpha=1-step(.79,.86,t);
  if(wind>0)glow(r*(1.4+wind*.38),'rgba(137,157,204,'+wind*.55+')');
  g.rotate(spin);
  foldSpiral(g,width, (t-.035)/.295);
  g.restore();
 }
 // The white reverse peels off each charged pleat in the same local frame.
 g.save();
 g.rotate(spin);orientMark(g);
 ribbon.fly(g,t,width,seed*maxZoom*2.1,D);
 g.restore();
 g.globalAlpha=1;
 // A second square ribbon springs from behind the charged centre.
 if(t>.566&&t<.866){
  const run=(t-.566)/.209;

  g.save();
  g.globalAlpha=step(.566,.594,t)*(1-step(.805,.866,t));
  g.rotate(spin);orientMark(g);
  glow(seed*(1.4+3*step(0,1,run)),'#84cffe38');
  surgeStrip(g,run,width*(1+13*rush**3));
  g.restore();
 }

}

export function Transition({scene,width,height}:{scene:Scene;width:number;height:number}){
 const ref=useRef<HTMLCanvasElement>(null);
 useLayoutEffect(()=>{
  const canvas=ref.current;
  if(!canvas||!scene.gesture)return;
  const r=Math.min(devicePixelRatio||1,2);
  if(canvas.width!==Math.round(width*r)||canvas.height!==Math.round(height*r)){
   canvas.width=Math.round(width*r);canvas.height=Math.round(height*r);
  }
  const g=canvas.getContext('2d')!;
  g.setTransform(r,0,0,r,0,0);g.clearRect(0,0,width,height);
  figure(g,width,height,scene,scene.gesture.kind,scene.gesture.progress);
 },[scene,width,height]);
 return scene.gesture?<canvas ref={ref} data-figure={scene.gesture.kind} aria-hidden style={{position:'absolute',left:0,top:0,width,height,pointerEvents:'none'}}/>:null;
}
