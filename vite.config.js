import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { sourceZip } from './scripts/archive.js';

export default defineConfig({
  base: './',
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/artifacts/**', '**/lab/**'] } },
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
});
