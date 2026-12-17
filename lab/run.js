import { prepare } from './snapshot.js';
import { serve } from './server.js';
import { integrate } from './adapter.js';

const field = process.argv.includes('--baked') ? 'baked' : process.argv.includes('--oak') ? 'oak' : process.argv.includes('--field');
const artwork = field || process.argv.includes('--art');
// Reuse the pinned offline snapshot for the isolated bake profile.
if (field !== 'baked') prepare();
const server = await serve(html=>integrate(html,field),Number(process.env.UV_PORT || (field==='baked' ? 7478 : field==='oak' ? 7477 : field ? 7476 : artwork ? 7474 : 7471)),artwork,field);
console.log(`Private Wanderglass lab: ${server.url}`);
