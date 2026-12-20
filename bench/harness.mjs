/* global process */

/**
 * Общая обвязка бенчмарков: флаги, мок-транспорт, фикстуры и вывод.
 *
 * Сеть здесь не трогается никогда. Единственный транспорт — `mockTransport`:
 * он отдаёт заранее снятое с живого API тело и считает вызовы, чтобы можно было
 * убедиться, что кэш-хит действительно не ходит в сеть.
 */

import { readFileSync } from 'node:fs';
import { arch, platform } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Bench } from 'tinybench';

/** Папка с телами ответов и нитками маршрутов, снятыми с живого API. */
const FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

/** Сэмплов на задачу по умолчанию. Число фиксированное — прогоны сравнимы. */
export const DEFAULT_ITERATIONS = 2000;

/** Прогревочных вызовов по умолчанию: JIT успевает выйти на режим. */
export const DEFAULT_WARMUP_ITERATIONS = 300;

/** Читает фикстуру как UTF-8 текст. */
export function fixture(name) {
  return readFileSync(join(FIXTURES_DIR, name), 'utf8');
}

/**
 * Мок-транспорт: тот же `FetchLike`, что ждёт SDK, но без сети.
 *
 * @param body тело ответа строкой, как пришло бы по HTTP
 * @param status HTTP-статус, по умолчанию `200`
 * @returns `fetch` для конфига клиента и счётчик вызовов
 */
export function mockTransport(body, status = 200) {
  const calls = { count: 0 };

  const fetch = async () => {
    calls.count += 1;
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: {
        get: (name) => (name.toLowerCase() === 'content-type' ? 'application/json' : null),
      },
      text: async () => body,
    };
  };

  return { fetch, calls };
}

/**
 * Бенч с настройками из флагов.
 *
 * `time` по умолчанию `0`: тогда задача делает ровно `iterations` сэмплов, а не
 * «сколько успеет за секунду». Иначе числа зависят от машины и от фазы луны.
 */
export function createBench(options) {
  return new Bench({
    time: options.time,
    iterations: options.iterations,
    warmup: true,
    warmupTime: 0,
    warmupIterations: options.warmupIterations,
    throws: false,
  });
}

/** Разбирает `--flag value` и `--flag=value`. */
export function parseArgs(argv) {
  const options = {
    iterations: DEFAULT_ITERATIONS,
    time: 0,
    warmupIterations: DEFAULT_WARMUP_ITERATIONS,
    json: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const separator = arg.indexOf('=');
    const flag = separator === -1 ? arg : arg.slice(0, separator);
    const inline = separator === -1 ? undefined : arg.slice(separator + 1);

    if (flag === '--json') {
      options.json = true;
      continue;
    }
    if (flag === '--help' || flag === '-h') {
      options.help = true;
      continue;
    }
    if (flag !== '--iterations' && flag !== '--time' && flag !== '--warmup') {
      throw new Error(`unknown flag: ${arg} (see --help)`);
    }

    let raw = inline;
    if (raw === undefined) {
      index += 1;
      raw = argv[index];
    }

    const value = parseCount(flag, raw);
    if (flag === '--time') {
      options.time = value;
    } else if (flag === '--warmup') {
      options.warmupIterations = value;
    } else if (value < 1) {
      throw new Error(`${flag}: expected a positive integer, got ${String(raw)}`);
    } else {
      options.iterations = value;
    }
  }

  return options;
}

/** Печатает справку. */
export function usage() {
  return [
    'usage: node bench/run.mjs [--iterations N] [--time MS] [--warmup N] [--json]',
    '',
    '  --iterations N  минимум сэмплов на задачу (по умолчанию 2000)',
    '  --time MS       минимум миллисекунд на задачу (по умолчанию 0)',
    '  --warmup N      прогревочных вызовов (по умолчанию 300)',
    '  --json          машинный отчёт вместо таблицы',
    '',
    'Задача идёт, пока не выполнены оба порога: elapsed >= time и samples >= iterations.',
    'При time=0 сэмплов ровно iterations — так прогоны сравнимы между собой.',
  ].join('\n');
}

/** Строка окружения для шапки отчёта. */
export function describeEnvironment() {
  return `node ${process.version}, ${platform()} ${arch()}`;
}

/**
 * Собирает результат одной задачи в плоский вид.
 *
 * @param task задача tinybench после прогона
 */
export function collectTask(task) {
  const result = task.result;

  if (result.state !== 'completed' && result.state !== 'aborted-with-statistics') {
    return {
      name: task.name,
      state: result.state,
      error: result.state === 'errored' ? result.error.message : undefined,
    };
  }

  return {
    name: task.name,
    state: result.state,
    opsPerSec: result.throughput.mean,
    meanMs: result.latency.mean,
    p50Ms: result.latency.p50,
    p99Ms: result.latency.p99,
    rmePercent: result.throughput.rme,
    samples: result.latency.samplesCount,
  };
}

/**
 * Собирает результат набора.
 *
 * @param suite модуль набора (`name`, `title`)
 * @param bench бенч после прогона
 * @param note пояснение, если набор пропущен
 */
export function collectSuite(suite, bench, note) {
  return {
    name: suite.name,
    title: suite.title,
    skipped: note,
    tasks: bench.tasks.map(collectTask),
  };
}

/**
 * Таблица `name | ops/sec | mean ms | p99 ms`.
 *
 * @param tasks результаты задач одного набора
 */
export function formatTable(tasks) {
  const header = ['name', 'ops/sec', 'mean ms', 'p99 ms'];
  const rows = tasks.map((task) => [
    task.name,
    task.error === undefined ? formatOps(task.opsPerSec) : `error: ${task.error}`,
    task.error === undefined ? formatMs(task.meanMs) : '-',
    task.error === undefined ? formatMs(task.p99Ms) : '-',
  ]);

  const widths = header.map((column, index) =>
    Math.max(column.length, ...rows.map((row) => row[index].length)),
  );

  const line = (cells) =>
    cells
      .map((cell, index) => cell.padEnd(widths[index]))
      .join('  ')
      .trimEnd();

  return [
    line(header),
    widths.map((width) => '-'.repeat(width)).join('  '),
    ...rows.map(line),
  ].join('\n');
}

/** `ops/sec` без дробей, с разделителем разрядов: 3500000 читать неудобно. */
function formatOps(value) {
  return Math.round(value).toLocaleString('en-US');
}

/** Миллисекунды с точностью под масштаб: от сотых долей до микросекунд. */
function formatMs(value) {
  if (value >= 1) {
    return value.toFixed(3);
  }
  if (value >= 0.01) {
    return value.toFixed(4);
  }
  return value.toFixed(6);
}

function parseCount(flag, raw) {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${flag}: expected a non-negative integer, got ${String(raw)}`);
  }
  return value;
}
