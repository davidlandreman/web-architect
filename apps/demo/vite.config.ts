import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    dedupe: ['three'],
    alias: {
      '@web-architect/core': path.resolve(__dirname, '../../packages/core/src/index.ts'),
      '@web-architect/catalog': path.resolve(__dirname, '../../packages/catalog/src/index.ts'),
      '@web-architect/llm': path.resolve(__dirname, '../../packages/llm/src/index.ts'),
      '@web-architect/webnite-adapter': path.resolve(__dirname, '../../packages/webnite-adapter/src/index.ts'),
    },
  },
  server: {
    port: 5174,
    fs: {
      allow: [path.resolve(__dirname, '../../..')],
    },
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  optimizeDeps: {
    exclude: ['meshoptimizer'],
  },
  build: {
    target: 'esnext',
  },
});
