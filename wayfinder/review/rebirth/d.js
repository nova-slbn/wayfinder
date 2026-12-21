// Direction D — "star": the wayfinder symbol is the whole interface and unfolds into every view.
(function(){
const W=window.W,g=W.g;
const SL=['#8fa6c8','#627fa7','#46608a','#33486b'],CO=['#d98a76','#bd6957','#9a4f44','#7c3f38'],LF=['#2b3550','#222a3c','#1b2233','#161c2a'];
const FLOOR='#e4e8f2',INK='#e9edff';
const ORDER=['sketches','workshop','library','journal','maps'];
const FACT={sketches:'last note · now',workshop:'1 trial ready',library:'4 saved',journal:'draft pinned',maps:'3 maps'};
const SHORT={sketches:'now',workshop:'1 ready',library:'4 saved',journal:'draft',maps:'3 maps'};
let seed=11;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
const P=p=>p.map(q=>q[0].toFixed(1)+','+q[1].toFixed(1)).join(' ');
const lerp=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
// one hand-retraced outline: every edge drawn twice, overshooting its corners a little
function trace(p,ink,op){let s='';for(let k=0;k<2;k++)for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length],dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy)||1,ux=dx/l,uy=dy/l,e=1.5+rnd()*3.5,j=()=>(rnd()-.5)*(k?2.2:1);
  s+=`<line x1="${(a[0]-ux*e+j()).toFixed(1)}" y1="${(a[1]-uy*e+j()).toFixed(1)}" x2="${(b[0]+ux*e+j()).toFixed(1)}" y2="${(b[1]+uy*e+j()).toFixed(1)}" stroke="${ink}" stroke-opacity="${k?op*.6:op}" stroke-width=".9" stroke-linecap="round"/>`;}return s;}
const paper=(p,fill,o={})=>`<polygon points="${P(p)}" fill="${fill}"/>`+(o.line===false?'':trace(p,o.ink||INK,o.op||.2));
// light from above, a little to the left: a facet is toned by which way it leans off its ridge
function tone(f,ra,rb){const cx=f.reduce((s,q)=>s+q[0],0)/f.length,cy=f.reduce((s,q)=>s+q[1],0)/f.length,dx=rb[0]-ra[0],dy=rb[1]-ra[1],l=Math.hypot(dx,dy)||1;
  let nx=-dy/l,ny=dx/l;if((cx-ra[0])*nx+(cy-ra[1])*ny<0){nx=-nx;ny=-ny}const d=nx*-.35+ny*-.94;return d>.5?0:d>0?1:d>-.5?2:3;}
// a star point lying on an edge a→b, away from centre c: two facets about its ridge
function point(a,b,c,t,d,pal){const m=lerp(a,b,t),dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy);let nx=-dy/l,ny=dx/l;if((m[0]-c[0])*nx+(m[1]-c[1])*ny<0){nx=-nx;ny=-ny}
  const tip=[m[0]+nx*d,m[1]+ny*d],f1=[a,tip,m],f2=[tip,b,m];return{tip,svg:paper(f1,pal[tone(f1,m,tip)])+paper(f2,pal[tone(f2,m,tip)])};}
function tagW(name,fact,one,fs=10){return one?30+name.length*7.4+(fact?fact.length*fs*.62+8:0):30+Math.max(name.length*7.7,fact.length*fs*.62);}
// sheared ribbon with upright type
function tag(S,x,y,w,h,name,fact,o={}){const d=o.d??(h>36?8:h/(2*Math.sqrt(3)));
  S.s.push(paper([[x+d,y],[x+w+d,y],[x+w-d,y+h],[x-d,y+h]],o.fill||(o.lit?'#323d5c':LF[0]),{op:.26}));
  S.h.push(`<div class="tg ${o.one?'one':''} ${o.lit?'lit':''}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;${o.one?`line-height:${h}px`:''}"><span class="n" style="${o.ns?`font-size:${o.ns}px`:''}">${name}</span>${fact?`<span class="f" style="${o.fs?`font-size:${o.fs}px`:''}">${fact}</span>`:''}</div>`);}
// stock behind: a short strap from a tip to the nearest side of its tag
function strap(S,tip,x,y,w,h){const sides=[[[x+w*.3,y],[x+w*.7,y]],[[x+w*.3,y+h],[x+w*.7,y+h]],[[x,y+h*.2],[x,y+h*.8]],[[x+w,y+h*.2],[x+w,y+h*.8]]];
  let best=sides[0],bd=1e9;for(const s of sides){const mx=(s[0][0]+s[1][0])/2,my=(s[0][1]+s[1][1])/2,dd=Math.hypot(mx-tip[0],my-tip[1]);if(dd<bd){bd=dd;best=s}}
  S.s.push(paper([tip,best[0],best[1]],LF[3],{op:.16}));}
const mk=()=>({s:[],h:[],s2:[],h2:[]});
const out=(S,w,h)=>`<svg class="pp" viewBox="0 0 ${w} ${h}">${S.s.join('')}</svg>${S.h.join('')}${S.s2.length?`<svg class="pp" viewBox="0 0 ${w} ${h}">${S.s2.join('')}</svg>`:''}${S.h2.join('')}`;
const needle=(x,y,len,deg)=>{const k=len/24;return `<g transform="translate(${x} ${y}) rotate(${deg}) scale(${k})" fill-rule="evenodd"><path fill="#627fa7" d="M0 -24 L8.2 0 L0 24 L-8.2 0 Z M0 -4 A4 4 0 1 0 0 4 A4 4 0 1 0 0 -4Z"/><path fill="#d47b68" d="M-8.2 0 L-4 0 A4 4 0 0 0 4 0 L8.2 0 L0 24 Z"/></g>`;};
const acts=(l,c='s')=>l.map(a=>`<span class="${c}">${a}</span>`).join('');
const sq=`<span class="sq">${g.unsaved}</span>`;
const nav=(S,cx,y,words,lit)=>{const w=150;tag(S,cx-w/2,y,w,30,'','',{});S.h.push(`<div class="nv" style="left:${cx-w/2}px;top:${y}px;width:${w}px;line-height:30px">${words.map(x=>`<span class="${x===lit?'a':''}">${x}</span>`).join('')}</div>`);};
const setTag=(S,x,y,lit)=>{tag(S,x,y,40,30,'','',{lit});S.h.push(`<div class="st ${lit?'lit':''}" style="left:${x}px;top:${y}px;width:40px;line-height:30px">${g.settings}</div>`);};

// ---------- the closed star ----------
function star(S,cx,cy,R,o={}){const ang=k=>(-90+k*36)*Math.PI/180,at=(r,k)=>[cx+r*Math.cos(ang(k)),cy+r*Math.sin(ang(k))];
  const ri=R*.47,rc=R*.37,tips=[];
  for(let k=0;k<5;k++){const a=at(ri,2*k-1),b=at(ri,2*k+1),tip=at(R,2*k),m=lerp(a,b,.5),f1=[a,tip,m],f2=[tip,b,m];tips.push(tip);
    S.s.push(paper(f1,SL[tone(f1,m,tip)],{op:.3})+paper(f2,SL[tone(f2,m,tip)],{op:.3}));}
  for(let k=0;k<5;k++){const a=at(ri,2*k+1),b=at(ri,2*k+3),c=at(rc,2*k+3),d=at(rc,2*k+1),q=[a,b,c,d],t=tone(q,d,c);S.s.push(paper(q,['#33486b','#2c3f5f','#263755','#20304b'][t],{op:.22}));}
  S.s.push(paper([1,3,5,7,9].map(k=>at(rc,k)),FLOOR,{ink:'#1a2130',op:.3}));S.s.push(needle(cx,cy+R*.015,R*.27,37));return tips;}
function closed({narrow}){seed=11;const S=mk();
  if(narrow){const cx=192,cy=420,tips=star(S,cx,cy,108);
    const T=[[112,246,160,44],[252,304,118,44],[232,516,136,44],[16,516,136,44],[14,304,118,44]];
    ORDER.forEach((n,i)=>{const [x,y,w,h]=T[i];strap(S,tips[i],x,y,w,h);tag(S,x,y,w,h,n,FACT[n])});
    tag(S,52,62,280,34,'<span class="f" style="font-size:11px;color:#e9edff">sleight · last note · round 2</span>','',{one:true});nav(S,170,102,['open','all']);setTag(S,262,102);
    return out(S,384,832);}
  const cx=640,cy=478,tips=star(S,cx,cy,172);
  const T=[[tips[0][0]-85,tips[0][1]-70,170,46],[tips[1][0]+22,tips[1][1]-34,160,46],[tips[2][0]+16,tips[2][1]+2,150,46],[tips[3][0]-166,tips[3][1]+2,150,46],[tips[4][0]-182,tips[4][1]-34,160,46]];
  ORDER.forEach((n,i)=>{const [x,y,w,h]=T[i];strap(S,tips[i],x,y,w,h);tag(S,x,y,w,h,n,FACT[n])});
  tag(S,480,112,320,36,'<span class="f" style="font-size:12px;color:#e9edff">sleight · last note · round 2</span>','',{one:true});nav(S,622,154,['open','all']);setTag(S,716,154);
  return out(S,1280,850);}

// ---------- leaf contents ----------
const T=W.trial;
const trialLeaf=(narrow)=>`<div class="row tabs">${W.tabs.map((t,i)=>`<span class="${i?'q':'on'}">${t}</span>`).join('')}</div>
 <div class="gap"><span class="name t1">${T.title}</span> <span class="f w">${T.status}</span> <span class="f q">${T.world} · ${T.when}</span></div>
 <p class="q">${T.summary}</p>
 <div class="h">your feedback · round ${T.before.round} · ${T.before.when}</div><p>${T.before.said} <span class="f o">${T.before.verdict}</span></p>
 <div class="h">try this</div><p>${T.items[0].ask}</p>
 <div class="gap"><span class="name t1 acc">${T.items[0].name}</span> <span class="f q">round ${T.round} · 1 of 3</span></div>
 <div class="row vd"><span class="w">works</span><span class="o on">still open</span></div>
 <div class="q sm" style="margin-top:6px">${T.noteAsk}</div><p class="name t2">${T.items[0].note.draft}<i class="caret"></i></p>
 <div class="f q" style="margin-top:3px">${sq} unsaved · private note</div>
 <div class="gap">${T.items.slice(1).map(i=>`<div><span class="name t2">${i.name}</span> <span class="f ${i.verdict==='works'?'w':'o'}">${i.verdict}</span></div>`).join('')}</div>
 <div class="${narrow?'gap':'foot'}"><div class="row">${acts(T.foot)}</div><div class="row sm q">${acts(T.intents,'')}</div><div class="a" style="margin-top:6px">${T.commit}</div></div>`;
const R=W.sketches;
const roomLeaf=()=>`<p class="q sm">${R.from}</p>
 <div class="h">recent sketches</div>
 ${R.sketches.map(s=>`<div class="it"><span class="name t2 ${s.sel?'acc':''}">${s.name}</span> <span class="f q">${s.kind} · ${s.when}</span><div class="q sm">${s.detail}</div></div>`).join('')}
 <div class="h">versions</div><div class="row"><span>${R.compare.a}</span><span class="a">${R.compare.b}</span></div><div class="f q">${sq} ${R.compare.draft}</div>
 <div class="h">this sketch is on trial</div>
 <div><span class="name t2">${R.trialCard.title}</span> <span class="f w">ready</span></div><p class="f q">sleight · 4c89f0305 · round 2</p>
 <p class="q sm">${R.trialCard.build} · ${R.trialCard.checks}</p>
 <div class="row" style="margin-top:4px"><span class="a">${R.trialCard.go}</span>${acts(R.trialCard.more)}</div>
 <div class="foot"><div class="row">${acts(R.links)}</div></div>`;
const Lb=W.library;
const libLeaf=()=>`<div class="row tabs"><span class="on">collection</span><span class="q">lessons</span></div>
 ${Lb.items.map(i=>`<div class="it"><span class="name t2 ${i.sel?'acc':''}">${i.name}</span><div class="f q">${i.kind} · ${i.rev} · ${i.from} · ${i.saved}</div>${i.sel?`<p class="sm" style="margin-top:3px">${i.note}</p><div class="row" style="margin-top:3px"><span class="a">${Lb.open[0]}</span>${acts(Lb.open.slice(1))}</div>`:''}</div>`).join('')}
 <div class="h">lessons</div>${Lb.lessons.map(l=>`<div class="sm">${l[0]} <span class="f q">${l[1]} · ${l[2]}</span></div>`).join('')}
 <div class="foot"><div class="row">${acts([Lb.action])}</div></div>`;
const J=W.journal;
const journalLeaf=(about)=>`<div class="row"><span class="a">${J.actions[0]}</span>${acts([J.actions[1]])}<span class="f q">${J.counts.join(' · ')}</span></div>
 ${about?`<div class="h">pinned draft · about ${about}</div><p class="name t2">${J.draft.text}<i class="caret"></i></p><div class="f q">${sq} unsaved · stays pinned while you move around</div><div class="row" style="margin-top:5px"><span class="a">${J.draftActions[0]}</span>${acts(J.draftActions.slice(1))}</div>`:''}
 <div class="h">entries</div>
 ${J.entries.slice(0,about?2:4).map(e=>`<div class="it"><div class="f q">${e.when} · ${e.tag}</div><p>${e.text}</p><div class="q sm">${e.about}</div>${e.follow?`<div class="row sm"><span class="q">${J.spread.ask}</span><span class="a">change</span><span class="a">retest</span><span class="s">continue</span></div>`:''}</div>`).join('')}`;
const M=W.maps,MO=M.open,ST=MO.stations;
const mapsLeaf=()=>`<div class="row">${acts(['all maps','refresh maps'])}</div>
 <div class="gap name t2">${MO.title}</div><div class="f q">${MO.rev} · <span class="w">${MO.fresh}</span> · 3 stations</div>
 <div class="it"><span class="name t2">${ST[0].label}</span> <span class="f q">${ST[0].role}</span></div>
 <div class="it"><p class="q sm">${ST[1].q}</p><span class="name t1 acc">${ST[1].label}</span> <span class="f q">${ST[1].role}</span><p class="sm" style="margin-top:3px">${ST[1].method}</p>
  <div class="h" style="margin-top:6px;color:#f0c27a">not established</div><p class="sm">${ST[1].gap}</p>
  <p class="f q" style="margin-top:4px">${g.folder} ${ST[1].src[0]} · ${ST[1].src[1]} · ${ST[1].src[2]}</p>
  <div class="row" style="margin-top:4px"><span class="a">${MO.actions[0]}</span>${acts(MO.actions.slice(1))}</div></div>
 <div class="it"><span class="name t2">${ST[2].label}</span> <span class="f q">${ST[2].role}</span></div>
 <div class="h">other maps</div>${M.list.slice(1).map(m=>`<div><span class="name">${m[0]}</span> <span class="f q">${m[2]} stations</span></div>`).join('')}`;
const SG=W.settings;
const settingsLeaf=()=>SG.groups.map(G=>`<div class="h">${G.name}</div>${G.rows.map(r=>{const dirty=r[0]===SG.dirty[0];return `<div class="kv"><span class="${dirty?'':'q'}">${r[0]}</span><span class="f">${dirty?`<span class="q">${SG.dirty[1]} →</span> <span class="acc">${SG.dirty[2]}</span>`:r[1]}</span></div>${dirty?`<div class="row sm" style="justify-content:flex-end">${sq}<span class="q">unsaved</span><span class="a">${SG.save}</span></div>`:''}`}).join('')}${G.apply?`<div class="s sm" style="margin-top:3px">${G.apply}</div>`:''}`).join('');
const MK=W.marks;
const markSlip=()=>`<div class="row"><span class="a">${MK.recipients[0]}</span>${acts([MK.recipients[1]],'q')}</div>
 <div class="row sm">${MK.intents.map((x,i)=>`<span class="${i?'q':'on'}">${x}</span>`).join('')}</div>
 <div class="h">${MK.ask}</div><p class="name t2">${MK.text}<i class="caret"></i></p>
 <div class="row sm" style="margin-top:5px">${acts(MK.capture)}<span class="q">ink</span><span style="color:#f0a184">coral</span><span style="color:#9fd0b4">mint</span></div>
 <div class="row" style="margin-top:7px"><span class="a">${MK.step[0]}</span>${acts([MK.step[1]])}<span class="q sm">${MK.review.detail}</span></div>
 <div class="h">then, three separate outcomes</div>
 <div class="kv"><span class="s">${MK.review.actions[1]}</span><span class="q sm">stays private</span></div>
 <div class="kv"><span class="s">${MK.saved[1]}</span><span class="q sm">you send it later</span></div>
 <div class="kv"><span class="s">${MK.review.actions[2]}</span><span class="q sm">delivers to sleight now</span></div>`;

// ---------- floors ----------
const proofs={
 trial:w=>({cap:T.title,facts:`${T.world} · round ${T.round} · ${T.rev} · answered by ${T.agent}`,body:window.proofTiming({ms:-10,hint:false}),acts:[...T.proofActions,'mark'],below:['shown in',...T.open]}),
 sketches:w=>({cap:'last note',facts:'conversation · app · B · +10 ms',body:window.proofTiming({ms:10,hint:false}),acts:R.actions,below:['mark','draw']}),
 library:w=>({cap:'sleeve movement',facts:'app · c173776 · vinylseek · saved 12 Dec',body:window.proofMovement({}),acts:['expand','source','copy'],below:['mark','draw']}),
 maps:w=>({cap:MO.title,facts:`${MO.rev} · ${MO.fresh} · Look for players`,body:window.proofMap({}),acts:['trace paths','back to map','mark','draw'],below:['routes',MO.routes[0][2],MO.routes[1][2]]}),
 journal:(w,n)=>({cap:'new entry',facts:'journal · trials · friction · pinned · private until you send it',acts:['speak','record screen','draw'],below:[],
  body:`<div class="page" style="aspect-ratio:16/8.2"><div class="h">${J.fields[0]}</div><p class="name" style="font-size:${n?15.5:25}px;line-height:1.3">${J.draft.text}<i class="caret"></i></p>
   <div class="h" style="margin-top:${n?4:16}px">${J.fields[1]}</div><p class="${n?'sm':''}">sleight · last note · round 2 · <span class="f">4c89f0305d1a</span></p>
   <div class="row sm" style="margin-top:${n?6:14}px">${J.tags.map(t=>`<span class="${t===J.draft.tag?'a':'q'}">${t}</span>`).join('')}</div><div class="row sm">${J.kinds.map(t=>`<span class="${t==='friction'?'a':'q'}">${t}</span>`).join('')}</div>
   <div class="row" style="margin-top:${n?6:14}px"><span class="f q">${sq} unsaved</span><span class="a">${J.draftActions[0]}</span>${acts(J.draftActions.slice(1))}</div></div>`})};
const LEAF={trial:trialLeaf,workshop:trialLeaf,sketches:roomLeaf,library:libLeaf,journal:()=>journalLeaf(),maps:mapsLeaf,settings:settingsLeaf};

// floor geometry: flat top (sketches), upper right (workshop), lower right (library), lower left (journal), upper left (maps)
const EDGE=F=>({sketches:[F.TL,F.TR],workshop:[F.TR,F.R],library:[F.R,F.B],journal:[F.B,F.L],maps:[F.L,F.TL]});
function drawFloor(S,F,c,open,fl,o={}){const poly=[F.TL,F.TR,F.R,F.B,F.L];
  const E=EDGE(F),tips={};
  for(const n of ORDER){if(open.includes(n))continue;const [a,b]=E[n];const t=n==='sketches'?.5:(n==='workshop'?.45:n==='maps'?.55:.5);const p=point(a,b,c,t,o.rim||30,SL);tips[n]=p.tip;S.s.push(p.svg)}
  S.s.push(paper(poly,o.hush?'#8b94aa':FLOOR,{ink:'#1a2130',op:.34}));
  return tips;}
function floorHTML(S,x,y,w,fl,o={}){const h=w*8.2/16;
  S.h.push(`<div class="fl ${o.hush?'hush':''}" style="left:${x}px;top:${y-(o.capH||50)}px;width:${w}px"><div class="cap" style="height:${o.capH||50}px"><div class="name" style="font-size:${o.ts||22}px;line-height:1.15">${fl.cap}</div><div class="f q" style="font-size:${o.fs||10.5}px">${fl.facts}</div></div>${fl.body}
   ${o.noacts?'':`<div class="ar"><div class="row">${acts(fl.acts)}</div><span class="cv">canvas <span class="stw">${W.star}</span></span></div>`}
   ${o.noacts||!fl.below.length?'':`<div class="row sm bl"><span class="q">${fl.below[0]}</span>${fl.below.slice(1).map((b,i)=>`<span class="${i||fl.below[0]!=='shown in'?'s':'a'}">${b}</span>`).join('')}</div>`}</div>`);}

// ---------- wide: one point open ----------
function openW(view,{narrow,slip}={}){seed=23;const S=mk();const open=view==='trial'?'workshop':view;const left=open==='journal'||open==='maps';const set=open==='settings';
  const dx=left?300:0,F={TL:[174+dx,150],TR:[794+dx,150],R:[850+dx,520],B:[484+dx,650],L:[118+dx,520]},c=[484+dx,400];
  const lf=left?[24,84,308,796]:[972,set?128:84,1256,796],x0=left?lf[2]:lf[0],y0=lf[1],y1=lf[3];
  // gussets: the opened point, in coral, behind everything
  const G=(p,t)=>S.s.push(paper(p,CO[t],{op:.26}));
  if(open==='workshop'){G([F.TR,[x0,y0],[x0,y0+230]],0);G([F.TR,[x0,y0+230],[x0,560],F.R],1);G([F.R,[x0,560],[x0,y1]],2)}
  if(open==='sketches'){G([F.TL,F.TR,[x0,y0]],0);G([F.TR,[x0,y0],[x0,y0+170]],1)}
  if(open==='library'){G([F.R,[x0,430],[x0,y1]],1);G([F.R,F.B,[x0,y1]],3)}
  if(open==='maps'){G([F.TL,[x0,y0],[x0,y0+230]],0);G([F.TL,[x0,y0+230],[x0,560],F.L],1);G([F.L,[x0,560],[x0,y1]],2)}
  if(open==='journal'){G([F.L,[x0,430],[x0,y1]],1);G([F.L,F.B,[x0,y1]],3)}
  if(set)S.s.push(paper([F.TR,[x0,y0],[x0,y0+110]],LF[2],{op:.2}));
  S.s.push(paper([[lf[0],y0],[lf[2],y0+(left?0:6)],[lf[2],y1-(left?8:0)],[lf[0],y1-(left?0:8)]],LF[1],{op:.24}));
  const tips=drawFloor(S,F,c,set?[]:[open],null,{hush:set});
  // rim tags: same name, same side as on the closed star
  const TP={sketches:()=>{const w=tagW('sketches',FACT.sketches,true);return[c[0]-w/2,82,w,32,true]},
   workshop:()=>[F.R[0]+12,300,110,44,false],maps:()=>[F.L[0]-110,300,100,44,false],
   library:()=>{const w=tagW('library',FACT.library,true);return[tips.library[0]+14,tips.library[1]-2,w,32,true]},
   journal:()=>{const w=tagW('journal',FACT.journal,true);return[tips.journal[0]-14-w,tips.journal[1]-2,w,32,true]}};
  for(const n of ORDER){if(!tips[n])continue;const [x,y,w,h,one]=TP[n]();strap(S,tips[n],x,y,w,h);tag(S,x,y,w,h,n,FACT[n],{one,fs:n==='workshop'?9.6:10})}
  // the open tag stays on the leaf's corner as the way back
  if(set){setTag(S,x0,y0-30,true);S.h.push(`<div class="tgl" style="left:${x0+48}px;top:${y0-26}px">settings</div>`)}
  else{const w=tagW(open,FACT[open],true)+6;tag(S,left?x0-w:x0,y0-34,w,34,open,FACT[open],{one:true,lit:true})}
  nav(S,c[0]-20,14,['fold','all']);if(!set)setTag(S,c[0]+68,14);
  const fl=proofs[set?'trial':view]();floorHTML(S,194+dx,205,580,fl,{hush:set});
  const ang=open==='workshop'?90:open==='sketches'?55:open==='library'?118:open==='maps'?-90:open==='journal'?-118:70;
  S.s.push(`<g opacity="${set?.4:1}">${needle(c[0],610,27,ang+180)}</g>`);
  S.h.push(`<div class="lf" style="left:${lf[0]+18}px;top:${y0+16}px;width:${lf[2]-lf[0]-36}px;height:${y1-y0-34}px">${LEAF[view]()}</div>`);
  if(slip){const sx=F.B[0]-190,sy=570,sw=380,sh=274;S.s2.push(paper([[sx+124,540],[sx+160,sy],[sx+92,sy]],CO[1],{op:.26})+paper([[sx,sy],[sx+sw,sy+5],[sx+sw-6,sy+sh],[sx+6,sy+sh-6]],LF[0],{op:.3}));
    S.h2.push(`<div class="lf" style="left:${sx+20}px;top:${sy+12}px;width:${sw-40}px"><div class="row"><span class="name t2 acc">mark</span><span class="f q">on ${MK.on}</span></div>${markSlip()}</div>`);
    S.s2.push(`<path d="M${590+dx} 330 q22 -34 48 -8 t40 -6" fill="none" stroke="#f0a184" stroke-width="4" stroke-linecap="round"/>`);}
  return out(S,1280,850);}

// ---------- narrow: floor on top, the leaf unfolding beneath ----------
const NF={TL:[10,104],TR:[374,104],R:[380,336],B:[192,390],L:[4,336]};
function narrowTop(S,open,fl,o={}){const F=NF;const rest=ORDER.filter(n=>!open.includes(n)),n=rest.length,gw=364/n;
  rest.forEach((nm,i)=>{const a=[10+gw*i+4,104],b=[10+gw*(i+1)-4,104],p=point(a,b,[192,240],.5,9,SL);S.s.push(p.svg);tag(S,a[0]+3,52,gw-14,40,nm,SHORT[nm],{d:5,ns:n>4?11.5:14,fs:n>4?8:9})});
  S.s.push(paper([F.TL,F.TR,F.R,F.B,F.L],o.hush?'#8b94aa':FLOOR,{ink:'#1a2130',op:.34}));
  nav(S,172,10,['fold','all'],o.all?'all':'');if(!o.set)setTag(S,262,10);
  S.h.push(`<div class="fl nr ${o.hush?'hush':''}" style="left:16px;top:108px;width:352px"><div class="cap" style="height:40px"><div class="name" style="font-size:17px;line-height:1.2">${fl.cap}</div><div class="f q" style="font-size:9px;white-space:nowrap;overflow:hidden">${fl.facts}</div></div>${fl.body}
   <div class="ar" style="justify-content:center;gap:10px;padding:0 44px"><div class="row" style="gap:0 10px;flex-wrap:nowrap">${acts(fl.acts.slice(0,4))}</div><span class="cv"><span class="stw">${W.star}</span></span></div></div>`);}
function openN(view,{slip}={}){seed=31;const S=mk();const open=view==='trial'?'workshop':view,left=open==='journal'||open==='maps',set=open==='settings',F=NF;
  const y0=418,tw=set?0:tagW(open,FACT[open],true,9.5);
  if(!set){if(left){S.s.push(paper([F.L,F.B,[8+tw+10,y0]],CO[1],{op:.26})+paper([F.B,[8+tw+10,y0],[250,y0]],CO[2],{op:.26})+paper([F.L,[8,y0],[8+tw+10,y0]],CO[0],{op:.26}))}
   else{S.s.push(paper([F.R,F.B,[376-tw-10,y0]],CO[1],{op:.26})+paper([F.B,[376-tw-10,y0],[134,y0]],CO[2],{op:.26})+paper([F.R,[376,y0],[376-tw-10,y0]],CO[0],{op:.26}))}}
  else S.s.push(paper([F.R,[376,y0],[300,y0]],LF[2],{op:.2}));
  S.s.push(paper([[8,y0],[376,y0+3],[376,840],[8,840]],LF[1],{op:.24}));
  narrowTop(S,set?[]:[open],proofs[set?'trial':view](352,true),{hush:set,set});
  if(set){setTag(S,326,y0-30,true);S.h.push(`<div class="tgl" style="left:260px;top:${y0-26}px">settings</div>`)}
  else tag(S,left?14:370-tw,y0-32,tw,32,open,FACT[open],{one:true,lit:true,fs:9.5});
  S.h.push(`<div class="lf nr" style="left:24px;top:${y0+12}px;width:336px;height:${832-y0-12}px">${view==='trial'?trialLeaf(true):LEAF[view]()}</div>`);
  if(slip){S.s2.push(paper([[232,362],[262,392],[196,392]],CO[1],{op:.26})+paper([[14,392],[370,396],[366,726],[18,722]],LF[0],{op:.3}));
    S.h2.push(`<div class="lf nr" style="left:30px;top:402px;width:324px"><div class="row"><span class="name t2 acc">mark</span><span class="f q">on ${MK.on}</span></div>${markSlip()}</div>`);
    S.s2.push(`<path d="M250 228 q14 -22 30 -5 t26 -4" fill="none" stroke="#f0a184" stroke-width="3" stroke-linecap="round"/>`);}
  return out(S,384,832);}

// ---------- two points open: write about the trial you are holding ----------
function pair({narrow}){
  if(narrow){seed=41;const S=mk(),F=NF;
    S.s.push(paper([F.L,F.B,[150,400]],CO[1],{op:.26})+paper([F.L,[8,400],[150,400]],CO[0],{op:.26})+paper([F.R,F.B,[240,484]],CO[2],{op:.26})+paper([F.R,[376,484],[240,484]],CO[1],{op:.26}));
    S.s.push(paper([[8,400],[376,403],[372,446],[8,443]],LF[0],{op:.26})+paper([[8,484],[376,487],[376,840],[8,840]],LF[1],{op:.24}));
    narrowTop(S,['workshop','journal'],proofs.trial(352,true));
    S.h.push(`<div class="lf nr" style="left:22px;top:403px;width:340px"><div class="row" style="gap:0 8px"><span class="name t2 acc">journal</span><span class="f q">${sq} draft about sleight · last note · round 2</span></div><div class="row sm"><span class="q" style="flex:1;white-space:nowrap;overflow:hidden">${J.draft.text.slice(0,30)}…</span><span class="a">save privately</span></div></div>`);
    const tw=tagW('workshop',FACT.workshop,true,9.5);tag(S,370-tw,452,tw,32,'workshop',FACT.workshop,{one:true,lit:true,fs:9.5});
    S.h.push(`<div class="lf nr" style="left:24px;top:498px;width:336px;height:334px">${trialLeaf(true)}</div>`);return out(S,384,832);}
  seed=43;const S=mk(),F={TL:[420,180],TR:[860,180],R:[900,476],B:[640,572],L:[380,476]},c=[640,360],L=[24,84,292,796],Rr=[988,84,1256,796];
  const G=(p,t)=>S.s.push(paper(p,CO[t],{op:.26}));
  G([F.TR,[Rr[0],84],[Rr[0],300]],0);G([F.TR,[Rr[0],300],[Rr[0],560],F.R],1);G([F.R,[Rr[0],560],[Rr[0],796]],2);
  G([F.L,[L[2],430],[L[2],796]],1);G([F.L,F.B,[L[2],796]],3);
  S.s.push(paper([[L[0],84],[L[2],84],[L[2],788],[L[0],796]],LF[1],{op:.24})+paper([[Rr[0],84],[Rr[2],90],[Rr[2],796],[Rr[0],788]],LF[1],{op:.24}));
  const tips=drawFloor(S,F,c,['workshop','journal'],null,{rim:26});
  let w=tagW('sketches',FACT.sketches,true);strap(S,tips.sketches,640-w/2,112,w,32);tag(S,640-w/2,112,w,32,'sketches',FACT.sketches,{one:true});
  strap(S,tips.maps,298,300,84,44);tag(S,300,300,80,44,'maps',FACT.maps,{d:5});
  w=tagW('library',FACT.library,true);strap(S,tips.library,tips.library[0]+14,tips.library[1],w,32);tag(S,tips.library[0]+14,tips.library[1],w,32,'library',FACT.library,{one:true});
  w=tagW('workshop',FACT.workshop,true)+6;tag(S,Rr[0],50,w,34,'workshop',FACT.workshop,{one:true,lit:true});
  w=tagW('journal',FACT.journal,true)+6;tag(S,L[2]-w,50,w,34,'journal',FACT.journal,{one:true,lit:true});
  nav(S,620,14,['fold','all']);setTag(S,708,14);
  const fl=proofs.trial();fl.acts=['draw','comment','expand','mark'];fl.below=[];floorHTML(S,440,236,400,fl,{capH:48,ts:20,fs:9.5});
  S.s.push(needle(640,536,17,62));
  S.h.push(`<div class="lf" style="left:${L[0]+18}px;top:100px;width:232px;height:680px">${journalLeaf('sleight · last note · round 2')}</div>`);
  S.h.push(`<div class="lf" style="left:${Rr[0]+18}px;top:100px;width:232px;height:680px">${trialLeaf()}</div>`);
  return out(S,1280,850);}

// ---------- every point open: the overview ----------
const SUM={sketches:()=>R.sketches.map(s=>`<div><span class="name ${s.sel?'acc':''}">${s.name}</span> <span class="f q">${s.kind} · ${s.when}</span></div>`).join(''),
 workshop:()=>W.trialGroups.map(G=>`<div class="h">${G[0]}</div>${G[1].map(t=>`<div><span class="name">${t[0]}</span> <span class="f q">${t[1]} · ${t[2]}</span> <span class="f ${t[3]==='ready'||t[3]==='accepted'?'w':'o'}">${t[3]}</span></div>`).join('')}`).join(''),
 library:()=>`<div class="h">collection</div>`+Lb.items.map(i=>`<div><span class="name">${i.name}</span> <span class="f q">${i.kind} · ${i.from} · ${i.saved}</span></div>`).join(''),
 journal:()=>`<div class="f q">${sq} draft pinned · ${J.counts[0]}</div>`+J.entries.slice(0,3).map(e=>`<div class="it"><div class="f q">${e.when} · ${e.tag}</div><p class="sm">${e.text}</p></div>`).join(''),
 maps:()=>M.list.map(m=>`<div class="it"><span class="name">${m[0]}</span><div class="f q">${m[1]} · ${m[2]} stations</div></div>`).join('')};
function all({narrow}){
  if(narrow){seed=51;const S=mk(),F=NF;const fl=proofs.trial(352,true);
    S.s.push(paper([F.R,F.B,[376,404],[300,404]],CO[1],{op:.26})+paper([F.L,F.B,[8,404],[90,404]],CO[2],{op:.26}));
    S.s.push(paper([F.TL,F.TR,F.R,F.B,F.L],FLOOR,{ink:'#1a2130',op:.34}));nav(S,172,10,['back','all'],'all');setTag(S,262,10);
    S.h.push(`<div class="fl nr" style="left:16px;top:108px;width:352px"><div class="cap" style="height:40px"><div class="name" style="font-size:17px;line-height:1.2">${fl.cap}</div><div class="f q" style="font-size:9px">${fl.facts}</div></div>${fl.body}</div>`);
    const one={sketches:'last note · sleeve movement · offsets table',workshop:'last note ready · output switch building',library:'sleeve movement · last note · offsets table',journal:'A stays on the beat after moving B.',maps:'sleight · changing the output · 2 more'};
    ORDER.forEach((n,i)=>{const y=404+i*86,lft=i>2;S.s.push(paper([[8,y],[376,y+2],[374,y+78],[8,y+76]],LF[1],{op:.24})+paper(lft?[[8,y],[34,y],[8,y+30]]:[[376,y+2],[350,y+2],[376,y+32]],CO[i%3],{op:.2}));
      S.h.push(`<div class="lf nr" style="left:${lft?44:24}px;top:${y+10}px;width:316px"><div class="row" style="gap:0 8px"><span class="name t2 acc">${n}</span><span class="f q">${FACT[n]}</span></div><div class="sm" style="white-space:nowrap;overflow:hidden">${one[n]}</div><div class="f q">${['recent sketches','needs attention · in progress · decided (2)','collection · lessons','entries · 4 · memories · 2','3 maps · current'][i]}</div></div>`)});
    return out(S,384,832);}
  seed=53;const S=mk(),F={TL:[476,262],TR:[804,262],R:[840,470],B:[640,556],L:[440,470]},c=[640,380];
  const B={sketches:[336,66,944,192],workshop:[980,66,1256,404],library:[980,448,1256,800],journal:[24,448,300,800],maps:[24,66,300,404]};
  const G=(p,t)=>S.s.push(paper(p,CO[t],{op:.26}));
  G([F.TL,F.TR,[944,192],[336,192]],0);G([F.TR,F.R,[980,404],[980,200]],1);G([F.R,F.B,[980,800],[980,448]],3);G([F.B,F.L,[300,448],[300,800]],3);G([F.L,F.TL,[300,200],[300,404]],2);
  for(const n of ORDER){const b=B[n];S.s.push(paper([[b[0],b[1]],[b[2],b[1]+3],[b[2],b[3]-3],[b[0],b[3]]],LF[1],{op:.24}))}
  S.s.push(paper([F.TL,F.TR,F.R,F.B,F.L],FLOOR,{ink:'#1a2130',op:.34}));
  const fl=proofs.trial();floorHTML(S,490,308,300,fl,{capH:42,ts:18,fs:8.6,noacts:true});S.s.push(needle(640,512,15,37));
  nav(S,620,14,['back','all'],'all');setTag(S,708,14);
  for(const n of ORDER){const b=B[n],w=tagW(n,FACT[n],true)+6,lft=n==='journal'||n==='maps';tag(S,n==='sketches'?b[0]:lft?b[2]-w:b[0],b[1]-(n==='sketches'?0:32)+(n==='sketches'?-32:0),w,32,n,FACT[n],{one:true,lit:true});
    S.h.push(`<div class="lf ${n==='sketches'?'cols':''}" style="left:${b[0]+18}px;top:${b[1]+14}px;width:${b[2]-b[0]-36}px;height:${b[3]-b[1]-24}px">${n==='sketches'?`<div><div class="h" style="margin-top:0">recent sketches</div>${SUM.sketches()}</div><div><div class="h" style="margin-top:0">on trial</div><div><span class="name">last note</span> <span class="f w">ready</span></div><div class="f q">sleight · round 2</div><div class="row"><span class="a">open trial</span>${acts(['browse trials','examples'])}</div></div>`:SUM[n]()}</div>`)}
  return out(S,1280,850);}

window.DIRECTION={name:'star',css:`
body{background:#10131b;color:#e9edff}
svg.pp{position:absolute;inset:0;width:100%;height:100%}
.tg{position:absolute;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.2;white-space:nowrap}
.tg.one{flex-direction:row;gap:8px;align-items:baseline}
.tg .n{font-family:andada,serif;font-size:15px;color:#e9edff}.tg.lit .n{color:#f0a184}
.tg .f{font-family:mono,monospace;font-size:10px;color:#93a0b8}
.nv{position:absolute;display:flex;justify-content:center;gap:22px;font-size:13px;color:#93a0b8}.nv .a{color:#f0a184}
.st{position:absolute;text-align:center;font-size:15px;color:#93a0b8}.st.lit{color:#f0a184}
.tgl{position:absolute;font-family:andada,serif;font-size:15px;color:#f0a184}
.lf{position:absolute;font-size:13px;line-height:1.42;color:#e9edff}
.lf p{margin:0}.lf .h{font-size:11px;font-weight:600;color:#9db7e0;margin-top:13px}
.lf .q,.tabs .q{color:#93a0b8}.lf .a{color:#f0a184;font-weight:600}.lf .s{color:#e9edff}.lf .acc{color:#f0a184}
.lf .name+.f,.lf .f+.f{margin-left:6px}
.lf .w{color:#9fd0b4}.lf .o{color:#f0c27a}.lf .on{font-weight:700}
.f{font-family:mono,monospace;font-size:10.5px}.sm{font-size:11.5px}
.t1{font-size:21px;line-height:1.2}.t2{font-size:16px;line-height:1.3}
.row{display:flex;flex-wrap:wrap;gap:1px 13px;align-items:baseline}
.gap{margin-top:13px}.it{margin-top:9px}
.vd{font-size:15px;margin-top:4px}.vd .w{font-weight:400}
.kv{display:flex;justify-content:space-between;gap:10px;align-items:baseline}
.foot{position:absolute;left:0;right:0;bottom:0}
.cols{display:flex;gap:60px}
.sq svg{width:1.3em;height:1em;vertical-align:-.15em;color:#f0a184}
.caret{display:inline-block;width:1.5px;height:1em;background:currentColor;vertical-align:-.12em;margin-left:1px}
.fl{position:absolute;color:#1a2130;font-size:13px}
.fl .cap{text-align:center;display:flex;flex-direction:column;justify-content:center}
.fl .q{color:#5a667a}.fl .a{color:#b4533e;font-weight:600}.fl .s{color:#1a2130;font-weight:500}.fl .h{font-size:11px;font-weight:600;color:#3f5f8c}
.fl .ar{display:flex;justify-content:space-between;align-items:center;margin-top:9px;padding:0 6px}
.fl .cv{color:#5a667a;display:flex;align-items:center;gap:5px}.fl .stw svg{width:22px;height:22px;display:block;color:#3b4a66}
.fl .bl{justify-content:center;margin-top:12px}
.fl .page{padding:14px 22px;overflow:hidden}.fl .page p{margin:0}.fl .sq svg{color:#b4533e}
.fl.nr .page{padding:5px 10px}.fl.nr .page .row{font-size:10.5px;gap:0 9px}.fl.nr .page .h{font-size:10px}.fl.nr .ar{margin-top:8px;font-size:12.5px}
.fl.hush{opacity:.42}
.lf.nr{overflow:hidden}
`,views:{
 closed,
 trial:o=>o.narrow?openN('trial'):openW('trial'),
 sketches:o=>o.narrow?openN('sketches'):openW('sketches'),
 library:o=>o.narrow?openN('library'):openW('library'),
 journal:o=>o.narrow?openN('journal'):openW('journal'),
 maps:o=>o.narrow?openN('maps'):openW('maps'),
 settings:o=>o.narrow?openN('settings'):openW('settings'),
 marks:o=>o.narrow?openN('trial',{slip:true}):openW('trial',{slip:true}),
 pair,all}};
})();
