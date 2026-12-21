import React, { createElement } from "react";
import { Platform, Text } from "react-native";
import { Icon as HostIcon } from "@getpaseo/plugin/client/ui";

const settings =
  "M12.00 1.68 12.69 3.84 11.49 3.29ZM11.36 3.69 12.86 4.37 13.42 6.12 10.95 4.99ZM10.82 5.39 13.59 6.66 14.27 8.79 10.31 6.98ZM10.18 7.38 14.44 9.33 15.29 11.99 9.55 9.37ZM9.42 9.77 15.46 12.53 15.66 13.13 16.13 13.13 16.13 15.50 7.87 15.50 7.87 13.13 8.34 13.13 8.69 12.05 13.21 14.12 13.21 13.66 8.82 11.65ZM8.31 15.50 10.87 15.50 10.87 15.92 10.91 16.27 11.10 16.65 11.41 16.90 12.04 17.03 12.67 16.90 12.96 16.65 13.17 16.27 13.22 15.89 15.69 15.89 15.69 18.09 15.41 18.49 14.97 18.95 14.37 19.41 13.49 19.87 12.54 20.10 12.34 20.13 12.34 21.28 11.29 21.28 10.51 21.01 9.70 20.56 9.19 20.10 8.82 19.64 8.56 19.18 8.40 18.72 8.31 18.09Z";

const undo = "M11.3 4 2 12l9.3 8Zm10.3 0-9.3 8 9.3 8Z";
const saved = "M1 12 4.2 8.8 9.3 14 21 3 23 5 9.3 20.5Z";
const changes = "M12 1.8 22.6 20H1.4ZM12 7.6 6.65 17H17.35Z";
const paths = { settings, undo, saved, changes };

export function Glyph({ kind, color, size = 18 }: { kind: keyof typeof paths; color: string; size?: number }) {
  const path = paths[kind];
  if (Platform.OS !== "web") {
    return HostIcon ? <HostIcon icon={{ svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="${path}"/></svg>` }} size={size} color={color} /> : kind === "settings" ? <Text style={{ color, fontSize: 14 }}>settings</Text> : null;
  }
  const e = createElement as (tag: string, props: object, ...children: unknown[]) => React.ReactElement;
  return e("svg", { "data-glyph":kind==="saved"?"apply":kind, width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": true, style: { display: "block" } },
    e("path", { d: path, fill: color, fillRule: "evenodd" }));
}

export function Help({open,color}:{open:boolean;color:string}) {
  return <svg width="23" height="23" viewBox="0 0 25 25" aria-hidden data-glyph="help">
    <path fill={color} d="M4 5L21 20H4Z" style={{transformOrigin:"center",transform:open?"rotate(90deg)":"rotate(0deg)"}}/>
  </svg>;
}

// Each square owns one third of the check. Interpolate its four corners in
// reading order, retaining the same nodes and never swapping in a final icon.
const check = [
  [[4.2,8.8],[9.3,14],[9.3,20.5],[1,12]],
  [[9.3,14],[15.15,8.5],[16.15,12.75],[9.3,20.5]],
  [[15.15,8.5],[21,3],[23,5],[16.15,12.75]],
];
const clip = (points: number[][]) => "polygon("+points.map(([x,y]) => x/24*100+"% "+y/24*100+"%").join(",")+")";

export function SaveState({color,done=false,label="not saved"}:{color:string;done?:boolean;label?:string}) {
  if (Platform.OS !== "web") return done ? <Glyph kind="saved" color={color}/> : <Text accessibilityLabel={label} style={{color}}>▪ ▪ ▪</Text>;
  return <span className="wayfinder-save" data-glyph={done?"saved":"pending"} role="img" aria-label={done?"saved":label} style={{color}}>
    {check.map((part,i)=>{
      const x=1+i*8;
      return <span key={i} style={{"--i":i,"--from":clip([[x,9],[x+6,9],[x+6,15],[x,15]]),"--to":clip(part)} as React.CSSProperties}/>;
    })}
  </span>;
}

export const SavedGlyph = ({color}:{color:string}) => <SaveState color={color} done/>;
