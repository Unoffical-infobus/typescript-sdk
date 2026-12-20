import { defineConfig } from 'tsup';

export default defineConfig({
  // index — публичный вход; api/utils собираются отдельными файлами для
  // живого смоука: exports map их наружу не отдаёт, так что API пакета это не
  // расширяет, а `dist/index.js` остаётся единственной точкой входа для юзера
  entry: ['src/index.ts', 'src/api/*.ts', 'src/utils/*.ts'],
  format: ['esm', 'cjs'],
  dts: { entry: 'src/index.ts' },
  sourcemap: true,
  target: 'node18',
  platform: 'node',
  clean: true,
  splitting: false,
  treeshake: true,
});
