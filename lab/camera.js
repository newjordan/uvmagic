// Landmarks on the test island. Free-look camera only: no edits to marble physics.
export const shots = [
  ['Grand arch',[-24,44,926],[73,42,928],.88],
  ['Stone figures',[48,28,945],[64,30,948],.83],
  ['Carved frieze',[53,22.49,948],[64,22.29,948],.78],
  ['Marble plinth',[66.8,28.5,977],[71,28.8,976],.89],
  ['Oak grove',[-350.26,49.4,1327.33],[-350.26,49.65,1325.1],.88],
  ['Marble giant',[25,24,1011],[24.5,24.5,1016],.76],
];
export function pose(eye, aim, fov) {
  const [x,y,z] = eye, [dx,dy,dz] = aim.map((n,i)=>n-eye[i]);
  return {x,y,z,yaw:Math.atan2(dx,-dz),pitch:Math.atan2(dy,Math.hypot(dx,dz)),fov};
}
export function flight(t) {
  // Exponential approach to the same pier: a metre at the end matters more.
  const mix = (a,b,k) => a.map((x,i)=>x+(b[i]-x)*k);
  const [a,b] = [shots[0],shots[2]];
  const k = (1-Math.exp(-3*t))/(1-Math.exp(-3));
  return pose(mix(a[1],b[1],k),mix(a[2],b[2],k),a[3]+(b[3]-a[3])*k);
}

export function installCamera(lab) {
  let motion, selected = 0;
  const status = document.createElement('div');
  status.id = 'uv-field';
  status.hidden = true;
  status.innerHTML = `<style>
    #uv-field{position:fixed;z-index:9990;bottom:24px;left:50%;transform:translateX(-50%);width:max-content;max-width:96vw;color:#fff;font:500 13px system-ui;pointer-events:auto;user-select:none}
    #uv-field[hidden],#uv-field [hidden]{display:none!important}
    #uv-field nav{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:5px;border:1px solid #ffe4bc40;border-radius:15px;padding:7px;background:#11171bef;box-shadow:0 6px 18px #0004}
    #uv-field button,#uv-field select{color:white;background:none;border:0;border-radius:8px;font:inherit;cursor:pointer;pointer-events:auto;padding:10px 12px}
    #uv-field option{color:#eee;background:#171c24}
    #uv-field select{background:#ffffff14}
    #uv-field button:hover{background:#ffffff1c}
    #uv-field button[aria-pressed=true]{color:#19202a;background:#f4d69a}
    #uv-field b{font-size:11px;letter-spacing:1.8px;color:#f4d69a;padding:0 9px}
    #uv-field small{display:block;text-align:center;text-shadow:0 1px 5px black;margin:0 auto 8px;color:white;background:#12181bb0;width:fit-content;padding:4px 10px;border-radius:6px}
    #uv-field hr{height:20px;width:1px;background:#ffffff30;border:none;margin:0 3px}
    #uv-cut{position:fixed;z-index:9989;inset:0;pointer-events:none;--x:50%}
    #uv-cut[hidden]{display:none}
    #uv-cut div{position:absolute;left:var(--x);top:0;bottom:0;border-left:1px solid white;box-shadow:0 0 4px black}
    #uv-cut input{position:absolute;width:100%;height:44px;top:calc(50% - 22px);appearance:none;opacity:0;pointer-events:auto;cursor:ew-resize;margin:0}
    #uv-cut input::-webkit-slider-thumb{appearance:none;width:1px}
    #uv-cut label{font:600 13px system-ui;position:absolute;top:50%;transform:translate(-50%,-50%);left:var(--x);padding:10px 16px;background:#171c24e6;white-space:nowrap;border-radius:24px;color:white}
    #uv-cut span{color:#f4d69a}
    body.uv-camera #ui{visibility:hidden!important}
    body.uv-play #uv-field{top:12px;bottom:auto;left:12px;transform:none}
    body.uv-play #uv-field nav{padding:3px}
    body.uv-play #uv-field :is(small,select,hr,b,[data-mode],#uv-fly){display:none}
  </style>
  <small>Private lab · 1–6 views · Scroll to zoom · V compare · H hide</small>
  <nav><b>UV MAGIC</b><select aria-label="View">${shots.map(([n],i)=>`<option value="${i+1}">${i+1} · ${n}</option>`).join('')}</select>
  <button id="uv-fly">Fly in</button><hr>
  <button data-mode="native">Native</button><button data-mode="split">Split</button><button data-mode="adaptive">Adaptive</button>
  <hr><button id="uv-play">Play marble</button></nav>`;
  const wipe = document.createElement('div');
  wipe.id = 'uv-cut'; wipe.hidden = true;
  wipe.innerHTML = '<div></div><label>Native　↔　<span>UV Magic</span></label><input type="range" aria-label="Comparison position" min="1" max="99" value="50">';
  document.body.append(status,wipe);
  const pick = status.querySelector('select'), slider = wipe.querySelector('input');
  const buttons = [...status.querySelectorAll('[data-mode]')];
  function mode(name) {
    lab.setMode(name,Number(slider.value)/100);
    wipe.hidden = name!=='split' || status.hidden;
    wipe.style.setProperty('--x',`${slider.value}%`);
    for (const button of buttons) button.setAttribute('aria-pressed',button.dataset.mode===name);
  }
  lab.visit = i => {
    cancelAnimationFrame(motion);
    selected = i;
    document.body.classList.toggle('uv-camera',!!i);
    document.body.classList.toggle('uv-play',!i);
    status.querySelector('#uv-play').textContent = i ? 'Play marble' : 'UV Magic · Views';
    if (!i) { G.free=null; mode('adaptive'); return; }
    pick.value = String(i);
    G.free = pose(...shots[i-1].slice(1));
  };
  lab.shots = shots;
  lab.flight = flight;
  lab.day = () => Object.assign(G.env,{paused:true,time:.44,cloudCover:.15,cloudTarget:.15,rain:0,rainTarget:0,wet:0,storm:0,flash:0});
  lab.fly = () => {
    lab.visit(1);
    const start = performance.now();
    function tick(now) {
      const t = Math.min(1,(now-start)/6400);
      G.free = flight(t*t*(3-2*t));
      if (t<1) motion=requestAnimationFrame(tick);
      else lab.visit(3);
    }
    motion=requestAnimationFrame(tick);
  };
  for (const button of buttons) button.onclick = ()=>mode(button.dataset.mode);
  status.querySelector('#uv-fly').onclick = lab.fly;
  status.querySelector('#uv-play').onclick = () => lab.visit(selected ? 0 : 1);
  slider.oninput = ()=>mode('split');
  pick.onchange = ()=>lab.visit(Number(pick.value));
  for (const panel of [wipe,status]) {
    for (const event of ['pointerdown','mousedown','touchstart','click']) panel.addEventListener(event,e=>e.stopPropagation());
  }
  addEventListener('keydown',e=>{
    if (!lab.ready || (!selected && !['Digit1','KeyH','KeyV'].includes(e.code)) || e.ctrlKey || e.altKey || e.metaKey || e.target.matches('textarea,input:not([type=range])')) return;
    if (/^[0-6]$/.test(e.key)) lab.visit(Number(e.key));
    else if (e.code==='KeyV') mode(lab.mode==='native'?'adaptive':'native');
    else if (e.code==='KeyH') { status.hidden=!status.hidden; mode(lab.mode); }
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  },true);
  addEventListener('wheel',e=>{
    if (!selected || !G.free) return;
    e.stopImmediatePropagation(); e.preventDefault();
    G.free.fov=Math.max(.25,Math.min(1.35,G.free.fov*Math.exp(e.deltaY*.001)));
  },{capture:true,passive:false});
  const wait = setInterval(()=>{
    if (!window.G?.readyAt) return;
    clearInterval(wait);
    G.start('roam');
    setTimeout(()=>{
      lab.day();
      status.hidden=false; lab.visit(1); mode('adaptive'); lab.ready=true;
    },900);
  },100);
}
