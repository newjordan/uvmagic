import { installCamera, shots } from '../camera.js';

shots.splice(0, shots.length,
  ['White Oak',[38,27,965],[70.85,30.55,976.15],.84],
  ['Horse',[66.7,32.9,972.95],[70.61,32.72,973.56],.76],
  ['Knight',[67.6,33.75,975.25],[70.64,33.54,976.49],.54],
  ['Eye',[68.2,32.89,972.85],[70.68,32.77,973.08],.39],
  ['Visor',[69,33.44,976.01],[70.58,33.54,976.45],.43],
  ['Gate of Dawn',[-41,46,932],[73,40,928],.86],
  ['Sunrise',[45,65,927],[62,64,928],.59],
  ['Pier',[52,24,948],[63,24,948],.7],
  ['Solstice Dial',[1185.7,24.18,835.85],[1187.5,21.9,833.95],.61],
  ['Orrery · globe',[27,27,1023],[24.5,26,1016],.39],
  ['Orrery · base',[21,22,1008],[24.5,21.9,1016],.5],
  ['Meridian · crown',[1236,165,-822],[1243,165.2,-814.89],.42],
  ['Meridian · threshold',[1237,158.2,-820],[1243,158,-814.89],.49],
  ['Prism Garden',[-4,42.1,607.4],[-6.3,41.6,602.93],.49]);
const lab = {
  native: true,
  setMode(mode, fraction) {
    this.mode = mode;
    G.settings.adaptiveUV = Number(mode !== 'native');
    G.settings.adaptiveUVSplit = mode === 'split' ? fraction : 0;
  },
};
installCamera(lab);
window.uvReview = lab;
