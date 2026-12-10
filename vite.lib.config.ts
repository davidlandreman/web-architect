import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  publicDir: false,
  resolve: {
    alias: {
      '@web-architect/core': resolve(__dirname, 'packages/core/src/index.ts'),
      '@web-architect/catalog': resolve(__dirname, 'packages/catalog/src/registry.ts'),
      '@web-architect/webnite-adapter': resolve(__dirname, 'packages/webnite-adapter/src/index.ts'),
    },
  },
  build: {
    target: 'esnext',
    outDir: 'dist/lib',
    lib: {
      entry: {
        'web-architect': resolve(__dirname, 'src/lib/index.ts'),
      },
      formats: ['es'],
    },
    rollupOptions: {
      external: (id) =>
        id === 'three' ||
        id.startsWith('three/') ||
        id === 'webnite' ||
        id.startsWith('webnite/') ||
        id === 'zod' ||
        id === '@gltf-transform/core' ||
        id.includes('/glb/glbLoader'),
    },
  },
});
