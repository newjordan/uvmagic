import './theme.css';
import { AdaptiveUV } from '../src/three.js';
import { bake, layouts, rect } from './atlases.js';
import { icon } from './icons.js';
import { studio } from './studio.js';

const $ = id => document.getElementById(id);
const shots = [...document.querySelectorAll('[data-shot]')];
const press = (el, value) => el.setAttribute('aria-pressed', String(value));
document.querySelectorAll('[data-i]').forEach(el => { el.innerHTML = icon(el.dataset.i); });
$('about').onclick = $('scoresHelp').onclick = () => $('info').showModal();
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.onclick = e => {
    const { x, y, right, bottom } = dialog.getBoundingClientRect();
    if (e.target !== dialog) return;
    if (e.clientX < x || e.clientX > right || e.clientY < y || e.clientY > bottom) dialog.close();
  };
}

function start() {
  const uv = new AdaptiveUV({ layouts: bake(), sampleHz: 10, baseBias: .034, margin: .014, releaseUnused: true });
  const stage = studio($('view'), uv);
  const scores = layouts.map((layout, i) => {
    const el = document.createElement('div');
    el.className = 'score';
    el.innerHTML = `${icon(['body','head','hand'][i])}<span>${layout.name}</span><div><b></b></div><output></output>`;
    $('scores').append(el);
    return el;
  });
  const regions = ['Head', 'Body', 'Hands'].map((name, i) => {
    const color = ['#252a2e', '#ff6326', '#aeb4b7'][i];
    const bar = document.createElement('b');
    bar.style.background = color;
    $('distribution').append(bar);
    const el = document.createElement('div');
    el.className = 'share';
    el.innerHTML = `<b style="background:${color}"></b>${name}<output></output>`;
    $('shares').append(el);
    return { name, bar, value: el.lastChild };
  });

  let wire = false;
  function drawAtlas() {
    const index = uv.selector.to;
    const layout = layouts[index];
    for (const canvas of [$('atlas'), $('detail')]) {
      if (canvas === $('detail') && !$('inspect').open) continue;
      const ctx = canvas.getContext('2d');
      const scale = canvas.width / 2048;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.drawImage(layout.texture.image, 0, 0);
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#242729';
      for (const chart of Object.values(layout.charts)) ctx.strokeRect(...rect(chart));
      if (wire) {
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#00e4ffaf';
        ctx.beginPath();
        for (const mesh of uv.entries.keys()) {
          const coords = mesh.geometry.attributes[`uv${index || ''}`];
          for (let i = 0; i < coords.count; i += 3) {
            ctx.moveTo(coords.getX(i)*2048, (1-coords.getY(i))*2048);
            ctx.lineTo(coords.getX(i+1)*2048, (1-coords.getY(i+1))*2048);
            ctx.lineTo(coords.getX(i+2)*2048, (1-coords.getY(i+2))*2048);
            ctx.closePath();
          }
        }
        ctx.stroke();
      }
    }
    $('active').textContent = layout.name;
    $('detailTitle').textContent = `${layout.name} · 2K`;
    $('rightLabel').textContent = `${$('pin').value === 'auto' ? 'Auto' : 'Locked'} · ${layout.name}`;
  }
  $('wire').onclick = $('showUV').onclick = () => {
    wire = !wire;
    for (const id of ['wire', 'showUV']) press($(id), wire);
    drawAtlas();
  };
  $('expand').onclick = () => { $('inspect').showModal(); drawAtlas(); };
  $('save').onclick = () => {
    const layout = layouts[uv.selector.to];
    $('save').href = layout.texture.image.toDataURL('image/png');
    $('save').download = `uvmagic-${layout.name.toLowerCase().replace(' ', '-')}-2048.png`;
  };
  $('pin').onchange = e => {
    uv.pin(e.target.value === 'auto' ? null : Number(e.target.value));
    drawAtlas();
  };
  function compare(on) {
    press($('compare'), on); press($('adaptive'), !on);
    $('split').hidden = !on;
    uv.compare = on ? $('wipe').value / 100 : 0;
    $('split').style.setProperty('--split', `${$('wipe').value}%`);
  }
  $('compare').onclick = () => compare(true);
  $('adaptive').onclick = () => compare(false);
  $('wipe').oninput = () => compare(true);

  let shot = 0, playing = false, timer = 0;
  function play(on) {
    playing = on;
    timer = 0;
    $('play').innerHTML = icon(on ? 'pause' : 'play');
    const title = `${on ? 'Pause' : 'Play'} camera tour`;
    $('play').setAttribute('aria-label', title);
    $('play').title = `${title} (Space)`;
  }
  function select(index) {
    shot = index;
    if (index !== null) stage.travel(index);
    shots.forEach((el, i) => press(el, index === i));
  }
  function changeShot(index) { play(false); select(index); }
  shots.forEach((el, i) => { el.onclick = () => changeShot(i); });
  $('play').onclick = () => {
    play(!playing);
    if (playing) select(shot === null ? 0 : (shot + 1) % 3);
  };
  stage.controls.addEventListener('start', () => changeShot(null));
  $('minus').onclick = () => { changeShot(null); stage.zoom(1.22); };
  $('plus').onclick = () => { changeShot(null); stage.zoom(1/1.22); };
  $('reset').onclick = () => changeShot(0);
  document.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target.matches('select,input') || document.querySelector('dialog[open]')) return;
    if (['1','2','3'].includes(e.key)) changeShot(Number(e.key)-1);
    if (e.code === 'Space' && !e.target.matches('button,a')) { e.preventDefault(); $('play').click(); }
    if (e.key.toLowerCase() === 'r') $('reset').click();
    if (e.key === '-' || e.key === '+') $(e.key === '-' ? 'minus' : 'plus').click();
  });
  let last = performance.now(), previous, lastIndex;
  function frame(now) {
    const dt = Math.max(0, Math.min((now - last) / 1000, .25));
    last = now;
    if (!document.querySelector('dialog[open]')) {
      if (playing && (timer += dt) >= 4) { timer = 0; select((shot + 1) % 3); }
      const report = stage.frame(dt);
      const index = uv.selector.to;
      if (report && (report !== previous || index !== lastIndex)) {
        if (index !== lastIndex) drawAtlas();
        scores.forEach((el, i) => {
          const pct = `${Math.round(100 * report.scores[i])}%`;
          el.classList.toggle('active', i === index);
          el.querySelector('b').style.width = pct;
          el.lastChild.value = pct;
        });
        let sum = 0;
        for (const { name, bar, value } of regions) {
          const share = report.regions.find(r => r.name === name).share * 100;
          bar.style.width = `${share}%`;
          value.value = `${Math.round(sum + share) - Math.round(sum)}%`;
          sum += share;
        }
        previous = report;
        lastIndex = index;
        $('loading').hidden = true;
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
try { start(); } catch (e) {
  $('loading').textContent = 'Cannot start the 3D preview. Use a browser with WebGL 2 enabled.';
  throw e;
}
