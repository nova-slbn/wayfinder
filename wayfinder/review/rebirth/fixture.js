// One synthetic content set for every direction. Nothing here is read from private records.
window.W={
 dest:['sketches','workshop','library','journal','maps'],
 star:`<svg viewBox="0 0 100 100" class="star" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(50 53)" fill-rule="evenodd"><path fill="none" stroke="currentColor" stroke-width="4.7" d="M0 -46 C-9 -24 -13 -18 -41 -15 Q-47 -14 -42 -10 C-21 6 -21 10 -27 34 Q-29 41 -22 37 C-2 24 2 24 22 37 Q29 41 27 34 C21 10 21 6 42 -10 Q47 -14 41 -15 C13 -18 9 -24 0 -46Z"/><g transform="rotate(37)"><path fill="#627fa7" d="M0 -24 L8.2 0 L0 24 L-8.2 0 Z M0 -4 A4 4 0 1 0 0 4 A4 4 0 1 0 0 -4Z"/><path fill="#d47b68" d="M-8.2 0 L-4 0 A4 4 0 0 0 4 0 L8.2 0 L0 24 Z"/></g></g></svg>`,
 g:{ // owner's shared glyphs (common-thread symbols.md), filled, one ink
  settings:`<svg class="g" viewBox="0 0 24 24"><path d="M12.00 1.68 12.69 3.84 11.49 3.29ZM11.36 3.69 12.86 4.37 13.42 6.12 10.95 4.99ZM10.82 5.39 13.59 6.66 14.27 8.79 10.31 6.98ZM10.18 7.38 14.44 9.33 15.29 11.99 9.55 9.37ZM9.42 9.77 15.46 12.53 15.66 13.13 16.13 13.13 16.13 15.50 7.87 15.50 7.87 13.13 8.34 13.13 8.69 12.05 13.21 14.12 13.21 13.66 8.82 11.65ZM8.31 15.50 10.87 15.50 10.87 15.92 10.91 16.27 11.10 16.65 11.41 16.90 12.04 17.03 12.67 16.90 12.96 16.65 13.17 16.27 13.22 15.89 15.69 15.89 15.69 18.09 15.41 18.49 14.97 18.95 14.37 19.41 13.49 19.87 12.54 20.10 12.34 20.13 12.34 21.28 11.29 21.28 10.51 21.01 9.70 20.56 9.19 20.10 8.82 19.64 8.56 19.18 8.40 18.72 8.31 18.09Z"/></svg>`,
  saved:`<svg class="g" viewBox="0 0 24 24"><path d="M1 12 4.2 8.8 9.3 14 21 3 23 5 9.3 20.5Z"/></svg>`,
  unsaved:`<svg class="g" viewBox="0 0 30 24" style="width:1.25em"><rect x="1" y="9" width="6" height="6"/><rect x="12" y="9" width="6" height="6"/><rect x="23" y="9" width="6" height="6"/></svg>`,
  folder:`<svg class="g" viewBox="0 0 24 24"><path d="M3.6 5.5 12 2.2 20.4 5.5 12 8.8Z"/><path opacity=".7" d="M3.6 12 12 8.7 20.4 12 12 15.3Z"/><path opacity=".4" d="M3.6 18.5 12 15.2 20.4 18.5 12 21.8Z"/></svg>`,
  start:`<svg class="g" viewBox="0 0 26 26"><path d="M5 3 24 13 5 23Z"/></svg>`,
  undo:`<svg class="g" viewBox="0 0 24 24"><path d="M11.3 4 2 12l9.3 8Zm10.3 0-9.3 8 9.3 8Z"/></svg>`,
  help:`<svg class="g" viewBox="0 0 17 15"><path d="M0 0 17 15H0Z"/></svg>`,
  empty:`<svg class="g" viewBox="0 0 30 24" style="width:1.25em" role="img" aria-label="nothing here yet"><rect x="1" y="9" width="6" height="6"/><rect x="12" y="9" width="6" height="6"/><rect x="23" y="9" width="6" height="6"/></svg>`
 },
 // workshop: one trial under review
 trial:{world:'sleight',title:'last note',status:'ready',when:'just now',round:2,rev:'4c89f0305d1a',attention:'needs attention',
  summary:'The last note moves independently in B.',agent:'fixture',
  before:{round:1,said:'Keep A on the beat while I change B.',verdict:'still open',when:'yesterday'},
  items:[
   {id:'last-note',name:'last note',ask:'Move B, then listen to A. Its last note should still fall on the beat.',verdict:null,proof:'timing',open:true,
    note:{draft:'A holds now. B lands a hair early at −10',to:'private'}},
   {id:'timing-report',name:'timing report',ask:'Check the last row after changing B.',verdict:'works',proof:'report'},
   {id:'reduced-motion',name:'reduced motion',ask:'Turn motion off and move B again. Nothing should animate.',verdict:'still open',proof:'timing'}],
  verdicts:['works','still open'],noteAsk:'What needs another look?',proofActions:['draw','comment','expand'],
  open:['workshop preview','browser preview','open on host','evidence'],
  foot:['reports','history','trial marks','general feedback'],intents:['request changes','observation','understand this','try an experiment'],
  commit:'accept change',confirm:'confirm accept change',
  long:'Move B by 10 ms, then return to A and listen twice. Its last note should still fall on the beat, the earlier three should not move at all, and the reading at the top right should say 0 ms for A while B keeps the offset you gave it. Try once with the keyboard and once by dragging.'},
 tabs:['trials','memos','versions','worlds'],
 trialGroups:[['needs attention',[['last note','sleight','round 2','ready','just now']]],['in progress',[['output switch','sleight','round 1','building','4 min']]],['decided (2)',[['sleeve gap','vinylseek','round 3','accepted','Tuesday'],['queue pill','wayfinder','round 1','changes requested','Monday']]]],
 workshopFoot:['find unsubmitted work','host status','check now'],
 memos:[['Windows capture stays unobserved','sleight','Wednesday'],['Phone checks used emulation','wayfinder','Tuesday']],
 versions:[['0.9.2','sleight','accepted','Tuesday'],['0.9.1','sleight','accepted','3 Dec'],['0.3.3','wayfinder','accepted','17 Dec']],
 worlds:[{name:'sleight',path:'~/entire/sleight',rev:'4c89f0305d1a',state:'1 trial ready',dest:'assembly deck',maps:1},
         {name:'vinylseek',path:'~/entire/vinylseek',rev:'015fdb6a2c11',state:'nothing waiting',dest:'assembly deck',maps:2},
         {name:'wayfinder',path:'~/projects/wayfinder',rev:'bc14d13af8df',state:'not set up',dest:'paseo plugin',maps:2}],
 world:{name:'sleight',setup:[['checkout','~/entire/sleight','found'],['recipe','assembly.json','committed'],['destination','assembly deck','preferred'],['permissions','read project · run build','granted']],
  session:'project session · 4c89f0305d1a',tasks:['continue','outstanding work','review stale trials','review map'],
  destinations:[['preferred','workshop preview'],['fallback','browser preview']],saveDest:'save destinations',
  permissions:[['read / fetch','allow'],['push branch','allow'],['merge','inherit'],['force push','deny']],saveRule:'save rule',
  history:{search:'title, branch, revision or agent',filters:['current','active','attention','possibly stale','decided','superseded','archived','all'],rows:[['last note','round 2','ready','just now'],['output switch','round 1','building','4 min'],['first capture','round 4','accepted','3 Dec']],row:['session','record','select'],page:['previous','next']},
  actions:['new investigation','create submission map','reload']},
 // sketches: sketches from this conversation
 sketches:{from:'conversation · tuning the last note',sketches:[
   {name:'last note',detail:'shift the beat by 10 ms',kind:'app',when:'now',rev:'B',sel:true},
   {name:'sleeve movement',detail:'trace a path and replay it',kind:'app',when:'12 min'},
   {name:'offsets table',detail:'measured A and B',kind:'ui',when:'31 min'}],
  actions:['expand','source','copy','versions'],links:['browse trials','recent sketches','examples'],
  trialCard:{title:'last note',line:'sleight · 4c89f0305 · round 2 · ready',build:'build matches this revision',checks:'checks passed',go:'open trial',more:['recheck revision','open conversation']},
  compare:{a:'A · on beat',b:'B · +10 ms',draft:'unsent edit on B'}},
 library:{tabs:['collection','lessons'],action:'edit a sketch',items:[
   {name:'sleeve movement',kind:'app',rev:'c173776',from:'vinylseek',saved:'12 Dec',sel:true,note:'The replay head keeps its angle through the turn.'},
   {name:'last note',kind:'app',rev:'9c48815',from:'sleight',saved:'17 Dec'},
   {name:'offsets table',kind:'ui',rev:'9c48815',from:'sleight',saved:'17 Dec'},
   {name:'paper drag reversal',kind:'app',rev:'235cc31',from:'origami ui',saved:'9 Dec'}],
  lessons:[['keep A registered while B moves','timing','accepted'],['a still frame cannot settle motion','review','observed']],
  open:['adapt here','edit','remove'],editor:['UI source','copy','restart preview']},
 journal:{tags:['conversation','sketches','maps','trials','feedback','workshop','other'],kinds:['experience','friction','change','retest','challenge'],actions:['new entry','refresh'],fields:['What happened?','Evidence or environment'],
  draftActions:['save privately','discard draft','preview for conversation','add to conversation draft'],counts:['entries · 4','memories · 2'],spread:{ask:'What happened next?',actions:['change','retest']},
  draft:{tag:'trials',text:'B lands a hair early at −10. Check whether the reading rounds before it draws',pinned:true},
  entries:[
   {when:'today 09:12',tag:'trials',text:'A stays on the beat after moving B. The earlier three notes did not move.',about:'sleight · last note · round 2',follow:'decide'},
   {when:'yesterday',tag:'feedback',text:'B drifts when I nudge it, and then A sounds late too.',about:'sleight · last note · round 1'},
   {when:'Tuesday',tag:'maps',text:'The reset test never opens real hardware. Flagged the station.',about:'sleight · changing the output'},
   {when:'Monday',tag:'sketches',text:'Sleeve replay is easier to judge at half speed.',about:'sketches · sleeve movement'}]},
 maps:{list:[['sleight · changing the output','4c89f0305d1a',3],['wayfinder · delivery','bc14d13af8df',11],['wayfinder · journal','bc14d13af8df',7]],actions:['refresh maps','all maps'],
  open:{title:'sleight · changing the output',scope:'Windows process capture. Source inspection and a fake watcher test. Physical audio remains unobserved.',rev:'4c89f0305d1a',
   stations:[{id:'switch',role:'decision',label:'Change output',q:'A capture is still opening as the speakers change. Will the old request ever finish?',method:'Stopping the previous watcher leaves its requests without a reply. Rebinding clears the pending set before opening the replacement device.',src:['src/sleight/windows_tap.py','Tap.rebind','860-873']},
    {id:'scan',role:'work',label:'Look for players',sel:true,q:'Can the same process be requested again?',method:'A pending process is skipped. After the set is cleared, a process that still meets the other conditions can be requested again.',gap:'Eligibility does not establish that the replacement device opened or that audio was heard.',src:['src/sleight/windows_tap.py','watcher.request','958-965']},
    {id:'check',role:'work',label:'Check the reset',q:'',method:'The regression test starts with two pending processes. It checks that the set is empty and the old watcher stopped once.',src:['tests/test_windows_tap.py','test_an_output_switch_forgets…','590-600']}],
   routes:[['Change output','Look for players','replacement opens'],['Change output','Check the reset','inspect the test']],
   fresh:'current',actions:['show explanation','source','flag in journal','inspect trial']}},
 marks:{on:'last note · round 2',recipients:['private','to project · sleight'],intents:['change','observe','understand','experiment'],ask:'What happened?',text:'B lands a hair early at −10.',
  capture:['draw · last note','speak','record screen'],inks:['coral','mint'],step:['review mark','discard mark'],
  review:{detail:'include session details',actions:['edit','save in journal','save and send']},saved:['saved in journal','add to conversation draft','done']},
 canvas:{on:'artifact · this chat',title:'last note',sections:'2 / 3 sections · timing',note:'Your note',text:'Keep this exact spacing for the next version.',send:'send to chat',
  tools:['draw','region','movement','undo'],more:['time or range','dictate','photo'],collect:{label:'collect',title:'Title',choices:['whole reply','save interaction','save quality']},
  routes:['wayfinder feedback','research a new version','wayfinder itself','library'],nav:['previous','next','close'],receipt:'Saved interaction'},
 settings:{groups:[
   {name:'agent instructions',rows:[['interactive replies','on'],['instructions for new sessions','default']]},
   {name:'repair sessions',rows:[['provider','codex'],['model','default'],['new sessions','ask first']],dirty:1},
   {name:'network and web lookups',rows:[['web lookups','follow conversation'],['downloads bind to','127.0.0.1']]},
   {name:'files',rows:[['extra folders','~/Documents/assembly deck'],['','~/entire/sleight']],apply:'apply folder changes'}],dirty:['model','default','opus'],save:'save'},
 browser:{title:'wayfinder',end:'end session',select:'sleight · last note · round 2',panes:['your feedback','trial 2','source'],tools:['check revision','fit','actual size'],mark:'private mark'}
};
// sleight map proof, redrawn from the fixture above
window.proofMap=({bg='#000',sel='Look for players',h='16/8.2'}={})=>{
  const st=[[210,70,'Change output','#1363EC'],[210,196,'Look for players','#64EC14'],[430,262,'Check the reset','#64EC14']];
  const dot=([x,y,n,c])=>`<rect x="${x-9}" y="${y-9}" width="18" height="18" fill="${n===sel?'#fff':'#000'}" stroke="${c}" stroke-width="4"/>
   <text x="${x+22}" y="${y+5}" font-family="radio" font-size="15" font-weight="${n===sel?700:400}" fill="${n===sel?'#fff':'#DDD9E2'}">${n}</text>`;
  return `<div class="proof" style="background:${bg};aspect-ratio:${h}"><svg viewBox="0 0 640 328">
   <path d="M210 70V196" stroke="#363D4A" stroke-width="10" fill="none"/><path d="M210 70C210 190 330 262 430 262" stroke="#32760A" stroke-width="10" fill="none"/>
   <text x="196" y="138" text-anchor="end" font-family="radio" font-size="12" fill="#ACA9B3">replacement opens</text>
   <text x="400" y="226" font-family="radio" font-size="12" fill="#ACA9B3">inspect the test</text>
   ${st.map(dot).join('')}</svg></div>`;};
