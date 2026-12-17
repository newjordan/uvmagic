const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
const report=await (await fetch('/results.json')).json();
const {subjects,device,dt,frames}=report;
const modes={S:'Static 2K',A:'Adaptive 2K',R:'Reference 4K'};
const fix=(n,d=3)=>n==null?'∞':n.toFixed(d);
const db=q=>fix(q.psnr,2)+' dB';
const pct=x=>fix(x,1)+'%';
const mib=x=>fix(x/1048576,2);
const avg=x=>x.reduce((a,b)=>a+b,0)/x.length;
const notes={
  shield:'The oak leaves resolve better, but peripheral fabric loses detail. Mean error drops while PSNR gets worse. This is the strongest test of what the selector sacrifices.',
  dial:'Follow the thin gold rays across the blue dial. The oblique view improves in mean error, but a few large misses keep PSNR close to static 2K.',
  dawn:'Look at the rays above the sun. The specialty map preserves the original 4K texels on almost the entire visible frieze. This is the best case, not a whole-model 4K replacement.',
  gold:'This gold surface is already close to the reference at 2K. A large percentage reduction here amounts to less than half a level per channel. The selector measures density, not visual importance.'
};
let subject,pose='close',zoom=1,showError=false,revision=0,source,errors,pan=[0,0];
const video=$('video'),scrub=$('#scrub');
$('#plates').innerHTML=Object.entries(modes).map(([mode,title])=>`<figure><figcaption class="row"><b>${title}</b><a target="_blank" rel="noopener">PNG ↗</a></figcaption><canvas aria-label="${title} synchronized crop"></canvas><div class="row meta"></div></figure>`).join('');
const canvases=all('canvas');
$('#subjects').innerHTML=subjects.map(({id,title},i)=>`<button data-id="${id}"><i>0${i+1}</i>${title}</button>`).join('');
$('#quality').innerHTML=subjects.map(({id,title,quality:{close:q}})=>`<tr id="row-${id}"><td><button data-id="${id}">${title} ↗</button></td><td>${fix(q.S.mae)}</td><td>${fix(q.A.mae)}</td><td>${pct(q.gain)}</td><td>${db(q.S)}</td><td>${db(q.A)}</td><td>${pct(100*q.worse/q.pixels)}</td></tr>`).join('');
$('#device').textContent=`${device.gpu} · Chromium ${report.browser} · Three.js ${report.three}. ${subjects.length} paths × ${report.orders.length} runs × 4 modes × ${frames} frames = ${(subjects.length*report.orders.length*4*frames).toLocaleString('en-US')} elapsed queries. Each path advances by 1/60 s per frame, independent of actual render time. An order-balanced run warms the shaders before timing. Disjoint results invalidate the run. Raw JSON: S static, A on demand, P preloaded, R reference.`;
function mark(group,attr,val){for(const el of all(group+' button'))el.setAttribute('aria-pressed',String(el.dataset[attr]===String(val)));}
function difference(image,ref){
  const el=document.createElement('canvas');el.width=device.width;el.height=device.height;
  const ctx=el.getContext('2d',{willReadFrequently:true});
  const read=im=>{ctx.clearRect(0,0,el.width,el.height);ctx.drawImage(im,0,0);return ctx.getImageData(0,0,el.width,el.height);};
  const a=read(image),b=read(ref);
  for(let i=0;i<a.data.length;i++)if(i%4!==3)a.data[i]=8*Math.abs(a.data[i]-b.data[i]);
  ctx.putImageData(a,0,0);return el;
}
function render(){
  if(!source)return;
  if(showError&&!errors)errors=[difference(source[0],source[2]),difference(source[1],source[2]),source[2]];
  const images=showError?errors:source;
  canvases.forEach((el,i)=>{
    const w=el.width=Math.round(el.clientWidth*devicePixelRatio),h=el.height=Math.round(el.clientHeight*devicePixelRatio);
    const scale=zoom||Math.min(w/device.width,h/device.height);
    const x=(w-device.width*scale)/2,y=(h-device.height*scale)/2;
    const cap=(v,r)=>Math.max(-r,Math.min(r,v));
    pan=[cap(pan[0],Math.max(0,-x/scale)),cap(pan[1],Math.max(0,-y/scale))];
    const ctx=el.getContext('2d');ctx.imageSmoothingEnabled=!zoom;
    ctx.drawImage(images[i],Math.round(x+pan[0]*scale),Math.round(y+pan[1]*scale),device.width*scale,device.height*scale);
  });
}
let drag;
for(const c of canvases){
  c.onpointerdown=e=>{if(!zoom)return;c.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,...pan];};
  c.onpointermove=e=>{if(!drag||!c.hasPointerCapture(e.pointerId))return;
    pan=[drag[2]+(e.clientX-drag[0])*devicePixelRatio/zoom,drag[3]+(e.clientY-drag[1])*devicePixelRatio/zoom];render();};
  c.onlostpointercapture=()=>{drag=null;};
}
new ResizeObserver(render).observe(canvases[0]);
async function compare(){
  const token=++revision;source=errors=null;pan=[0,0];
  const {id,quality,feature}=subject,q=quality[pose];
  mark('#subjects','id',id);mark('#poses','p',pose);mark('#zoom','z',zoom);
  $('#plates').setAttribute('aria-busy','true');
  const frame=Object.keys(report.poses).find(k=>report.poses[k]===pose);
  $('#frame').textContent=`Frame ${frame} · ${feature} weight ${pct(q.mix*100)}`;
  $('#gain').textContent=q.gain===0?'No change':pct(Math.abs(q.gain))+(q.gain>0?' lower':' higher');
  $('#finding').textContent=pose==='close'?notes[id]:pose==='blend'?'The camera has reached its close position, but the switch is still in progress. Compare this frame with Close to isolate the rest of the fade.':'The general map is still selected. The adaptive and static arms sample the same 2K texture with the same UVs.';
  const urls=Object.keys(modes).map((mode,i)=>{
    const file=`/${id}-${pose}-${mode}.png`;
    all('figure a')[i].href=file;
    all('.meta')[i].innerHTML=q[mode]?`<span>MAE ${fix(q[mode].mae)}</span><span>${db(q[mode])}</span>`:`<span>Source UVs</span><span>4096²</span>`;
    return file;
  });
  try{
    const images=await Promise.all(urls.map(async file=>{const img=new Image();img.src=file;await img.decode();return img;}));
    if(token!==revision)return;
    source=images;render();$('#plates').setAttribute('aria-busy','false');hint();
  }catch(e){if(token===revision)$('#hint').textContent='Capture unavailable. Rerun the study.';}
}
function hint(){
  $('#hint').textContent=showError?'Absolute RGB error ×8 · right panel unchanged':zoom?'Drag a crop to pan all three · scores use the full subject':'Whole frame · use 1:1 for native pixels';
}
function clock(index){
  const i=Math.min(frames-1,Math.max(0,index));scrub.value=i;
  $('#marker').setAttribute('x1',640*i/(frames-1));$('#marker').setAttribute('x2',640*i/(frames-1));
  $('#clock').textContent=`${fix(i*dt,2)} s · ${pct(100*subject.track[i].mix)}`;
}
function updateMotion(){
  const {id,title,summary:s,track,feature}=subject;
  $('#map').textContent=feature+' weight';
  const curve=track.map(({mix},i)=>`${640*i/(frames-1)},${148-130*mix}`).join(' ');
  $('#plot').innerHTML=`<path d="M0 18H640M0 83H640M0 148H640" stroke="#354044"/><polygon points="0,148 ${curve} 640,148" fill="#b7f4d420"/><polyline points="${curve}" fill="none" stroke="#b7f4d4" stroke-width="3"/>${s.events.map(i=>`<path d="M${640*i/(frames-1)} 3v160" stroke="#dcae59" stroke-width="2" stroke-dasharray="5 4"/>`).join('')}<line id="marker" y1="0" y2="166" stroke="white" stroke-width="2"/>`;
  video.pause();video.src=`/${id}.webm`;video.load();scrub.max=frames-1;clock(0);
  $('#stability').textContent=`${s.events.length} decisions (gold lines), ${s.settled?'returned to full 2K':'did not settle'}. Worst single fade step: ${fix(s.step.max)} RGB levels on average, versus ${fix(s.cut.max)} for the largest simulated hard cut. Camera movement is excluded.`;
  $('#raw').href=`/${id}.json`;
  const m=s.memory;
  const names={S:'Static 2K',A:'Adaptive · evict',P:'Adaptive · preload',R:'Reference 4K'};
  $('#timings').innerHTML=Object.entries(names).map(([mode,name])=>{
    const q=s.timing[mode].gpu;
    return `<tr class="${mode==='P'?'chosen':''}"><td>${name}</td>${[q.mean,q.p50,q.p95,q.max].map(v=>`<td>${fix(v)} ms</td>`).join('')}<td>${mode==='A'?mib(m.map)+' → '+mib(m.peak):mib(mode==='P'?m.peak:mode==='S'?m.map:m.reference)}</td></tr>`;
  }).join('');
  const swap=x=>fix(avg(s.events.map(i=>x[i])),2);
  $('#cost').textContent=`${title} · Switch frames averaged ${swap(s.byFrame)} ms when loading the incoming texture on demand and ${swap(s.resident)} ms with both maps preloaded. The same layout decisions and blend weights were verified in both cases. The median hides these rare spikes.`;
  $('#memory').textContent=`Estimated color-map storage, including mipmaps. Adaptive also needs ${mib(m.uv)} MiB for a second UV stream and roughly ${mib(m.feedback)} MiB for the ${subject.probe.join(' × ')} feedback buffer. ${subject.nativeIslands} of ${subject.islands} islands were packed at source density for this experiment.`;
}
function select(id){
  subject=subjects.find(x=>x.id===id)??subjects[0];
  for(const row of all('#quality tr'))row.classList.toggle('chosen',row.id==='row-'+subject.id);
  updateMotion();compare();
}
for(const btn of all('[data-id]'))btn.onclick=()=>{
  if(btn.closest('table')){pose='close';zoom=1;$('#subjects').scrollIntoView();}
  history.replaceState(null,'','?subject='+btn.dataset.id);select(btn.dataset.id);
};
for(const btn of all('[data-p]'))btn.onclick=()=>{pose=btn.dataset.p;zoom=pose==='wide'||pose==='approach'?0:1;compare();};
for(const btn of all('[data-z]'))btn.onclick=()=>{zoom=Number(btn.dataset.z);pan=[0,0];mark('#zoom','z',zoom);render();hint();};
$('#error').onclick=e=>{showError=!showError;e.currentTarget.setAttribute('aria-pressed',showError);render();hint();};
scrub.oninput=()=>{video.pause();video.currentTime=Number(scrub.value)*dt;clock(Number(scrub.value));};
video.ontimeupdate=()=>clock(Math.round(video.currentTime/dt));
select(new URLSearchParams(location.search).get('subject')||'dawn');
