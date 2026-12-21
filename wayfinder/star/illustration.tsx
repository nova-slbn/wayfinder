// These small paper scenes live in the unused tail of a page. The
// scrollable print takes its natural height before this fold gets any.
import React,{useLayoutEffect,useRef} from 'react';
import {Platform,View} from 'react-native';
import {type Point,type XY} from './geometry';

export function Tail({kind}:{kind:Point}){
 const ref=useRef<HTMLCanvasElement>(null);
 useLayoutEffect(()=>{
  const c=ref.current;if(!c)return;
  const draw=()=>{
   const {clientWidth:w,clientHeight:h}=c,d=Math.min(2,devicePixelRatio);
   c.width=w*d;c.height=h*d;
   if(h<85||w<100)return;
   const g=c.getContext("2d")!;
   const r=Math.min(w/360,h/250,1.38);
   g.setTransform(d*r,0,0,d*r,d*w/2,d*(h-Math.min((h-r*250)*.37,72)));
   scene(g,kind);
  };
  const size=new ResizeObserver(draw);size.observe(c);draw();return()=>size.disconnect();
 },[kind]);
 if(Platform.OS!=='web'||!['library','maps','sketches'].includes(kind))return null;
 return <View pointerEvents="none" style={{flexGrow:1,minHeight:0}}><canvas ref={ref} aria-hidden style={{position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none'}}/></View>;
}
function scene(g:CanvasRenderingContext2D,kind:Point){
 const fold=(a:string,b:string,...pts:XY[])=>{
  const f=g.createLinearGradient(...pts[0],...pts[pts.length-1]);f.addColorStop(0,a);f.addColorStop(1,b);
  g.fillStyle=f;g.beginPath();pts.forEach(v=>g.lineTo(...v));g.closePath();g.fill();
  g.lineWidth=.58;g.strokeStyle='#c8d6ea41';g.beginPath();g.moveTo(...pts[0]);g.lineTo(...pts[1]);g.stroke();
 };
 const star=(x:number,y:number,r:number,a:number)=>{
  g.save();g.translate(x,y);g.rotate(a);
  for(let i=0;i<5;i++){
   g.rotate(Math.PI*.4);
   fold('#d5dfee','#4773b5',[0,-r],[0,0],[.31*r,-.39*r]);
   fold('#7c9ccc','#6288c2',[0,-r],[0,0],[-.31*r,-.39*r]);
  }g.restore();
 };
 const glow=g.createRadialGradient(0,-114,1,0,-114,145);
 glow.addColorStop(0,kind==='maps'?'#4a89a443':'#8572ba2e');glow.addColorStop(1,'#6d91c600');
 g.fillStyle=glow;g.fillRect(-180,-250,360,250);
 for(let j=1;j<49;j++){
  const x=Math.cos(j*14.61)*134,y=-122+92*Math.sin(j*7);
  star(x,y,j%7===0?3:1.13,j);
 }
 if(kind==='maps'){
  const c:XY=[46,-153];
  for(let j=0;j<18;j++){
   const p=(i:number):XY=>[c[0]+Math.sin(i*Math.PI/9)*45,c[1]+Math.cos(i*Math.PI/9)*45];
   fold(j%3?'#afc3e0':'#96b0d6','#6c90c6',p(j),p(j+1),c);
  }
  for(const [x,y,w] of [[52,-133,89],[-79,-107,95],[105,-89,68],[-26,-161,103]]){
   fold('#8bb8cb','#22313a',[x,y],[x-w,-37],[x-16,-24]);
   fold('#4e6c79','#151b23',[x,y],[x+w,-34],[x-16,-24]);
   fold('#e5eff3','#71a5bb',[x,y],[x-w*.32,y+(-37-y)*.32],[x-10,y+26],[x-6,y+43]);
   fold('#aac9d7','#42616e',[x,y],[x-6,y+43],[x+5,y+22],[x+w*.32,y+(-34-y)*.32]);
  }
  fold('#355f71','#1d252f',[-154,-65],[-40,-53],[122,-19],[30,-7]);
  fold('#72a9c0','#253841',[170,-70],[-8,-30],[-104,-19],[52,-16]);
  fold('#81b2c7','#1d2c33',[-164,-47],[-71,-67],[31,-12]);
  fold('#81a0ce','#7c68b5',[-123,-185],[-72,-199],[-106,-181]);
  fold('#90abd4','#634e9e',[-117,-170],[-72,-199],[-106,-181]);
 }else if(kind==='sketches'){
  const joint:XY=[0,-81];
  fold('#88a5d1','#56448a',[14,-131],[119,-200],joint);
  fold('#648ac3','#3d3062',[119,-200],[68,-91],joint);
  fold('#c0cfe6','#614c9b',[119,-200],[86,-110],[68,-91]);
  fold('#b0c3e0','#826fb8',[-68,-102],[-105,-164],[-31,-95]);
  fold('#8370b9','#31274e',[-105,-164],[-83,-110],[-31,-95]);
  fold('#809fcd','#7c68b5',[-137,-137],[-105,-164],[-95,-145]);
  fold('#6b8fc6','#5b4891',[-83,-110],joint,[-42,-53]);
  fold('#483973','#7a66b4',joint,[151,-129],[25,-59]);
  fold('#9fb6d9','#6b55ab',joint,[151,-129],[51,-87]);
  fold('#cad7ea','#6e91c6',[-21,-110],[19,-127],[26,-59]);
  fold('#7798ca','#6c56ac',[-42,-53],[19,-127],[26,-59]);
  fold('#7899cb','#44356d',[-37,-91],[-105,-28],[-12,-76]);
  fold('#d8e2f0','#4c78b9',[-27,-89],[-122,-31],[-87,-32]);
  fold('#809fcd','#3c3060',[0,-68],[-132,-23],[-79,-9]);
  fold('#6751a4','#8472b9',[0,-68],[-79,-9],[-36,-24]);
 }else{
  for(const u of [-1,1]){
   g.save();g.scale(u,1);
   fold('#537dbc','#43356b',[0,-17],[131,-60],[145,-81],[0,-52]);
   for(let i=0;i<6;i++){
    const x=138-i*9,y=-71-i*10;
    fold(i%2?'#7899cb':'#aabfde','#4d3d7b',[x,y],[0,-26],[x-28,y+33]);
    fold('#cfdbec','#4571b2',[x,y],[0,-26],[x-42,y-5]);
   }
   fold('#e1ecf1','#5c84bf',[0,-26],[62,-142],[28,-116]);
   g.restore();
  }
  star(-14,-180,37,.18);star(43,-146,16,.48);star(-60,-122,10,.12);star(49,-212,7,1);
 }
}
