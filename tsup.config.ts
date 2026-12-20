import { defineConfig } from 'tsup';

export default defineConfig({
  // index — публичный вход; api/utils собираются отдельными файлами для
  // живого смоука: exports map их наружу не отдаёт, так что API пакета это не
  // расширяет, а `dist/index.js` остаётся единственной точкой входа для юзера.
  // contracts — отдельный subpath: он тянет peer-пакет, поэтому в бандл ядра
  // он не попадает и в dist/index.js не импортируется.
  entry: ['src/index.ts', 'src/contracts/index.ts', 'src/api/*.ts', 'src/utils/*.ts'],
  format: ['esm', 'cjs'],
  dts: { entry: ['src/index.ts', 'src/contracts/index.ts'] },
  // peer живёт отдельным пакетом у пользователя, а не внутри нашего dist
  external: ['@bejiihiu/design-contracts'],
  sourcemap: true,
  // engines требуют node >= 22.18, так что и esbuild незачем целиться в 18
  target: 'node22',
  platform: 'node',
  clean: true,
  splitting: false,
  treeshake: true,
});
