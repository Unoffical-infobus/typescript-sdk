#!/usr/bin/env node
/* global console, process, fetch */
/**
 * Сверка путей SDK с опубликованной OpenAPI-спецификацией API.
 *
 * Спека живёт в соседнем репозитории и обновляется по факту реверса, SDK — здесь.
 * Когда вендор добавляет эндпоинт, убирает старый или меняет метод, расхождение
 * должно всплыть до релиза, а не в проде. Скрипт достаёт пары «метод + путь» из
 * `paths:` спецификации, вытаскивает то же самое из `src/api/*.ts` и `src/core.ts`
 * и печатает таблицу «метод | путь | статус».
 *
 *     node scripts/drift-check.mjs
 *     node scripts/drift-check.mjs --spec ../infobus-kz-unofficial/openapi/infobus.openapi.yaml
 *     node scripts/drift-check.mjs --json --quiet
 *
 * Коды выхода: 0 — расхождений нет, 1 — есть, 2 — спеку не прочитать или не
 * разобрать (сеть, битый YAML). Локальный `--spec` работает офлайн.
 *
 * Импорт модуля ничего не запускает: тесты берут отсюда чистые функции, `main`
 * срабатывает только при прямом вызове файла.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

/** Опубликованная спека — с ней сверяемся по умолчанию. */
const DEFAULT_SPEC =
  'https://raw.githubusercontent.com/Unoffical-infobus/infobus-kz-unofficial/main/openapi/infobus.openapi.yaml';

/** Ключи под `paths:` после отступа, которые считаем HTTP-методами: `parameters` и `summary` — не они. */
const SPEC_METHODS = new Set(['get', 'post']);

/** Функция транспорта → метод, которым она ходит. */
const TRANSPORT_METHODS = new Map([
  ['get', 'GET'],
  ['getText', 'GET'],
  ['postForm', 'POST'],
]);

// статусы сравнения: в таблицу уходят по-русски, в JSON — как есть
const OK = 'ok';
const MISSING_IN_SDK = 'missing_in_sdk';
const MISSING_IN_SPEC = 'missing_in_spec';
const METHOD_MISMATCH = 'method_mismatch';

const STATUS_LABELS = new Map([
  [OK, 'ok'],
  [MISSING_IN_SDK, 'нет в SDK'],
  [MISSING_IN_SPEC, 'нет в спеке'],
  [METHOD_MISMATCH, 'метод расходится'],
]);

const USAGE = `Сверка путей SDK с OpenAPI-спецификацией.

  node scripts/drift-check.mjs [опции]

  --spec <path|url>  спецификация: локальный файл или URL
                     (по умолчанию опубликованная на GitHub)
  --src <dir>        каталог исходников SDK (по умолчанию src)
  --json             машинный вывод вместо таблицы
  --quiet            ничего не печатать, только код выхода
  --help             эта справка

  Коды выхода: 0 — расхождений нет, 1 — есть, 2 — спеку не прочитать.`;

/**
 * Пары «метод + путь» из текста спецификации.
 *
 * YAML разбирается по отступам, без библиотеки: нужен только блок верхнего
 * уровня `paths:`, ключи путей в нём и методы под каждым путём. Всё остальное —
 * `parameters:`, `responses:`, схемы — пропускается как слишком глубокое.
 *
 * @param text содержимое файла спецификации
 * @returns операции в порядке появления; путь — как записан в спеке
 */
export function parseSpecPaths(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const start = lines.findIndex((line) => /^paths\s*:\s*(?:#.*)?$/.test(line));

  if (start < 0) {
    // пустой блок — валидный, но сверять нечего; остальное считаем чужим форматом
    if (lines.some((line) => /^paths\s*:\s*(?:\{\s*\}|null)\s*$/.test(line))) {
      return [];
    }
    throw new Error('в документе нет секции paths: — это не спецификация, которую мы умеем читать');
  }

  const operations = [];
  let pathIndent = -1;
  let currentPath = null;

  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();

    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }

    const indent = line.length - line.trimStart().length;
    // отступ 0 — началась следующая секция верхнего уровня, блок путей кончился
    if (indent === 0) {
      break;
    }
    if (pathIndent < 0) {
      pathIndent = indent;
    }

    if (indent === pathIndent) {
      currentPath = readPathKey(trimmed);
      continue;
    }

    if (currentPath !== null && indent > pathIndent) {
      const method = readMethodKey(trimmed);
      if (method !== null) {
        operations.push({ method, path: currentPath });
      }
    }
  }

  return operations;
}

/**
 * Приводит путь к сравнимому виду.
 *
 * `{cityId}`, `{countryId}` и `${cityId}` — это одна и та же дырка, поэтому все
 * подстановки становятся `{}`: имена параметров в спеке и в коде не обязаны
 * совпадать. Завершающий слэш server отдаёт редиректом, на контракт он не влияет.
 *
 * @param raw путь как записан в спеке или в коде
 * @returns канонический путь без query, хвостового слэша и имён параметров
 */
export function normalizePath(raw) {
  let path = raw.trim();
  const cut = path.search(/[?#]/);
  if (cut >= 0) {
    path = path.slice(0, cut);
  }

  path = path.replace(/\$\{[^}]*\}/g, '{}').replace(/\{[^}/]*\}/g, '{}');
  path = path.replace(/\/{2,}/g, '/');
  if (path.length > 1) {
    path = path.replace(/\/+$/, '');
  }
  return path.startsWith('/') || path === '' ? path : `/${path}`;
}

/**
 * Пути из одного файла исходников.
 *
 * Метод берётся по вызову транспорта: `core.get`/`core.getText` — GET,
 * `core.postForm` — POST. Литералы вне такого вызова (сборка ссылки вроде
 * `${serviceURL}/timetable/`) считаются GET: по ним ходит браузер, а не SDK, но
 * путь в спеке тот же и проверить его стоит. Такие операции помечены `inferred`.
 *
 * Комментарии вырезаются до разбора: в JSDoc полно путей, и половина из них —
 * примеры, а не вызовы.
 */
export function extractFromSource(source) {
  const clean = blankComments(source);
  const operations = [];

  for (const literal of readLiterals(clean)) {
    const path = pathCandidate(literal.value);
    if (path === null) {
      continue;
    }

    const transport = transportBefore(clean, literal.start);
    operations.push({
      method: transport === null ? 'GET' : TRANSPORT_METHODS.get(transport),
      path,
      inferred: transport === null,
    });
  }

  return operations;
}

/**
 * Пути из исходников SDK: `core.ts` плюс все `api/*.ts`.
 *
 * @param srcDir каталог исходников (обычно `src`)
 * @returns файлы, которые прочитали, и уникальные операции
 */
export function collectSdkOperations(srcDir) {
  const files = [];
  const coreFile = join(srcDir, 'core.ts');
  const apiDir = join(srcDir, 'api');

  if (existsSync(coreFile)) {
    files.push(coreFile);
  }
  if (existsSync(apiDir) && statSync(apiDir).isDirectory()) {
    for (const name of readdirSync(apiDir).sort()) {
      if (name.endsWith('.ts')) {
        files.push(join(apiDir, name));
      }
    }
  }
  if (files.length === 0) {
    throw new Error(`в ${srcDir} нет ни core.ts, ни api/*.ts — это не исходники SDK`);
  }

  const operations = new Map();
  for (const file of files) {
    for (const operation of extractFromSource(readFileSync(file, 'utf8'))) {
      const key = `${operation.method} ${operation.path}`;
      const seen = operations.get(key);
      // вызов транспорта весомее догадки «это GET»
      if (seen === undefined || (seen.inferred && !operation.inferred)) {
        operations.set(key, { ...operation, file });
      }
    }
  }

  return { files, operations: [...operations.values()] };
}

/**
 * Сравнивает операции спеки и SDK по каноническим путям.
 *
 * @param specOperations пары из спецификации
 * @param sdkOperations пары из исходников
 * @returns строки отчёта, отсортированные по пути
 */
export function compareOperations(specOperations, sdkOperations) {
  const entries = new Map();

  const ensure = (rawPath, display) => {
    const key = normalizePath(rawPath);
    let entry = entries.get(key);
    if (entry === undefined) {
      entry = { key, display, specMethods: new Set(), sdkMethods: new Set() };
      entries.set(key, entry);
    }
    return entry;
  };

  for (const operation of specOperations) {
    ensure(operation.path, operation.path).specMethods.add(operation.method);
  }
  for (const operation of sdkOperations) {
    ensure(operation.path, operation.path.replace(/\{\}/g, '{param}')).sdkMethods.add(
      operation.method,
    );
  }

  return [...entries.values()].sort((left, right) => left.key.localeCompare(right.key)).map(toRow);
}

/**
 * Собирает отчёт: строки, счётчики, вердикт.
 *
 * @param input спека, исходники и то, откуда их взяли
 * @returns объект для таблицы и для `--json`
 */
export function buildReport({ specSource, specText, specOperations, src, sdk }) {
  const rows = compareOperations(specOperations, sdk.operations);
  const drift = rows.filter((row) => row.status !== OK).length;

  return {
    ok: drift === 0,
    spec: {
      source: specSource,
      bytes: specText.length,
      paths: new Set(specOperations.map((operation) => normalizePath(operation.path))).size,
      operations: specOperations.length,
    },
    sdk: {
      src,
      files: sdk.files.map((file) => file.replaceAll('\\', '/')),
      operations: sdk.operations.length,
    },
    summary: { paths: rows.length, ok: rows.length - drift, drift },
    rows,
  };
}

/** Ключ пути из строки вида `  /cities/{cityId}:` или `  '/cities':`. */
function readPathKey(trimmed) {
  const match = /^(['"]?)(\/[^'"]*?)\1\s*:(?:\s*#.*)?$/.exec(trimmed);
  return match === null ? null : match[2];
}

/** Метод из строки вида `    get:`; прочие ключи — `null`. */
function readMethodKey(trimmed) {
  const match = /^([A-Za-z][\w-]*)\s*:(?:\s*#.*)?$/.exec(trimmed);
  if (match === null) {
    return null;
  }
  const name = match[1].toLowerCase();
  return SPEC_METHODS.has(name) ? name.toUpperCase() : null;
}

/**
 * Литерал → путь или `null`.
 *
 * Отсеиваются не-пути: `'/'` из `core.url`, `/${path}` там же, хосты и query.
 * Подстановка в начале (`${serviceURL}/timetable/`) срезается: это чужой хост,
 * а путь начинается после него.
 */
function pathCandidate(value) {
  const trimmed = value.replace(/^(?:\$\{\})+/, '');
  if (!trimmed.startsWith('/')) {
    return null;
  }

  const path = normalizePath(trimmed);
  if (!/^\/[A-Za-z0-9_.\-/{}]+$/.test(path)) {
    return null;
  }

  const first = path.slice(1).split('/')[0] ?? '';
  // первый сегмент — служебный (`/`, `/${path}`), а не эндпоинт
  if (first === '' || first.startsWith('{}') || !/[A-Za-z0-9]/.test(first)) {
    return null;
  }
  return path;
}

/** Какая функция транспорта стоит перед литералом: `get`, `getText`, `postForm` или ничего. */
function transportBefore(clean, start) {
  const window = clean.slice(Math.max(0, start - 240), start);
  const match = /\.\s*(get|getText|postForm)\s*(?:<[^(]*>)?\s*\(\s*$/.exec(window);
  return match === null ? null : match[1];
}

/** Заменяет комментарии пробелами: длина та же, позиции литералов не съезжают. */
function blankComments(source) {
  let out = '';
  let index = 0;

  while (index < source.length) {
    const char = source[index];

    if (char === '/' && source[index + 1] === '/') {
      let end = source.indexOf('\n', index);
      end = end < 0 ? source.length : end;
      out += ' '.repeat(end - index);
      index = end;
      continue;
    }

    if (char === '/' && source[index + 1] === '*') {
      const close = source.indexOf('*/', index + 2);
      const end = close < 0 ? source.length : close + 2;
      out += source.slice(index, end).replace(/[^\n]/g, ' ');
      index = end;
      continue;
    }

    if (char === "'" || char === '"' || char === '`') {
      const end = skipString(source, index);
      out += source.slice(index, end);
      index = end;
      continue;
    }

    out += char;
    index += 1;
  }

  return out;
}

/**
 * Литералы файла: значение и позиция открывающей кавычки.
 *
 * В шаблонных строках подстановка сжимается до `${}`, поэтому
 * `` `/cities/${cityId}` `` приходит как `/cities/${}` и нормализуется как путь.
 */
function readLiterals(source) {
  const literals = [];
  let index = 0;

  while (index < source.length) {
    const char = source[index];
    if (char === "'" || char === '"' || char === '`') {
      const { end, value } = readString(source, index);
      literals.push({ start: index, end, value });
      index = end;
      continue;
    }
    index += 1;
  }

  return literals;
}

/** Читает литерал от кавычки: возвращает конец и содержимое без кавычек. */
function readString(source, start) {
  const quote = source[start];
  let index = start + 1;
  let value = '';

  while (index < source.length) {
    const char = source[index];

    if (char === '\\') {
      value += source.slice(index, index + 2);
      index += 2;
      continue;
    }
    if (char === quote) {
      return { end: index + 1, value };
    }
    if (quote === '`' && char === '$' && source[index + 1] === '{') {
      index = skipTemplateExpression(source, index + 2);
      value += '${}';
      continue;
    }

    value += char;
    index += 1;
  }

  // незакрытый литерал (обрезанный файл) — не падаем, отдаём что есть
  return { end: source.length, value };
}

/** Пропускает `${…}` шаблонной строки с учётом вложенных скобок и литералов. */
function skipTemplateExpression(source, from) {
  let depth = 1;
  let index = from;

  while (index < source.length) {
    const char = source[index];

    if (char === "'" || char === '"' || char === '`') {
      index = skipString(source, index);
      continue;
    }
    if (char === '{') {
      depth += 1;
    }
    if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return index + 1;
      }
    }
    index += 1;
  }

  return source.length;
}

function skipString(source, start) {
  return readString(source, start).end;
}

/** Строка отчёта из записи о пути. */
function toRow(entry) {
  const specMethods = [...entry.specMethods].sort();
  const sdkMethods = [...entry.sdkMethods].sort();
  const method = (specMethods.length > 0 ? specMethods : sdkMethods).join(' ');
  const row = { method, path: entry.display };

  if (specMethods.length === 0) {
    return { ...row, status: MISSING_IN_SPEC, sdkMethods };
  }
  if (sdkMethods.length === 0) {
    return { ...row, status: MISSING_IN_SDK, specMethods };
  }

  const same =
    specMethods.length === sdkMethods.length &&
    specMethods.every((name, index) => name === sdkMethods[index]);
  return same
    ? { ...row, status: OK }
    : { ...row, status: METHOD_MISMATCH, specMethods, sdkMethods };
}

/** Статус для человека: у расхождения метода дописываем, кто чего ждёт. */
function statusCell(row) {
  const label = STATUS_LABELS.get(row.status) ?? row.status;
  if (row.status !== METHOD_MISMATCH) {
    return label;
  }
  return `${label}: спека ${row.specMethods.join('/')}, SDK ${row.sdkMethods.join('/')}`;
}

/** Печатает таблицу «метод | путь | статус», выравнивая по самой длинной ячейке. */
function printTable(rows) {
  const headers = ['метод', 'путь', 'статус'];
  const widths = [headers[0].length, headers[1].length];

  for (const row of rows) {
    widths[0] = Math.max(widths[0], row.method.length);
    widths[1] = Math.max(widths[1], row.path.length);
  }

  const line = [headers[0].padEnd(widths[0]), headers[1].padEnd(widths[1]), headers[2]].join('  ');
  console.log(line);
  console.log('-'.repeat(line.length));

  for (const row of rows) {
    console.log(
      [row.method.padEnd(widths[0]), row.path.padEnd(widths[1]), statusCell(row)].join('  '),
    );
  }
}

/** Таблица, итог и подсказка, что делать с расхождениями. */
function printReport(report) {
  printTable(report.rows);
  console.log();

  if (report.ok) {
    console.log(
      `Итог: ${report.summary.paths} путей, ${report.spec.operations} операций — расхождений нет.`,
    );
    return;
  }

  console.log(`Итог: расхождений ${report.summary.drift} из ${report.summary.paths}:`);
  for (const row of report.rows) {
    if (row.status !== OK) {
      console.log(`  - ${row.method} ${row.path}: ${statusCell(row)}`);
    }
  }
  console.log();
  console.log('Как читать и что делать — docs/drift.md.');
}

/**
 * Читает спецификацию: локальный файл или URL.
 *
 * @param source путь или адрес из `--spec`
 * @returns текст документа
 */
async function loadSpec(source) {
  if (/^https?:\/\//i.test(source)) {
    let response;
    try {
      response = await fetch(source);
    } catch (error) {
      throw new Error(
        `не удалось скачать ${source}: ${error instanceof Error ? error.message : String(error)}. ` +
          'Укажите --spec с локальным файлом, чтобы сверяться офлайн',
        { cause: error },
      );
    }
    if (!response.ok) {
      throw new Error(`не удалось скачать ${source}: HTTP ${response.status}`);
    }
    return response.text();
  }

  if (!existsSync(source)) {
    throw new Error(`файла нет: ${source}`);
  }
  return readFileSync(source, 'utf8');
}

function readOptions(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      spec: { type: 'string', default: DEFAULT_SPEC },
      src: { type: 'string', default: 'src' },
      json: { type: 'boolean', default: false },
      quiet: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
    strict: true,
  });

  return {
    spec: values.spec,
    src: values.src,
    json: values.json,
    quiet: values.quiet,
    help: values.help,
  };
}

async function main() {
  const options = readOptions(process.argv.slice(2));

  if (options.help) {
    console.log(USAGE);
    return;
  }

  const specText = await loadSpec(options.spec);
  const specOperations = parseSpecPaths(specText);
  if (specOperations.length === 0) {
    throw new Error(`в ${options.spec} нет ни одной операции под paths: — сверять не с чем`);
  }

  const sdk = collectSdkOperations(options.src);
  if (sdk.operations.length === 0) {
    throw new Error(
      `в ${options.src} не нашлось ни одного пути: ожидались вызовы core.get/core.getText/core.postForm`,
    );
  }

  const report = buildReport({
    specSource: options.spec,
    specText,
    specOperations,
    src: options.src,
    sdk,
  });

  if (options.json) {
    // --json главнее --quiet: машинный вывод нужен именно в тишине
    console.log(JSON.stringify(report, null, 2));
  } else if (!options.quiet) {
    printReport(report);
  }

  process.exitCode = report.ok ? 0 : 1;
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  });
}
