import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    passWithNoTests: true,
    // компиляционные тесты публичного API: tsc по tests/types.test-d.ts
    typecheck: {
      include: ['tests/types.test-d.ts'],
      tsconfig: './tsconfig.json',
    },
  },
});
