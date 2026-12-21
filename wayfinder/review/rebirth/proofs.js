// Stand-ins for live sketches. A proof keeps its own colours whatever page it sits on.
(function(){
const burst=(x,y,h,c)=>{let s='';for(let i=0;i<34;i++){const a=h*Math.exp(-i/9)*(i<2?.55+.45*i:1)*(i%2?.86:1);
  s+=`<rect x="${(x+i*1.9).toFixed(1)}" y="${(y-a*.62).toFixed(1)}" width="1.1" height="${Math.max(a,1.2).toFixed(1)}" fill="${c}"/>`;}return s;};
// timing: four notes, the last one offset by `ms`
window.proofTiming=({ms=0,label='last note',hint=true,tone='#9fc9c4',hot='#ffb36e',bg='#0f151b',ink='#f4efe6',compact=false}={})=>{
  const shift=ms*1.6;
  return `<div class="proof" style="background:${bg};aspect-ratio:${compact?'16/9':'16/8.2'}">
  <svg viewBox="0 0 640 ${compact?360:328}" preserveAspectRatio="xMidYMid meet">
   <text x="22" y="40" font-family="andada" font-size="23" fill="${ink}">${label}</text>
   <text x="618" y="40" text-anchor="end" font-family="mono" font-size="18" fill="${ink}">${ms>0?'+':''}${ms} ms</text>
   ${burst(40,238,96,tone)}${burst(196,172,96,tone)}${burst(352,208,96,tone)}${burst(508+shift,120,96,hot)}
   <g font-family="radio" font-size="16" font-weight="600" fill="${hot}">
    <text x="34" y="${compact?330:300}">listen</text><text x="216" y="${compact?330:300}">−10 ms</text>
    <text x="398" y="${compact?330:300}">on beat</text><text x="618" y="${compact?330:300}" text-anchor="end">+10 ms</text></g>
   ${hint&&compact?`<text x="22" y="352" font-family="radio" font-size="12" fill="${tone}">drag the last note · arrow keys move 1 ms</text>`:''}
  </svg></div>`;};
// movement: a traced path with a replay head
window.proofMovement=({bg='#141219',ink='#f4efe6',path='#c9a3e8',head='#ffd27d'}={})=>
 `<div class="proof" style="background:${bg};aspect-ratio:16/8.2"><svg viewBox="0 0 640 328">
   <text x="22" y="40" font-family="andada" font-size="23" fill="${ink}">sleeve movement</text>
   <text x="618" y="40" text-anchor="end" font-family="mono" font-size="18" fill="${ink}">1.8 s</text>
   <path d="M70 236 C150 90 230 96 286 176 S410 286 470 170 520 96 574 118" fill="none" stroke="${path}" stroke-width="5" stroke-linecap="round"/>
   <rect x="392" y="208" width="68" height="44" fill="${head}" transform="rotate(-24 426 230)"/>
   <g font-family="radio" font-size="16" font-weight="600" fill="${head}"><text x="34" y="300">replay</text><text x="216" y="300">clear</text><text x="618" y="300" text-anchor="end">half speed</text></g>
 </svg></div>`;
// a project map: stations on routes, one selected
window.proofMap=({bg='#000',sel='review sheet',h='16/8.2'}={})=>{
  const st=[[70,90,'client'],[200,90,'navigation'],[340,90,'review sheet'],[480,90,'proof frame'],[340,200,'evidence store'],[200,200,'trial lock'],[480,200,'delivery'],[580,266,'conversation']];
  const dot=([x,y,n])=>`<rect x="${x-7}" y="${y-7}" width="14" height="14" fill="${n===sel?'#ffffff':'#000'}" stroke="${n===sel?'#ffffff':'#DDD9E2'}" stroke-width="3"/>
   <text x="${x}" y="${y+(y<120?-18:30)}" text-anchor="middle" font-family="radio" font-size="13" font-weight="${n===sel?700:400}" fill="${n===sel?'#fff':'#ACA9B3'}">${n}</text>`;
  return `<div class="proof" style="background:${bg};aspect-ratio:${h}"><svg viewBox="0 0 640 328">
   <path d="M70 90H480" stroke="#525D70" stroke-width="9" fill="none"/><path d="M340 90V200H200" stroke="#9BB9CA" stroke-width="9" fill="none"/>
   <path d="M340 200H480L580 266" stroke="#1363EC" stroke-width="9" fill="none"/><path d="M480 90V200" stroke="#FF6D99" stroke-width="9" fill="none" stroke-dasharray="2 14" stroke-linecap="round"/>
   ${st.map(dot).join('')}</svg></div>`;};
})();
