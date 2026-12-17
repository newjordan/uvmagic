// Draws the plots in docs/ from wanderglass.json, for light and dark pages: node docs/plots/plot.js
import { readFileSync, writeFileSync } from 'node:fs';
const here = new URL('.', import.meta.url), data = JSON.parse(readFileSync(new URL('wanderglass.json', here)));
const themes = {
  light: { page: '#ffffff', ink: '#191919', soft: '#666666', grid: '#e4e4e4', axis: '#b5b5b5', culled: '#257de0', ordinary: '#f47230' },
  dark: { page: '#191919', ink: '#efefef', soft: '#9c9c9c', grid: '#303030', axis: '#5a5a5a', culled: '#338ced', ordinary: '#e76624' },
};
const people = [['guardian', 'Winged Monster', 'limestone'], ['arrowmaker', 'Old Arrow Maker', 'marble'], ['waterston', 'Helen Waterston', 'marble']];
const names = { ordinary: 'Ordinary sheet', culled: 'UV culling' };
const W = 960;

function canvas(t, height, title, subtitle, notes) {
  const out = [];
  const add = s => out.push(s);
  const text = (x, y, s, { size = 13, fill = t.soft, anchor = 'start', weight = 400, turn = '' } = {}) =>
    add(`<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" font-weight="${weight}"${turn && ` transform="rotate(-90 ${x} ${y})"`}>${s}</text>`);
  const line = (x1, y1, x2, y2, stroke, width = 1) => add(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${width}"/>`);
  const dot = (x, y, key) => key === 'culled'
    ? add(`<circle cx="${x}" cy="${y}" r="5" fill="${t.culled}" stroke="${t.page}" stroke-width="2"/>`)
    : add(`<rect x="${x-4.5}" y="${y-4.5}" width="9" height="9" fill="${t.ordinary}" stroke="${t.page}" stroke-width="2"/>`);
  const path = (points, key) => {
    add(`<polyline points="${points.map(p => p.map(v => v.toFixed(1)).join()).join(' ')}" fill="none" stroke="${t[key]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
    for (const [x, y] of points) dot(+x.toFixed(1), +y.toFixed(1), key);
  };
  text(24, 36, title, { size: 20, fill: t.ink, weight: 600 });
  text(24, 60, subtitle, { size: 14 });
  let x = 24;
  for (const key of ['ordinary', 'culled']) {
    line(x, 85, x+24, 85, t[key], 2); dot(x+12, 85, key);
    text(x+32, 90, names[key], { size: 14, fill: t.ink }); x += 160;
  }
  notes.forEach((s, i) => text(24, height-14-18*(notes.length-1-i), s, { size: 12 }));
  return { text, line, dot, path, add, svg: () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${height}" width="${W}" height="${height}" role="img" aria-label="${title}. ${subtitle}" font-family="system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"><rect width="${W}" height="${height}" rx="8" fill="${t.page}"/>\n${out.join('\n')}\n</svg>\n` };
}
const tops = { guardian: [15, 5], arrowmaker: [3, 1], waterston: [1.5, .5] };
const panel = (c, t, { x, y, w, h, ticks, at, top, step, label }) => {
  const Y = v => y + h - v/top*h;
  for (let v = 0; v <= top+1e-9; v += step) { c.line(x, Y(v), x+w, Y(v), v ? t.grid : t.axis); c.text(x-8, Y(v)+4, +v.toFixed(2), { anchor: 'end', size: 12 }); }
  for (const [v, s] of ticks) { c.line(at(v), y+h, at(v), y+h+4, t.axis); c.text(at(v), y+h+19, s, { anchor: 'middle', size: 12 }); }
  if (label) c.text(x-42, y+h/2, label, { anchor: 'middle', turn: true, size: 12 });
  return Y;
};
// A layer is RGBA8 color and relief, each with a full mip chain.
const megabytes = side => side*side*4*4/3*2/2**20;

function memory(t) {
  const c = canvas(t, 440, 'The same closeup error from half the texture memory', 'Image error in a closeup against loaded texture memory. Lower and further left is better.',
    ['Points are 512, 1K and 2K sheets. Memory includes the ordinary sheet culling keeps as a fallback. Past 1K, one ordinary 2K sheet suits the marbles better.', 'Error: RMS over the sculpture’s pixels against an ordinary 4K sheet, in 8-bit levels. Vertical scales differ between sculptures.']);
  people.forEach(([id, name, stone], i) => {
    const x = 76+i*300, y = 146, w = 220, h = 190, e = data.error.find(e => e.sculpture === id && e.distance === .3);
    const at = v => x + (Math.log2(v)-1)/(7-1)*w, [top, step] = tops[id];
    c.text(x, y-18, `${name}, ${stone}`, { fill: t.ink, weight: 600, size: 14 });
    const Y = panel(c, t, { x, y, w, h, at, top, step, ticks: [2, 8, 32, 128].map(v => [v, `${v} MB`]), label: i ? '' : 'Error, 8-bit levels' });
    const points = (o, n) => [512, 1024, 2048].map(s => [at(megabytes(s)*n), Y(o[s])]);
    c.path(points(e.ordinary, 1), 'ordinary'); c.path(points(e.culled, 2), 'culled');
  });
  return c.svg();
}
function distance(t) {
  const c = canvas(t, 640, 'The gain is in closeups, and fades with distance', 'Image error as the camera backs away, with both methods on sheets of the same size. Lower is better.',
    ['Distance from the face in statue heights. Error: RMS over the sculpture’s pixels against an ordinary 4K sheet, in 8-bit levels.', 'Vertical scales differ between sculptures. Each point uses the layout the probe picked there; where it picked the ordinary sheet, the two meet.']);
  [512, 1024].forEach((side, row) => people.forEach(([id, name], i) => {
    const x = 76+i*300, y = 146+row*228, w = 220, h = 160, es = data.error.filter(e => e.sculpture === id), [top, step] = tops[id];
    const at = v => x + Math.log(v/.3)/Math.log(2.8/.3)*w;
    c.text(x, y-18, `${name}, ${side === 512 ? '512' : '1K'} sheets`, { fill: t.ink, weight: 600, size: 14 });
    const Y = panel(c, t, { x, y, w, h, at, top, step, ticks: [.3, .55, 1, 2, 2.8].map(v => [v, `${v}`]), label: i ? '' : 'Error, 8-bit levels' });
    for (const key of ['ordinary', 'culled']) c.path(es.map(e => [at(e.distance), Y(e[key][side])]), key);
  }));
  return c.svg();
}
function gpu(t) {
  const c = canvas(t, 396, 'No extra drawing time', 'GPU time to draw the sculptures, per frame. Marks are medians, bars cover the middle half of frames.',
    [`RTX 3090 at 1080p, ${Math.min(...data.gpu.flatMap(g => [g.on.n, g.off.n])).toLocaleString('en')} frames or more per mark, on and off in alternating blocks. A 60 fps frame is 16.7 ms.`,
      'The probe is extra and not shown: about 0.04 to 0.09 ms, 8 times a second, with runs of 1 to 8 ms while other programs shared the GPU.']);
  const x = 210, y = 112, w = 690, h = 196, at = v => x+v/.5*w;
  for (let v = 0; v <= 5; v++) { c.line(at(v/10), y, at(v/10), y+h, v ? t.grid : t.axis); c.text(at(v/10), y+h+19, `${v/10} ms`, { anchor: 'middle', size: 12 }); }
  const label = { 'Whole court': 'All three, wide', guardian: 'Winged Monster', arrowmaker: 'Old Arrow Maker', waterston: 'Helen Waterston' };
  data.gpu.forEach((g, i) => {
    const cy = y+26+i*48;
    c.text(x-14, cy+5, label[g.view] + (i ? ', close' : ''), { anchor: 'end', fill: t.ink });
    for (const [key, s, dy] of [['ordinary', g.off, -8], ['culled', g.on, 8]]) {
      c.line(at(s.q1), cy+dy, at(s.q3), cy+dy, t[key], 2); c.dot(at(s.median), cy+dy, key);
      c.text(at(s.q3)+12, cy+dy+4, s.median.toFixed(2), { size: 12 });
    }
  });
  return c.svg();
}
for (const [mode, t] of Object.entries(themes)) for (const [name, draw] of Object.entries({ memory, distance, gpu })) writeFileSync(new URL(`${name}-${mode}.svg`, here), draw(t));
