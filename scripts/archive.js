import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { zipSync } from 'fflate';

// Explicit allow-list: never ship .git, local configuration or arbitrary files.
export function sourceZip() {
  const files = ['LICENSE', 'README.md', 'docs/preview.jpg', 'package.json', 'package-lock.json', '.gitignore', 'index.html', 'vite.config.js'];
  for (const dir of ['src', 'demo', 'scripts', 'test']) {
    for (const name of readdirSync(dir)) if (/\.(js|css|svg)$/.test(name)) files.push(`${dir}/${name}`);
  }
  return zipSync(Object.fromEntries(files.map(file => [`uvmagic/${file}`, readFileSync(file)])));
}
if (process.argv[1]?.endsWith('archive.js')) writeFileSync('uvmagic.zip', sourceZip());
