import { defineConfig } from 'vitest/config';

// One file at a time: with TEST_DATABASE_URL all files share one real database.
export default defineConfig({ test: { testTimeout: 60_000, hookTimeout: 90_000, fileParallelism: false } });
