import { readFileSync, writeFileSync } from 'node:fs';
import { zipSync } from 'fflate';

// The source download is a standalone project, even on an artist's machine.
// New files are not distributable until explicitly reviewed and added here.
const files = [
  'LICENSE', 'README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'docs/preview.jpg',
  'docs/uvmagic.gif', 'docs/uv-culling.md', 'docs/culling.jpg', 'docs/culling-game.jpg',
  ...['memory', 'distance', 'gpu'].flatMap(name => ['light', 'dark'].map(mode => `docs/plots/${name}-${mode}.svg`)),
  'docs/plots/wanderglass.json', 'docs/plots/plot.js', 'docs/plots/measure.js', 'docs/plots/probe.js',
  'package.json', 'package-lock.json', '.gitignore', 'index.html', 'vite.config.js',
  'src/environment.js', 'src/feedback.js', 'src/selector.js', 'src/shaders.js', 'src/surfaces.js', 'src/three.js',
  'demo/atlases.js', 'demo/icons.js', 'demo/main.js', 'demo/mark.svg', 'demo/paint.js',
  'demo/robot.js', 'demo/studio.js', 'demo/theme.css', 'scripts/archive.js',
  'test/browser.js', 'test/environment.test.js', 'test/fixture.js', 'test/selector.test.js', 'test/three.test.js',
];
export function sourceZip() {
  return zipSync(Object.fromEntries(files.map(file => [`uvmagic/${file}`, readFileSync(file)])));
}
if (process.argv[1]?.endsWith('archive.js')) writeFileSync('uvmagic.zip', sourceZip());
