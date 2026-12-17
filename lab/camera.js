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
export function flight(t, start=0, end=2) {
  // Exponential approach to the same pier: a metre at the end matters more.
  const mix = (a,b,k) => a.map((x,i)=>x+(b[i]-x)*k);
  const [a,b] = [shots[start],shots[end]];
  const k = (1-Math.exp(-3*t))/(1-Math.exp(-3));
  return pose(mix(a[1],b[1],k),mix(a[2],b[2],k),a[3]+(b[3]-a[3])*k);
}

export function installCamera(lab) {
  if(window.uvArt) {
    shots.splice(0,shots.length,
      ['Gate of Dawn',[-41,46,932],[73,40,928],.86],
      ['Guardian',[27,40,941],[62,39,948],.89],
      ['Sunrise frieze',[36,65,924],[62,64,928],.68],
      ['White Oak',[44,25,971],[71,29.75,976],.825],
      ['White Oak · close',[63,33,978],[71,32.2,977.15],.7],
      ['Grand orrery',[19,28,1002],[24.5,25.4,1016],.88],
      ['Solstice dial',[1197,26,840],[1188.52,20.37,832.45],.9],
      ['Meridian gate',[1230,165,-826],[1243,161.95,-814.89],.95],
      ['Prism garden',[-1,44,615],[-6.3,40.9,602.93],1.13]);
  }
  if(window.uvField) {
    shots.splice(0,shots.length,
      ['Gate · wide',[-41,46,932],[73,40,928],.86],
      ['Gate · approach',[32,63,926],[62,64,928],.81],
      ['Gate · sun',[45,65,927],[62,64,928],.59],
      ['Oak · wide',[44,25,971],[71,29.75,976],.825],
      ['Oak · shield',[65.8,33,977.9],[70,32.39,977.15],.565],
      ['Oak · globe',[64.6,23.1,976],[69,23.65,976],.32],
      ['Dial · wide',[1182,26,843],[1188.52,20.37,832.45],.9],
      ['Dial · markings',[1185.7,24.18,835.85],[1187.5,21.9,833.95],.61]);
  }
  if(lab.hero){
    shots.splice(0,shots.length,
      ['Monument',[38,27,965],[70.85,30.55,976.15],.84],
      ['Horse',[66.7,32.9,972.95],[70.61,32.72,973.56],.76],
      ['Knight',[67.6,33.75,975.25],[70.64,33.54,976.49],.54],
      ['Oak shield',[65.8,33,977.9],[70,32.07,977.15],.62],
      ['Horse & knight',[62.1,33,972.6],[70.62,32.86,975.34],.56]);
  }
  const first = lab.native ? 3 : lab.hero ? 5 : window.uvField ? 1 : window.uvArt ? 4 : 1;
  let motion, selected = 0;
  const status = document.createElement('div');
  status.id = 'uv-field';
  status.hidden = true;
  status.innerHTML = `<style>
    #uv-field{position:fixed;z-index:9990;bottom:24px;left:50%;transform:translateX(-50%);width:max-content;max-width:96vw;color:#fff;font:500 13px system-ui;pointer-events:auto;user-select:none}
    #uv-field[hidden],#uv-field [hidden]{display:none!important}
    #uv-field nav{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:5px;border:1px solid #ffe4bc40;border-radius:15px;padding:7px;background:#11171bef;box-shadow:0 6px 18px #0004}
    #uv-field button,#uv-field select{color:white;background:none;border:0;border-radius:8px;font:inherit;cursor:pointer;pointer-events:auto;padding:10px 12px}
    #uv-field a{padding:9px 10px;color:#f4d69a;text-decoration:none}
    #uv-field a:hover{text-decoration:underline}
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
    @media(max-width:760px){#uv-field{bottom:9px}#uv-field nav{gap:1px;padding:4px}#uv-field :is(button,select,a){font-size:12px;padding:8px}#uv-field :is(b,hr,[data-view]){display:none}#uv-field small{font-size:10px}}
    body.uv-play #uv-field{top:12px;bottom:auto;left:12px;transform:none}
    body.uv-play #uv-field nav{padding:3px}
    body.uv-play #uv-field :is(small,select,hr,b,a,[data-mode],[data-view],#uv-fly,#uv-roll){display:none}
  </style>
  <small>${lab.native ? 'Native renderer · 1–9 + menu' : window.uvField ? 'Wanderglass · 1–8' : window.uvArt ? 'Tripo Studio · 1–9' : 'Private lab · 1–6'} views · Scroll to zoom · V compare · H hide</small>
  <nav><b>UV MAGIC</b><select aria-label="View">${shots.map(([n],i)=>`<option value="${i+1}">${i+1} · ${n}</option>`).join('')}</select>
  <button id="uv-fly">Fly in</button><hr>
  <button data-mode="native">Native</button><button data-mode="split">Split</button><button data-mode="adaptive">Adaptive</button>
  <hr><button id="uv-play">Play marble</button></nav>`;
  if(window.uvField){
    status.querySelector('[data-mode=native]').textContent='Static 2K';
    status.querySelector('[data-mode=adaptive]').textContent='Adaptive 2K';
    status.querySelector('#uv-play').insertAdjacentHTML('beforebegin','<button data-mode="reference">4K ref</button>');
    if(lab.hero){
      status.querySelector('b').textContent='WHITE OAK';
      status.querySelector('nav').insertAdjacentHTML('beforeend','<a href="/field-report" target="_blank" rel="noopener">Results ↗</a>');
      status.querySelector('select').insertAdjacentHTML('afterend','<button data-view="2">Horse</button><button data-view="3">Knight</button>');
      for(const b of status.querySelectorAll('[data-view]'))b.onclick=()=>lab.visit(Number(b.dataset.view));
    }else{
      status.querySelector('#uv-play').insertAdjacentHTML('beforebegin','<button id="uv-roll">Roll to gate</button>');
      status.querySelector('#uv-roll').onclick=()=>{lab.visit(0);lab.startRoll();};
    }
    const live=document.createElement('span');live.style.cssText='color:#f4d69a;padding:0 8px;font-size:12px';status.querySelector('nav').append(live);
    setInterval(()=>{
      if(!lab.ready||status.hidden)return;
      const labels={oak:lab.hero?['Full statue','Horse','Knight']:['Oak','Shield','Globe'],dial:['Dial','Hours'],dawn:['Gate','Sun','Pier']};
      const current=lab.state().filter(e=>e.samples).map(e=>labels[e.key][e.to]);
      const readout=lab.mode==='native'?'Static 2K':lab.mode==='reference'?'4K reference':current.join(' + ')||'Waiting for HD';
      live.hidden=!!selected;live.textContent=`${readout} · W to roll · V compare`;
      status.querySelector('small').textContent=`${lab.hero?'Active UV':'Wanderglass'} · ${readout} · 1–${shots.length} views · V compare · H hide`;
    },250);
  }
  if(lab.native){
    status.querySelector('[data-mode=native]').textContent='Static 2K';
    status.querySelector('[data-mode=adaptive]').textContent='Adaptive 2K';
  }
  const wipe = document.createElement('div');
  wipe.id = 'uv-cut'; wipe.hidden = true;
  wipe.innerHTML = '<div></div><label>Native　↔　<span>UV Magic</span></label><input type="range" aria-label="Comparison position" min="1" max="99" value="50">';
  if(lab.hero||lab.native)wipe.querySelector('label').innerHTML='Static 2K　↔　<span>Adaptive 2K</span>';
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
    for(const b of status.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',Number(b.dataset.view)===i);
    document.body.classList.toggle('uv-camera',!!i);
    document.body.classList.toggle('uv-play',!i);
    status.querySelector('#uv-play').textContent = i ? 'Play marble' : 'UV Magic · Views';
    if (!i) { G.free=null; mode('adaptive'); return; }
    pick.value = String(i);
    G.free = pose(...shots[i-1].slice(1));
  };
  lab.shots = shots;
  lab.flight = flight;
  lab.day = () => Object.assign(G.env,{paused:true,time:lab.hero ? .62 : .44,cloudCover:.15,cloudTarget:.15,rain:0,rainTarget:0,wet:0,storm:0,flash:0});
  lab.fly = () => {
    const rider=window.uvArt && selected>=4 && selected<=6;
    const dial=window.uvField && selected>=7;
    const [from,to]=lab.native?(selected>=6?[6,selected===8?8:7]:[1,selected>1?selected:3]):lab.hero?[1,selected>1?selected:5]:dial?[7,8]:rider?[4,window.uvField && selected===6?6:5]:[1,3];
    lab.visit(from);
    const start = performance.now();
    function tick(now) {
      const t = Math.min(1,(now-start)/6400);
      G.free = flight(t*t*(3-2*t),from-1,to-1);
      if (t<1) motion=requestAnimationFrame(tick);
      else lab.visit(to);
    }
    motion=requestAnimationFrame(tick);
  };
  for (const button of buttons) button.onclick = async ()=>{
    if(button.dataset.mode==='reference'){
      button.disabled=true;button.textContent='Loading…';
      try{await lab.loadReference();}finally{button.disabled=false;button.textContent='4K ref';}
    }
    mode(button.dataset.mode);
  };
  status.querySelector('#uv-fly').onclick = lab.fly;
  status.querySelector('#uv-play').onclick = () => lab.visit(selected ? 0 : first);
  slider.oninput = ()=>mode('split');
  pick.onchange = ()=>lab.visit(Number(pick.value));
  for (const panel of [wipe,status]) {
    for (const event of ['pointerdown','mousedown','touchstart','click']) panel.addEventListener(event,e=>e.stopPropagation());
  }
  addEventListener('keydown',e=>{
    if (!lab.ready || (!selected && !['Digit1','KeyH','KeyV'].includes(e.code)) || e.ctrlKey || e.altKey || e.metaKey || e.target.matches('textarea,input:not([type=range])')) return;
    if (/^[0-9]$/.test(e.key) && Number(e.key)<=shots.length) lab.visit(Number(e.key));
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
      status.hidden=false; lab.visit(first); mode(lab.native?'split':'adaptive'); lab.ready=true;
    },900);
  },100);
}
