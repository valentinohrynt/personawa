import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@persona/shared': path.resolve(__dirname, 'packages/shared/src/index.ts'),
      '@persona/config': path.resolve(__dirname, 'packages/config/src/index.ts'),
      '@persona/database': path.resolve(__dirname, 'packages/database/src/index.ts'),
      '@persona/gowa': path.resolve(__dirname, 'packages/gowa/src/index.ts'),
      '@persona/ai': path.resolve(__dirname, 'packages/ai/src/index.ts'),
      '@persona/memory': path.resolve(__dirname, 'packages/memory/src/index.ts'),
    },
  },
  test: {
    include: [
      'tests/unit/**/*.test.ts',
      'tests/regression/**/*.test.ts',
      'tests/integration/**/*.test.ts',
    ],
    environment: 'node',
  },
});
