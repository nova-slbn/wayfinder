const notice = (code,state,cause,action) =>
  ["Things left as they were",state,cause,action,code].join("\n\n");
export {ScrollView,TextInput} from "react-native-web";
export const defineRpc = rpc => rpc;
const show = message => { document.querySelector("output").textContent = message.replaceAll("\n\n","\n") };
export const useToast = () => ({show,error:show});
export const openExternalUrl = () => show("Practice stays in this window.");
const history = [], notes = [];
const listing = {cards:[], decks:[], projects:[]};
const now = new Date().toISOString();
const revision = "acb0401".padEnd(40,"0");
// Two marks saved in this round and one from the round before, as the host lists them.
const nativeFrames = [
  {key:"20261213-101502-118-3fa9c2d1", revision, round:2},
  {key:"20261213-101640-532-7b0e44a9", revision, round:2},
  {key:"20261212-095811-004-c51d0e7f", revision, round:1},
];
const card = {
  id:"notes-change", project:"notes", title:"Keep a note through a restart", branch:"save-note",
  revision, commit:"acb0401", round:2, stage:"ready", stageLabel:"Ready to try", canCapture:true, nativeFrames,
  gaps:["Reopening after power loss is untested."],
  summary:"Save the edited line and restore the last draft when the editor opens.",
  attention:"waiting", tone:"ready", updatedAt:now, actions:["feedback","reject","accept"],
  links:[], findings:[], agentId:"sample", note:"", review:"Sample review passed.", launchable:false, installPending:false,
  build:null, launcher:null, url:null, feedbackUrl:null, detail:null, lastFeedback:null,
  tryIt:null, trial:{form:"words", label:"Words", intro:"", works:"Works", fails:"Fails", joined:[],
    items:["Save a note","Reopen the editor"].map((title,i)=>({title,proof:null,before:null,
      expect:i?"The draft returns.":"The saved time appears.",
      passage:{file:"editor.txt",before:i?"Blank":"Saving…",after:i?"Last draft":"Saved at 12:15"}}))}
};
const ok = message => ({ok:true,message});
const clock = key => `${key.slice(9,11)}:${key.slice(11,13)}:${key.slice(13,15)} UTC`;
// The first delivery fails, whichever route the feedback takes, so every run rehearses the retry.
let firstDelivery=true;
const offline = () => {
  if(!firstDelivery) return null;
  firstDelivery=false;
  return {ok:false,message:notice("practice-delivery",
    "Your draft is here.", "The sample agent is offline.",
    "Choose Send feedback again.")};
};
const deliver = (item,text,marks,captures=[],intent="change") => {
  item.lastFeedback={text:text??"",round:item.round,marks:marks??[]};
  item.lastFeedbackAt = new Date().toISOString();
  const record = {...item.lastFeedback, intent, commit:item.revision, files:captures.length};
  history.unshift(record);
  if (intent !== "change") return ok("Sent to sample chat.");
  item.round++;
  record.next={round:item.round,commit:item.revision,summary:"Sample resubmission at the same revision.",
    evidence:{checks:"no report",review:"no review",unverified:item.gaps[0]}};
  const sent = captures.length ? ` ${captures.length} saved mark${captures.length>1?"s":""} went with it: ${captures.map(clock).join(", ")}.` : "";
  return ok(`Sample revision ready.${sent} Open Evidence to read your feedback.`);
};
const handlers = {
  "line.list":()=>listing,
  "line.status":()=>({host:"practice",rows:[{label:"Connection",value:"Local sample",tone:"ok"}]}),
  "line.outstanding":()=>({items:[]}),
  "line.onboard":input=>{
    listing.projects=[{id:"notes",link:input.link,running:false,confirmed:true,updatedAt:now,
      steps:[{label:"Practice repository",state:"done",note:"Sample candidate prepared."}]}];
    listing.cards=[{...card}];
    listing.decks=[{command:"notes",current:"one",versions:["one","two"]}];
    return ok("Sample ready. Open Trials.");
  },
  "line.test_trial_setup":()=>ok("Sample trial checked."),
  "line.use_version":({version})=>{listing.decks[0].current=version;return ok("Sample selection changed.")},
  "line.feedback_history":()=>history,
  "line.later":({dismiss})=>{
    const index=notes.findIndex(n=>n.key===dismiss);
    if(index>=0) notes.splice(index,1);
    return notes;
  },
  "line.act":({action,text,marks,intent})=>{
    const item=listing.cards[0];
    if(action==="keep") {
      notes.unshift({key:crypto.randomUUID(),id:item.id,project:item.project,title:item.title,revision:item.revision,round:item.round,text});
      return ok("Kept in Later.");
    }
    if(action==="feedback") return offline() ?? deliver(item,text,marks,[],intent);
    Object.assign(item,{attention:"decided",stageLabel:action==="accept"?"Accepted":"Rejected",tone:"done",actions:[]});
    return ok("Sample moved to Decided.");
  },
  // Saved marks from the current round go out together with the draft as one feedback message.
  "line.markup":input=>{
    const item=listing.cards[0];
    if(input.action!=="sendSavedBatch") return {ok:false,message:notice("practice-markup",
      "Nothing was changed.", "The practice sample keeps no drawings.", "Send the saved marks with your feedback instead.")};
    const {target,captures,text,verdicts}=input;
    const current=new Set(item.nativeFrames.filter(f=>f.revision===item.revision&&f.round===item.round).map(f=>f.key));
    const fits=target.id===item.id&&target.revision===item.revision&&target.round===item.round
      &&captures.length>0&&new Set(captures).size===captures.length&&captures.every(key=>current.has(key));
    if(!fits) return {ok:false,message:notice("practice-saved-marks",
      "Nothing was sent.", "The selection names a saved mark outside this round.", "Choose the saved marks on the current card again.")};
    return offline() ?? deliver(item,text,verdicts,captures,input.intent);
  }
};
const calls=new Map();
export function useRpc(rpc){
  if(!calls.has(rpc)) calls.set(rpc,async input=>rpc.output.parse(handlers[rpc.name](rpc.input.parse(input))));
  return calls.get(rpc);
}
