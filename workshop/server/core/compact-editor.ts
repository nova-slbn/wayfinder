// Browser script shared by the actual compact trial and its downloadable sample.
export const compactEditor = String.raw`
const form = document.querySelector('form');
const mediaField = form.elements.media;
let media = JSON.parse(mediaField.value);
const status = form.querySelector('[role=status]');
const problem = (cause, action, code) => {
  status.textContent = [cause+' Draft kept.',action,code].join('\n\n');
};
const sync = () => { mediaField.value = JSON.stringify(media); };
let pending = 0, recorder, requesting = false;
function lock() {
  for(const b of form.querySelectorAll('[data-recorder]')) b.disabled=!!pending || requesting || !!(recorder && recorder.button!==b);
  for (const button of form.querySelectorAll('[data-file-action]')) button.disabled=!!(pending || recorder || requesting);
  for (const button of form.querySelectorAll('footer button')) button.disabled = !!(pending || recorder || requesting);
}
function button(text, action) {
  const b = document.createElement('button'); b.type='button'; b.textContent=text; b.onclick=action; return b;
}
async function attach(target, inputs) {
  pending++; lock();
  try {
    const totalBytes = media.files.reduce((sum,f)=>sum+atob(f.base64).length,0) + Array.from(inputs).reduce((sum,f)=>sum+f.size,0);
    if (totalBytes>MAX_BYTES || media.files.length+inputs.length>MAX_FILES) {
      problem('One message holds eight files totalling 8 MiB.','Choose fewer or smaller files.','feedback-file-limit');return;
    }
    const files = await Promise.all(Array.from(inputs, async f => {
      const base64 = await new Promise((resolve,reject) => {
        const reader=new FileReader(); reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(f);
      });
      return {target,name:f.name,mime:f.type,base64};
    }));
    const all=media.files.concat(files);
    if(all.length>MAX_FILES || all.reduce((n,f)=>n+atob(f.base64).length,0)>MAX_BYTES) {
      problem('One message holds eight files totalling 8 MiB.','Choose fewer or smaller files.','feedback-file-limit');return;
    }
    media.files=all;sync();drawFiles(target);return files;
  } catch { problem('I could not read that file.','Choose the file again.','compact-file-read'); }
  finally {pending--;lock();}
}
async function writeTranscript(target,file) {
  pending++;lock();
  const list=form.querySelector('[data-list="'+target+'"]');
  const note=list.parentElement.querySelector('textarea');
  status.textContent='Transcribing…';
  try {
    const audio=Uint8Array.from(atob(file.base64),c=>c.charCodeAt(0));
    const response=await fetch(location.pathname,{method:'POST',headers:{
      'Content-Type':file.mime,'X-Transcribe-With':encodeURIComponent(form.dataset.destination)
    },body:audio});
    if(!response.ok)throw new Error();
    const words=(await response.text()).trim();
    if(!words)throw new Error();
    const updated=[note.value,words].filter(Boolean).join(' ');
    if(updated.length>note.maxLength){
      problem('The transcript exceeds the space left in this note.','Shorten the note and choose Transcribe again.','compact-transcript-length');return;
    }
    note.value=updated;note.dispatchEvent(new Event('input',{bubbles:true}));
    status.textContent='Transcript added. You can edit the words here.';
  } catch {
    problem('The transcription service returned no usable words.','Choose Transcribe beside the recording to retry.','compact-transcription');
  } finally {pending--;lock();}
}
function drawFiles(target) {
  const list=form.querySelector('[data-list="'+target+'"]');
  list.replaceChildren();
  for (const file of media.files.filter(f=>f.target===target)) {
    const row=document.createElement('div');row.append(file.name+' ');
    // File pickers often report audio-only WebM or MP4 recordings as video containers.
    const audioContainer = /^audio\//i.test(file.mime) || /^video\/(webm|mp4)(;|$)/i.test(file.mime);
    if (audioContainer) {
      const audio=document.createElement('audio');
      audio.controls=true;
      audio.src='data:'+file.mime+';base64,'+file.base64;
      const download=document.createElement('a');
      download.href=audio.src;
      download.download=file.name;
      download.textContent='Save recording';
      row.append(audio,download);
      if(form.dataset.destination && audioTypes.includes(file.mime.split(';')[0].toLowerCase())){
        const retry=button('Transcribe',()=>writeTranscript(target,file));
        retry.dataset.fileAction='';row.append(retry);
      }
    }
    const remove=button('Remove',()=>{media.files=media.files.filter(f=>f!==file);sync();drawFiles(target)});remove.dataset.fileAction='';row.append(remove);list.append(row);
  }
}
async function record(target,b) {
  if(recorder || requesting) {if(recorder?.button===b && recorder.engine.state==='recording')recorder.engine.stop();return}
  requesting=true;lock();let stream;
  try {
    stream=await navigator.mediaDevices.getUserMedia({audio:true});
    const engine=new MediaRecorder(stream);recorder={engine,button:b};const chunks=[];
    engine.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    const timer=setTimeout(()=>{if(engine.state==='recording')engine.stop()},15000);
    engine.onstop=async()=>{
      clearTimeout(timer);stream.getTracks().forEach(t=>t.stop());
      const mime=engine.mimeType || chunks[0]?.type || 'audio/webm';
      const file=new File(chunks,'voice-'+Date.now()+'.'+(mime.includes('mp4')?'mp4':mime.includes('ogg')?'ogg':'webm'),{type:mime});
      recorder=null;b.textContent='Record audio';if(file.size){
        const files=await attach(target,[file]);
        if(files && form.dataset.destination)await writeTranscript(target,files[0]);
      }
      lock();
    };
    engine.start();b.textContent='Stop recording';
  } catch {stream?.getTracks().forEach(t=>t.stop());recorder=null;problem('The microphone could not start.','Allow the microphone or attach an audio file.','compact-microphone');}
  finally {requesting=false;lock();}
}
function editor(host,target) {
  const picker=document.createElement('input');picker.type='file';picker.multiple=true;picker.hidden=true;
  picker.onchange=()=>{attach(target,picker.files);picker.value=''};
  const list=document.createElement('div');list.dataset.list=target;
  host.append(picker,button('Attach files',()=>picker.click()));
  const recordButton=button('Record audio',()=>record(target,recordButton));
  recordButton.dataset.recorder='';
  host.append(recordButton);
  if(form.dataset.destination || target==='general'){
    const hint=document.createElement('small');
    hint.textContent=form.dataset.destination?'Recording transcribes with '+form.dataset.destination+'.':'Audio only. Configure assembly transcription to add words.';
    host.append(hint);
  }
  host.append(list);host.onpaste=e=>{
    if(e.clipboardData?.files.length){e.stopPropagation();if(!e.clipboardData.getData('text/plain'))e.preventDefault();attach(target,e.clipboardData.files)}
  };drawFiles(target);
}
function renderPin(p) {
  const field=form.querySelector('[data-item="'+p.item+'"]');
  const dot=button(String(p.id),()=>note.focus());dot.className='dot';dot.style.left=(p.x*100)+'%';dot.style.top=(p.y*100)+'%';
  const panel=document.createElement('div');const label=document.createElement('label'); const note=document.createElement('textarea');
  label.append('Pin '+p.id+' note',note);note.maxLength=4000;note.value=p.note;note.oninput=()=>{p.note=note.value;sync()};
  panel.append(label);field.querySelector('.pins').append(panel);editor(panel,'pin-'+p.id);
  const stage=field.querySelector('.stage');
  stage.append(dot);
  dot.setAttribute('aria-label','Pin '+p.id+', drag to move');
  let grab;
  const position=(x,y)=>{
    dot.style.left=(x*100)+'%';dot.style.top=(y*100)+'%';
  };
  dot.onpointerdown=e=>{
    if(!e.isPrimary || e.button!==0)return;
    grab={id:e.pointerId,x:e.clientX,y:e.clientY};
    dot.setPointerCapture(e.pointerId);
  };
  const point=e=>{
    const box=stage.getBoundingClientRect();
    const clamp=n=>Math.min(1,Math.max(0,n));
    return {x:clamp(p.x+(e.clientX-grab.x)/box.width),y:clamp(p.y+(e.clientY-grab.y)/box.height)};
  };
  dot.onpointermove=e=>{
    if(grab?.id!==e.pointerId)return;
    const at=point(e);position(at.x,at.y);
  };
  dot.onpointerup=e=>{
    if(grab?.id!==e.pointerId)return;
    Object.assign(p,point(e));grab=null;position(p.x,p.y);sync();
  };
  dot.onlostpointercapture=()=>{grab=null;position(p.x,p.y)};
  dot.onpaste=e=>{
    if(!e.clipboardData?.files.length)return;
    e.preventDefault();attach('pin-'+p.id,e.clipboardData.files);
  };
  panel.append(button('Remove pin',()=>{
    if(recorder || requesting || pending)return;
    media.pins=media.pins.filter(pin=>pin.id!==p.id);media.files=media.files.filter(f=>f.target!=='pin-'+p.id);
    sync();panel.remove();dot.remove();
  }));
}
function initCompactEditors() {
  form.addEventListener('submit',event=>{
    if(pending || recorder || requesting){event.preventDefault();event.stopImmediatePropagation()}
  },true);
  media=JSON.parse(mediaField.value);
  for(const host of form.querySelectorAll('[data-feedback]'))editor(host,host.dataset.feedback);
  for(const p of media.pins)renderPin(p);
  for(const place of form.querySelectorAll('[data-place]'))place.onclick=()=>{
    const stage=place.closest('fieldset').querySelector('.stage');
    const overlay=button('Click a spot on the proof',e=>{
      if(media.pins.length>=32){problem('This trial has 32 pins.','Use an existing pin.','compact-pin-limit');overlay.remove();return}
      const r=overlay.getBoundingClientRect();
      const p={id:Math.max(0,...media.pins.map(p=>p.id))+1,item:Number(place.dataset.place),x:e.detail?(e.clientX-r.left)/r.width:.5,y:e.detail?(e.clientY-r.top)/r.height:.5,note:''};
      media.pins.push(p);overlay.remove();sync();renderPin(p);
      place.closest('fieldset').querySelector('.pins > div:last-child textarea').focus();
    });overlay.className='overlay';stage.querySelector('.overlay')?.remove();stage.append(overlay);overlay.focus();
  };
}
window.addEventListener('DOMContentLoaded',async()=>{await window.compactDraftReady;initCompactEditors()});
`;
