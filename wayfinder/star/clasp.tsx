import React, { useRef, useState } from "react";
import { Glyph } from "./glyphs";
import { makerSvg } from "./maker.mts";
import type { Rect } from "./geometry";

const mark = "data:image/svg+xml," + encodeURIComponent(makerSvg());
type Grip = "all" | "fold" | "settings";
const fan = ["#adc3e9","#9caede","#93a0cc","#aa90b8","#d3a4bd"];

// The hinge is at the shared end of all five pleats. Only their tips travel.
function Sails({ spread }: {spread:boolean}) {
  return <svg width="100" height="46" viewBox="0 0 100 46" aria-hidden>
    {fan.map((color,i) => {
      const x=4+i*8, y=4+i*8;
      return <g key={i} style={{transformOrigin:"100px 26px",
        transform:"rotate("+((2-i)*(spread?3.5:0))+"deg)"}}>
        <path fill="#252b4a" d={`M100 26 L${x} ${y} l18 12Z`}/>
        <path fill={color} d={`M100 26 L${x} ${y} l24 8Z`}/>
        <path fill="#596a91" d={`M100 26 L${x+24} ${y+8} l-6 4Z`}/>
      </g>
    })}
  </svg>;
}

function Pin({open,narrow}:{open:boolean;narrow:boolean}) {
  return <svg width="100" height="46" viewBox="0 0 100 46" aria-hidden>
    <g style={{transformOrigin:"0 25px",transform:open?(narrow?"rotate(-7deg)":"rotate(9deg)"):"rotate(0deg)"}}>
      <path fill="#6b7ba4" d="M0 26 93 6 62 36Z"/>
      <path fill="#384261" d="M0 26 93 6 50 24 62 36Z"/>
      <path fill="#aec2e6" d="M0 26 93 6 60 18Z"/>
      <path fill="#d8bad5" d="M0 26 62 36 45 26Z"/>
      <path fill="#7587ac" d="M0 26 45 26 62 36Z"/>
      <path fill="#242e47" d="M73 10Q82 14 81 18L79 20Q80 15 71 11ZM63 12Q74 17 72 26L70 28Q72 18 60 13Z"/>
      <path fill="#26304b" d="M16 10 48 18 35 41Z"/>
      <path fill="#485780" d="M16 10 28 26 35 41 11 34Z"/>
    </g>
  </svg>;
}

export function Clasp({box,narrow,all,adjusting,toggle,fold,settings,opacity}:{
  box:Rect;narrow:boolean;all:boolean;adjusting:boolean;toggle():void;fold():void;settings?:()=>void;opacity:number
}) {
  const [pull,setPull]=useState<{kind:Grip;amount:number}>();
  const start=useRef<{x:number;y:number;id:number} | null>(null);
  const button=(kind:Grip,action:()=>void,child:React.ReactNode)=>{
    const distance=pull?.kind===kind?pull.amount:0;
    const side=kind==="all"?-1:kind==="settings"?1:0;
    const direction=kind==="settings"&&adjusting?-1:1;
    const dy=(narrow?-1:1)*direction;
    const blocked=adjusting && kind!=="settings";
    return <button type="button" data-testid={"star-"+kind} aria-label={kind}
      title={kind==="all"?(all?"restore pages":"open all pages"):kind==="settings"?(adjusting?"close settings":"settings"):"fold"}
      aria-pressed={kind==="all"?all:undefined} aria-expanded={kind==="settings"?adjusting:undefined}
      disabled={blocked}
      onPointerDown={e=>{
        if (!e.isPrimary || e.button!==0) return;
        start.current={x:e.clientX,y:e.clientY,id:e.pointerId};
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={e=>{
        const a=start.current;
        if(!a || a.id!==e.pointerId)return;
        const d=kind==="all"?(a.x-e.clientX)*(all?-1:1):(e.clientY-a.y)*dy;
        setPull({kind,amount:Math.max(0,Math.min(1,d/46))});
      }}
      onPointerUp={e=>{
        const a=start.current;
        if(!a || a.id!==e.pointerId)return;
        start.current=null;
        setPull(undefined);
        const x=e.clientX-a.x,y=e.clientY-a.y;
        if(Math.hypot(x,y)<9 || (kind==="all"?-x*(all?-1:1):y*dy)>28)action();
      }}
      onLostPointerCapture={e=>{if(start.current?.id===e.pointerId){start.current=null;setPull(undefined)}}}
      onClick={e=>{if(e.detail===0)action()}}
      style={{left:side===-1?-122:side===1?22:-22,width:side?100:44,
        transition:pull?"none":undefined,transform:distance?
          kind==="all"?"scaleX("+(1+(all?-.22:.22)*distance)+")":
          "translateY("+distance*dy*18+"px) rotate("+(kind==="fold"?distance*135:0)+"deg)":undefined,
        transformOrigin:kind==="all"?"right center":"center"}}>
        {child}
    </button>
  };
  return <div className="clasp" style={{position:"absolute",left:box.x+box.w/2,top:box.y+box.h/2,opacity,transform:pull?.kind==="fold"?"scaleX("+(1-pull.amount*.24)+")":undefined}}>
    {!narrow && button("all",toggle,<Sails spread={pull?.kind==="all" && pull.amount>.3 ? !all : all}/>)}
    {narrow && <svg style={{position:"absolute",left:-122,top:-23,transform:"scaleX(-1)",pointerEvents:"none"}} width="100" height="46">
      <path fill="#687698" d="M0 26 93 6 62 36Z"/><path fill="#394562" d="M0 26 93 6 41 24 62 36Z"/>
      <path fill="#c3cde5" d="M0 26 93 6 53 19Z"/></svg>}
    {button("fold",fold,<img draggable={false} alt="" width={38} height={38} src={mark}/>)}
    {settings && button("settings",settings,<><Pin open={adjusting} narrow={narrow}/><span style={{position:"absolute",left:18,top:adjusting?(narrow?9:16):12}}><Glyph kind="settings" color="#f2eaff" size={22}/></span></>)}
  </div>;
}
