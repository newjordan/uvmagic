// Make a read-only-input snapshot. No saves, history, relay, backups or tools.
import { mkdirSync, readFileSync, copyFileSync, existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';

export const storage = resolve('artifacts/wg');
export const revision = data => createHash('sha256').update(data).digest('hex');
export function prepare(directory = process.env.WG_DIST || join(homedir(), 'wanderglass/dist')) {
  mkdirSync(storage, {recursive:true, mode:0o700});
  const html = readFileSync(join(directory,'index.html'),'utf8');
  const assets = new Set(html.match(/[\w-]+\.[a-f\d]{10}\.bin/g));
  if (!html.includes('<title>Wanderglass</title>') || !assets.size) throw Error('Expected a Wanderglass dist folder');
  for (const file of assets) {
    const dst = join(storage,file);
    if (!existsSync(dst)) copyFileSync(join(directory,file),dst);
  }
  if (existsSync(join(directory,'audio'))) {
    mkdirSync(join(storage,'audio'),{recursive:true});
    for (const file of readdirSync(join(directory,'audio'))) {
      if (!/^(manifest\.json|[\w-]+\.mp3)$/.test(file)) continue;
      if (!existsSync(join(storage,'audio',file))) copyFileSync(join(directory,'audio',file),join(storage,'audio',file));
    }
  }
  copyFileSync(join(directory,'index.html'),join(storage,'original.html'));
  console.log(`Snapshot ${revision(html).slice(0,12)} · ${assets.size} asset packs`);
}
