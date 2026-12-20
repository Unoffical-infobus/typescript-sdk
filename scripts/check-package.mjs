#!/usr/bin/env node
/* global console, process */
/**
 * Предпубликационная проверка пакета.
 *
 * Собирает то, что реально уедет в npm (`npm pack --dry-run --json`), и
 * проверяет содержимое: обязательные файлы на месте, исходники и тесты не
 * просочились, метаданные package.json заполнены, tarball не разжирел.
 *
 * Запуск: node scripts/check-package.mjs
 * Exit code 0 — можно публиковать, 1 — есть ошибки (они перечислены).
 */

import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_TARBALL_BYTES = 500 * 1024;

const errors = [];
const fail = (message) => errors.push(message);

/** Список путей из `npm pack --dry-run --json`. */
function packedFiles() {
  let raw;
  try {
    raw = execSync('npm pack --dry-run --json', {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    console.error('Не удалось выполнить npm pack --dry-run --json');
    console.error(error.stderr?.toString() || error.message);
    process.exit(1);
  }

  // npm пишет в stdout один JSON-массив; всё остальное (если появится) — шум
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start === -1 || end === -1) {
    console.error('npm pack вернул не JSON:', raw.slice(0, 500));
    process.exit(1);
  }

  const [manifest] = JSON.parse(raw.slice(start, end + 1));
  if (!manifest) {
    console.error('npm pack вернул пустой список файлов');
    process.exit(1);
  }
  return manifest;
}

const manifest = packedFiles();
const paths = new Set(manifest.files.map((file) => file.path));

// 1. обязательные файлы
const required = [
  'dist/index.js',
  'dist/index.cjs',
  'dist/index.d.ts',
  'dist/index.d.cts',
  'README.md',
  'README.ru.md',
  'LICENSE',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'ARCHITECTURE.md',
  'SECURITY.md',
  'RELEASE.md',
  'docs/README.md',
  'package.json',
];
for (const path of required) {
  if (!paths.has(path)) fail(`нет обязательного файла: ${path}`);
}

// 2. лишнее не должно попадать в пакет
const forbidden = [
  ['src/', 'исходники'],
  ['tests/', 'тесты'],
  ['examples/', 'примеры'],
  ['node_modules/', 'зависимости'],
  ['.github/', 'конфигурация CI'],
];
for (const [prefix, label] of forbidden) {
  const leaked = [...paths].filter((path) => path.startsWith(prefix));
  if (leaked.length > 0) {
    fail(`в пакет попали ${label} (${prefix}): ${leaked.slice(0, 3).join(', ')}`);
  }
}

// 3. метаданные package.json
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
for (const field of ['name', 'version', 'license', 'repository', 'exports', 'publishConfig']) {
  if (!pkg[field]) fail(`package.json: не заполнено поле "${field}"`);
}
if (pkg.version !== manifest.version) {
  fail(`package.json version (${pkg.version}) не совпадает с именем tarball (${manifest.version})`);
}
if (pkg.publishConfig?.access !== 'public') {
  fail('package.json: publishConfig.access должен быть "public"');
}
if (!String(pkg.repository?.url ?? '').includes('github.com/Unoffical-infobus/typescript-sdk')) {
  fail('package.json: repository.url указывает не на Unoffical-infobus/typescript-sdk');
}

// 4. contracts-subpath: если peer объявлен, dist должен его содержать
const peer = pkg.peerDependencies?.['@bejiihiu/design-contracts'];
if (peer) {
  for (const path of [
    'dist/contracts/index.js',
    'dist/contracts/index.cjs',
    'dist/contracts/index.d.ts',
    'dist/contracts/index.d.cts',
  ]) {
    if (!paths.has(path)) {
      fail(`peer "@bejiihiu/design-contracts" объявлен, но в пакете нет ${path}`);
    }
  }
}

// 5. размер tarball
const kb = (bytes) => `${Math.round(bytes / 1024)} КБ`;
if (manifest.size > MAX_TARBALL_BYTES) {
  fail(`tarball слишком большой: ${kb(manifest.size)} (лимит ${kb(MAX_TARBALL_BYTES)})`);
}

// отчёт
console.log(`${pkg.name}@${manifest.version}`);
console.log(`  файлов: ${manifest.entryCount}`);
console.log(`  tarball: ${kb(manifest.size)}, распакованный: ${kb(manifest.unpackedSize)}`);

if (errors.length > 0) {
  console.error(`\nПакет не готов к публикации (${errors.length}):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log('\nПакет готов к публикации.');
