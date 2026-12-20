#!/usr/bin/env node
/* global console, process */
/**
 * Размер собранного бандла: raw, gzip и brotli по точкам входа пакета.
 *
 * `dist` собирается tsup без минификации: `dist/index.js` — это наш код как
 * есть, зависимостей в нём нет. Сжатый размер — то, что реально скачает
 * пользователь, поэтому смотрим gzip и brotli, а raw держим для контекста
 * (по нему видно, что бандл не распух от случайного импорта).
 *
 *     node scripts/size.mjs
 *     node scripts/size.mjs --json
 *
 * Коды выхода: 0 — всё в лимитах, 1 — `dist/index.js` по gzip толще лимита,
 * 2 — сборки нет или файл не читается (сначала `npm run build`).
 *
 * Импорт модуля ничего не запускает: тесты берут отсюда чистые функции,
 * `main` срабатывает только при прямом вызове файла. Пороги и что они значат —
 * `docs/bundle-size.md`.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Что меряем. `contracts` — отдельный subpath: он тянет peer-пакет и в ядро
 * не входит, поэтому у него свой размер и свой смысл.
 */
export const TARGETS = [
  { file: 'dist/index.js', format: 'esm' },
  { file: 'dist/index.cjs', format: 'cjs' },
  { file: 'dist/contracts/index.js', format: 'contracts' },
];

/**
 * Пороги по gzip, байты. Один вход — главный: именно его импортируют
 * пользователи. Факт на 2026-12-20 (перед тегом v0.1.0) — 14 324 Б, то есть
 * при прошлом лимите 14 КиБ запас был 12 Б и любая правка роняла релиз.
 * 16 КиБ (16 384 Б) дают ~14 % запаса: хватает на доработки после первой
 * версии (хуки, кэш и повторы уже внутри), но случайный тяжёлый импорт
 * по-прежнему не пролезет.
 */
export const LIMITS = new Map([['dist/index.js', 16 * 1024]]);

const USAGE = `Размер собранного бандла.

  node scripts/size.mjs [опции]

  --json   машинный вывод вместо таблицы
  --help   эта справка

Коды выхода: 0 — в лимитах, 1 — превышен лимит gzip, 2 — сборки нет.`;

/** Числа в таблице: разряды пробелом, чтобы 45048 не читалось как 4504. */
const num = (value) => value.toLocaleString('ru-RU').replace(/\u00A0/g, ' ');

/** Размер в байтах и рядом в КиБ — байты для сверки, КиБ для человека. */
const kib = (bytes) => `${(bytes / 1024).toFixed(1)} КиБ`;

/** raw / gzip / brotli одного файла. gzip — уровень zlib по умолчанию (6). */
export function measure(buffer) {
  return {
    raw: buffer.length,
    gzip: gzipSync(buffer).length,
    brotli: brotliCompressSync(buffer).length,
  };
}

/**
 * Меряет все точки входа. Нечитаемые файлы не валят скрипт сразу: они
 * копятся в `missing`, чтобы человек увидел весь список разом.
 */
export function collect(rootDir = root, targets = TARGETS, limits = LIMITS) {
  const rows = [];
  const missing = [];

  for (const target of targets) {
    const path = join(rootDir, target.file);
    let buffer;
    try {
      buffer = readFileSync(path);
    } catch {
      missing.push(target.file);
      continue;
    }

    const limit = limits.get(target.file);
    const size = measure(buffer);
    rows.push({
      file: target.file,
      format: target.format,
      ...size,
      limit: limit ?? null,
      overLimit: limit !== undefined && size.gzip > limit,
    });
  }

  return { rows, missing };
}

/** Таблица для человека. Ровно те колонки, по которым принимают решение. */
export function formatTable(rows) {
  const headers = ['файл', 'формат', 'raw', 'gzip', 'brotli', 'лимит gzip'];
  const cells = rows.map((row) => [
    row.file,
    row.format,
    `${num(row.raw)}  ${kib(row.raw)}`,
    `${num(row.gzip)}  ${kib(row.gzip)}`,
    `${num(row.brotli)}  ${kib(row.brotli)}`,
    row.limit === null ? '—' : row.overLimit ? `превышен (${kib(row.limit)})` : kib(row.limit),
  ]);

  const widths = headers.map((header, index) =>
    Math.max(header.length, ...cells.map((row) => row[index].length)),
  );
  const line = (row) =>
    row
      .map((cell, index) => cell.padEnd(widths[index]))
      .join('  ')
      .trimEnd();

  return [line(headers), '-'.repeat(widths.reduce((a, b) => a + b, 0) + 2 * (widths.length - 1))]
    .concat(cells.map(line))
    .join('\n');
}

/** Машинный вывод: те же числа, без форматирования и без сюрпризов. */
export function toJson(rows) {
  return {
    ok: rows.every((row) => !row.overLimit),
    files: rows.map((row) => ({
      file: row.file,
      format: row.format,
      raw: row.raw,
      gzip: row.gzip,
      brotli: row.brotli,
      limit: row.limit,
      overLimit: row.overLimit,
    })),
  };
}

/** main возвращает код выхода: тестам так проще, чем ловить process.exit. */
function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return 0;
  }

  const json = argv.includes('--json');
  const { rows, missing } = collect();

  if (missing.length > 0) {
    console.error(`Нет сборки: ${missing.join(', ')}`);
    console.error('Сначала соберите пакет: npm run build');
    return 2;
  }

  console.log(json ? JSON.stringify(toJson(rows), null, 2) : formatTable(rows));

  const over = rows.filter((row) => row.overLimit);
  if (over.length > 0) {
    if (!json) console.error('');
    for (const row of over) {
      console.error(
        `${row.file}: gzip ${num(row.gzip)} Б > лимита ${num(row.limit)} Б (${kib(row.limit)})`,
      );
    }
    if (!json) {
      console.error('Бандл распух: посмотрите, что нового попало в граф импортов.');
      console.error('Как уменьшить — docs/bundle-size.md.');
    }
    return 1;
  }

  return 0;
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  process.exitCode = main(process.argv.slice(2));
}
