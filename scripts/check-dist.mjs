#!/usr/bin/env node
/* global console, process */
/**
 * Гард сборки: в ядре пакета не должно быть Node-only API.
 *
 * Пакет обещает работать в браузере, Deno, Bun и Workers, где нет ни `process`,
 * ни `Buffer`, ни `node:*`. TypeScript такое не ловит: импорт встроенного
 * модуля — валидный код, просто не для всех рантаймов. Поэтому после сборки
 * читаем `dist` и ищем привязку к Node текстом.
 *
 *     node scripts/check-dist.mjs
 *
 * `dist/contracts/*` не проверяется: там `require('@bejiihiu/design-contracts')`
 * — легальный импорт peer-пакета, а не встроенного модуля.
 *
 * Коды выхода: 0 — чисто, 1 — найдено Node-only API или сборка неполная,
 * 2 — каталога `dist` нет (сначала `npm run build`).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Корень репозитория: относительно него печатаются пути. */
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Точки входа, без которых проверять нечего: сборка неполная. */
export const ENTRY_POINTS = [
  'dist/index.js',
  'dist/index.cjs',
  'dist/index.d.ts',
  'dist/index.d.cts',
];

/**
 * Что в бандле ядра означало бы привязку к Node. Список намеренно короткий:
 * проверяем то, что действительно ломает чужой рантайм, а не любое упоминание
 * слова.
 */
export const NODE_ONLY = [
  { label: 'импорт node:*', re: /\bnode:[a-z]/ },
  {
    label: 'require встроенного модуля',
    re: /require\(\s*['"](?:assert|async_hooks|buffer|child_process|cluster|crypto|dgram|dns|events|fs|http|https|module|net|os|path|perf_hooks|process|querystring|readline|stream|string_decoder|timers|tls|tty|url|util|v8|vm|worker_threads|zlib)['"]\s*\)/,
  },
  { label: 'process', re: /\bprocess\./ },
  { label: 'Buffer', re: /\bBuffer\b/ },
];

/**
 * Ищет Node-only API построчно.
 *
 * @param text содержимое файла
 * @param file путь для отчёта
 * @returns найденные строки: файл, номер строки, что именно нашли, кусок текста
 */
export function scanText(text, file = '') {
  const hits = [];

  text.split('\n').forEach((line, index) => {
    for (const { label, re } of NODE_ONLY) {
      if (re.test(line)) {
        hits.push({ file, line: index + 1, label, snippet: line.trim().slice(0, 120) });
        break; // одной причины на строку хватает
      }
    }
  });

  return hits;
}

/**
 * Собирает файлы сборки: `.js`, `.cjs`, `.d.ts`, `.d.cts`. Подкаталог
 * `contracts` пропускается — там peer-require легален.
 *
 * @param distDir каталог сборки
 * @returns пути относительно корня репозитория, через `/`
 */
export function collectFiles(distDir = join(root, 'dist')) {
  const files = [];

  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'contracts') walk(path);
        continue;
      }
      if (/\.(?:js|cjs|d\.ts|d\.cts)$/.test(entry.name)) {
        files.push(relative(root, path).split(sep).join('/'));
      }
    }
  };

  walk(distDir);
  return files.sort();
}

/** main возвращает код выхода: тестам так проще, чем ловить process.exit. */
function main() {
  let files;
  try {
    files = collectFiles();
  } catch {
    console.error('Нет каталога dist.');
    console.error('Сначала соберите пакет: npm run build');
    return 2;
  }

  const missing = ENTRY_POINTS.filter((path) => !files.includes(path));
  if (missing.length > 0) {
    console.error(`Сборка неполная, нет файлов: ${missing.join(', ')}`);
    return 1;
  }

  const hits = files.flatMap((file) => scanText(readFileSync(join(root, file), 'utf8'), file));

  if (hits.length > 0) {
    console.error(`Node-only API в сборке (${hits.length}):`);
    for (const hit of hits) {
      console.error(`  ${hit.file}:${hit.line}  ${hit.label}  ${hit.snippet}`);
    }
    console.error('Ядро пакета работает в браузере и Workers: Node-only код туда не кладём.');
    return 1;
  }

  console.log(`Чисто: ${files.length} файлов сборки, Node-only API нет.`);
  return 0;
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  process.exitCode = main();
}
