import React, {useState} from "react";
import {Platform,View} from "react-native";
import {TextInput} from "@getpaseo/plugin/client/ui";
import {ink} from "./ink";
import {Verb} from "./kit";

// A local filter focuses the input. A remote search keeps its explicit submit.
// Measure in the input's face, stopping at the visible edge of a long query.
export function QueryField({value,change,label,placeholder,run,busy,style,maxLength}:{
  value:string;change:(v:string)=>void;label:string;placeholder:string;run?:()=>void;
  busy?:boolean;style:object;maxLength?:number
}) {
  const [focus,setFocus]=useState(false);
  const field=<TextInput accessibilityLabel={label} value={value} onChangeText={change}
    onFocus={()=>setFocus(true)} onBlur={()=>setFocus(false)}
    placeholder={placeholder} placeholderTextColor={ink.leaf.quiet} maxLength={maxLength}
    onSubmitEditing={busy?undefined:run} style={{...style,width:"100%"}}/>;
  if(Platform.OS!=="web")return <View>{field}{run && <Verb label="search" disabled={busy} onPress={run}/>}</View>;
  const live=focus && !!value;
  return <div className="query-light" data-writing={live}>
    <button type="button" aria-label="search" disabled={busy} tabIndex={run?0:-1}
      onMouseDown={e=>e.preventDefault()}
      onClick={e=>run?run():e.currentTarget.parentElement?.querySelector("input")?.focus()}>
      <svg width="26" height="26" viewBox="-12 -12 36 36" fill="currentColor" aria-hidden>
        <path d="M-11.24 -11.24 3.16 -7.16 -7.16 3.16Z"/>
        <path d="M0 0 17 8H8V17Z"/>
        <rect x="11" y="11" width="6" height="6"/>
      </svg>
    </button>
    <div style={{flex:1,minWidth:0,marginRight:36,position:"relative"}}>
      {field}
      <span aria-hidden style={{position:"absolute",left:0,top:"50%",width:"max-content",maxWidth:"100%",pointerEvents:"none"}}>
        <span style={{...style,visibility:"hidden",display:"block",whiteSpace:"pre",overflow:"hidden"}}>{value}</span>
        <span className="query-beam" style={{top:0,width:"calc(100% + 12px)"}}><i/><i/><i/></span>
      </span>
    </div>
  </div>;
}
