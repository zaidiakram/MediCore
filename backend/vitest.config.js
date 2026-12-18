import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./tests/setup.js'],
    fileParallelism: false, // test files share one database, so run them one by one
  },
});