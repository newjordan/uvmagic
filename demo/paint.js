// Original vector master art. Paint at the destination density, not from an
// upscaled copy of the body map. All coordinates are local to a UV island.
const ink = '#24292b', chalk = '#f7f4e9', orange = '#ff5815', cool = '#98fbf5';

export function paint(c, key) {
  function box(x, y, w, h, color, r = 0) {
    c.fillStyle = color;
    if (!r) return c.fillRect(x, y, w, h);
    c.beginPath(); c.roundRect(x, y, w, h, r); c.fill();
  }
  function label(text, x, y, size, color = ink, align = 'left', font = 'monospace', weight = 700) {
    c.font = `${weight} ${size}px ${font}`;
    c.textAlign = align; c.fillStyle = color; c.fillText(text, x, y);
  }
  function circle(x, y, radius, color) {
    c.beginPath(); c.arc(x, y, radius, 0, 2 * Math.PI); c.fillStyle = color; c.fill();
  }
  function rivet(x, y) {
    circle(x, y + 3, 14, '#ffffff99'); circle(x, y, 14, '#292e2e');
    circle(x, y, 10, '#6d716d'); box(x - 8, y - 2, 16, 4, '#151919');
  }
  function slots(x, y, w, rows, step = 26) {
    for (let i = 0; i < rows; i++) {
      box(x, y + step*i, w, step * .65, '#ffffff89', 12);
      box(x, y + step*i - 2, w, step * .59, '#181d1e', 12);
    }
  }
  function stripes(y, count, color) {
    c.save(); c.transform(1, 0, -.5, 1, 35, y);
    for (let i = 0; i < count; i++) box(i*50, 0, 26, 65, color);
    c.restore();
  }
  function code(x, y, w, h, color) {
    for (let i = 0; i < w; i += 5) box(x + i, y, (i * 7 % 3) + 1, h, color);
  }
  function cross(x, y, r, color) {
    box(x - r, y - 1, 2*r, 2, color); box(x - 1, y - r, 2, 2*r, color);
  }
  function symbol(x, y, color) {
    c.save(); c.translate(x, y); c.transform(1, 0, -.34, 1, 0, 0);
    for (let i = 0; i < 3; i++) box(i * 66, 0, 46, 105, color, 5);
    c.restore();
  }
  const isOrange = ['ear', 'arm', 'cuff', 'knee', 'pack', 'glove'].includes(key);
  const dark = ['palm', 'wrist', 'sole', 'trim'].includes(key);
  const bg = isOrange ? orange : dark ? '#33393c' : '#efece2';
  box(0, 0, 1000, 1000, bg);
  switch (key) {
    case 'display': {
      const glass = c.createLinearGradient(0, 0, 0, 1000);
      for (const [p, color] of [[0, '#28353c'], [.25, '#101f28'], [.67, '#081115'], [1, '#1c292e']]) {
        glass.addColorStop(p, color);
      }
      box(0, 0, 1000, 1000, glass);
      for (let x = 0; x < 1000; x += 10) box(x, 0, .8, 1000, '#9ecadb15');
      for (let y = 0; y < 1000; y += 20) box(0, y, 1000, 1.5, '#9ecadb15');
      // Phosphor matrix, glow and the etched bezel calibration marks.
      for (const x of [291, 709]) {
        c.save(); c.translate(x, 478); c.scale(.5, 1);
        const glow = c.createRadialGradient(0, 0, 40, 0, 0, 365);
        glow.addColorStop(0, '#56fff970'); glow.addColorStop(1, '#17e9f500');
        box(-400, -400, 800, 800, glow);
        box(-90, -197, 180, 394, '#4bfbff', 90);
        box(-84, -190, 168, 380, '#dbfffa', 84);
        c.beginPath(); c.roundRect(-87, -194, 174, 388, 87); c.clip();
        for (let i = -200; i < 200; i += 8) {
          box(i, -200, 1, 400, '#00a6bf9e'); box(-200, i, 400, 1, '#00a6bf9e');
        }
        c.restore();
      }
      c.save(); c.scale(.5, 1);
      for (const x of [137, 1863]) {
        for (let i = -9; i <= 9; i++) box(x - (i % 3 ? 6 : 13), 500 + i*30, i % 3 ? 12 : 26, 2.5, '#5a8898');
        for (const y of [175, 825]) cross(x, y, 12, '#76c4d1');
      }
      label('OPTICAL SYSTEM   /   UV–07', 1000, 119, 22, '#91c0c7', 'center');
      for (const x of [327, 1577]) for (let j = 0; j < 3; j++) {
        box(x + j*39, 750, 27, 10, '#fd673c', 2);
      }
      for (let i = 0; i < 51; i++) box(650 + i*14, 888, 3, i % 5 ? 6 : 16, '#75b6be');
      label('MEASURE  •  MAP  •  ADAPT', 1000, 866, 16, cool, 'center');
      c.restore();
      const gloss = c.createLinearGradient(0, 0, 100, 490);
      gloss.addColorStop(0, '#ffffff4d'); gloss.addColorStop(1, '#c6e9ff00');
      c.beginPath(); c.moveTo(0, 0); c.lineTo(790, 0); c.quadraticCurveTo(270, 125, 0, 570); c.fillStyle = gloss; c.fill();
      return;
    }
    case 'brow':
      label('UV   /   07', 500, 91, 26, ink, 'center');
      box(80, 856, 840, 2, '#8f928e');
      for (const x of [108, 892]) {
        rivet(x, 124); rivet(x, 874);
        for (let i = 0; i < 5; i++) box(x - 40 + i * 17, 764, 9, 41, ink, 5);
      }
      label('SURVEY UNIT', 500, 947, 16, ink, 'center');
      break;
    case 'helmet':
      box(0, 696, 1000, 70, orange); slots(294, 252, 412, 5, 36);
      label('07', 500, 645, 192, ink, 'center', 'sans-serif', 900);
      for (let i = 0; i < 11; i++) box(401 + i*18, 861, 8, 39, ink, 4);
      break;
    case 'dome':
      box(655, 0, 129, 1000, orange); box(802, 0, 18, 1000, orange);
      label('07', 183, 756, 141, ink, 'left', 'sans-serif', 900);
      label('MAPPING  /  DIVISION', 191, 798, 17); code(192, 814, 201, 34, ink);
      for (const x of [260, 420]) slots(x, 196, 116, 6, 24);
      break;
    case 'ear':
      circle(500, 500, 396, ink); circle(500, 500, 390, orange);
      circle(500, 500, 318, chalk); circle(500, 500, 279, ink);
      for (let i = 0; i < 60; i++) {
        c.save(); c.translate(500, 500); c.rotate(i*Math.PI/30);
        box(-3, 339, 6, i % 5 ? 14 : 36, ink); c.restore();
      }
      symbol(432, 447, chalk);
      break;
    case 'chest':
      box(0, 0, 1000, 174, ink); box(0, 174, 1000, 16, orange);
      label('07', 468, 614, 358, ink, 'center', 'sans-serif', 950);
      label('U V    /    S U R V E Y', 461, 684, 24, ink, 'center');
      box(0, 781, 1000, 92, orange); box(0, 888, 1000, 14, orange);
      for (const x of [93, 906]) for (const y of [255, 722]) rivet(x, y);
      box(735, 330, 57, 208, ink, 12);
      for (let i = 0; i < 5; i++) box(745, 350 + 36*i, 37, 23, i < 2 ? '#495052' : cool, 4);
      break;
    case 'side': case 'shell':
      box(0, 714, 1000, 6, '#999c97'); box(0, 738, 1000, 74, orange);
      for (const x of [276, 543]) slots(x, 230, 181, 4, 34);
      code(310, 561, 378, 37, ink); label('UV–071692', 500, 644, 34, ink, 'center');
      break;
    case 'pack':
      box(130, 122, 740, 756, ink, 89); slots(233, 219, 534, 7, 36);
      label('CAUTION', 500, 645, 74, chalk, 'center');
      code(344, 705, 312, 46, chalk); stripes(910, 21, ink);
      break;
    case 'shoulder':
      box(0, 629, 1000, 174, orange); box(0, 821, 1000, 40, orange);
      symbol(433, 325, ink); label('UV MAGIC', 500, 513, 39, ink, 'center');
      break;
    case 'glove':
      box(0, 0, 1000, 144, ink); box(0, 164, 1000, 8, ink);
      for (const x of [103, 897]) for (const y of [258, 877]) rivet(x, y);
      box(205, 266, 590, 459, chalk, 47);
      label('07', 497, 566, 299, ink, 'center', 'sans-serif', 900);
      label('P R E C I S I O N    /    0 1', 500, 609, 15, ink, 'center');
      code(326, 631, 351, 44, ink);
      label('DEXTERITY MODULE   •   UV MAGIC', 500, 818, 18, ink, 'center');
      for (let i = 0; i < 61; i++) box(202 + i*10, 862, 3, i % 5 ? 8 : 25, ink);
      break;
    case 'cuff': case 'arm':
      box(0, 0, 1000, 125, ink); box(0, 684, 1000, 105, chalk);
      box(0, 810, 1000, 25, chalk);
      if (key === 'arm') stripes(355, 21, ink);
      else {
        symbol(431, 314, chalk); label('G R I P   /   S Y S T E M', 500, 513, 19, ink, 'center');
        code(343, 534, 312, 36, ink);
      }
      break;
    case 'thigh': case 'shin':
      for (const x of [85, 915]) box(x, 0, 9, 1000, '#828680');
      slots(351, 261, 298, 4, 36);
      label('UV   07', 500, 646, 46, ink, 'center');
      box(0, 786, 1000, 63, key === 'thigh' ? ink : orange);
      break;
    case 'boot':
      box(0, 733, 1000, 35, ink); box(0, 782, 1000, 250, orange);
      for (const x of [160, 840]) rivet(x, 590);
      label('S U R V E Y', 500, 591, 38, ink, 'center');
      break;
    case 'knee':
      slots(226, 355, 548, 3, 73); break;
    default:
      for (let i = 0; i < 1000; i += 52) box(0, i, 1000, 14, '#191e21');
      for (const x of [85, 895]) box(x, 0, 20, 1000, '#464848');
  }
  // Baked edge shading and a deterministic, slightly worn finish.
  for (let i = 0; i < 4; i++) {
    const grad = c.createLinearGradient(0, 0, 0, 178);
    grad.addColorStop(0, '#251c1529'); grad.addColorStop(1, '#251c1500');
    box(0, 0, 1000, 178, grad);
    c.translate(1000, 0); c.rotate(Math.PI / 2);
  }
  let seed = key.charCodeAt(0);
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 990; i++) {
    box(rand() * 1000, rand() * 1000, rand()*6, 1.75, i % 2 ? '#30281d25' : '#ffffff37');
  }
}
