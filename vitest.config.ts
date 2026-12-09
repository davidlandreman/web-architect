import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@web-architect/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
      '@web-architect/catalog': path.resolve(__dirname, 'packages/catalog/src/index.ts'),
      '@web-architect/llm': path.resolve(__dirname, 'packages/llm/src/index.ts'),
      '@web-architect/webnite-adapter': path.resolve(__dirname, 'packages/webnite-adapter/src/index.ts'),
    },
  },
  test: {
    include: ['packages/**/tests/**/*.test.ts'],
    environment: 'node',
  },
});
