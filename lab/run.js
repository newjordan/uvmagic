import { prepare } from './snapshot.js';
import { serve } from './server.js';
import { integrate } from './adapter.js';

prepare();
const server = await serve(integrate,Number(process.env.UV_PORT || 7471));
console.log(`Private Wanderglass lab: ${server.url}`);
