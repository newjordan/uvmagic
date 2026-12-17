import { defineConfig } from 'vite';
import { existsSync, readFileSync } from 'node:fs';
import { sourceZip } from './scripts/archive.js';

export default defineConfig(({ command, mode }) => {
  // The optional private study is never an entry point for a static build.
  const rider = command === 'serve' && mode === 'rider';
  if (rider && !existsSync('rider/art/white-oak.glb')) throw Error('Missing private rider/art/white-oak.glb');
  const deny = ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/.angel/**', '**/.studio/**', '**/artifacts/**', '**/lab/**', '**/film/**'];
  if (!rider) deny.push('**/rider/**');
  return {
    base: './',
    publicDir: false,
    server: { host: '127.0.0.1', fs: { deny } },
    build: {
      rollupOptions: {
        output: {
          // Cache Three's math and scene graph separately from demo changes.
          manualChunks(id) {
            if (id.endsWith('/three/build/three.core.js')) return 'three-core';
            if (id.endsWith('/three/build/three.module.js')) return 'three-renderer';
          },
        },
      },
    },
    plugins: [{
      name: 'download-source',
      transformIndexHtml(html, ctx) {
        if (!rider || ctx.path !== '/index.html') return html;
        return html.replace('<button class="text" id="about"', '<a class="text study" href="./rider/">White Oak</a><button class="text" id="about"');
      },
      configureServer(server) {
        server.middlewares.use('/uvmagic.zip', (_req, res) => {
          res.setHeader('Content-Type', 'application/zip');
          res.end(sourceZip());
        });
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'uvmagic.zip', source: sourceZip() });
        for (const dep of ['three', '@fontsource-variable/inter']) {
          this.emitFile({ type: 'asset', fileName: `licenses/${dep.split('/').pop()}.txt`, source: readFileSync(`node_modules/${dep}/LICENSE`) });
        }
      },
    }],
  };
});
