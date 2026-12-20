#!/usr/bin/env node
/* global console, process */

/**
 * Микробенчмарки слоёв `infobus-kz`.
 *
 * Запускать по собранному пакету:
 *
 * ```bash
 * npm run build && npm run bench
 * ```
 *
 * Мерим `dist`, а не `src`: так в цифры попадает ровно тот код, который уедет
 * в пакет. Сеть не используется — транспорт подменён мок-функцией (см.
 * `harness.mjs`), поэтому цифры говорят о слоях SDK и ничего не говорят о
 * реальной задержке API.
 */

import {
  collectSuite,
  createBench,
  describeEnvironment,
  formatTable,
  parseArgs,
  usage,
} from './harness.mjs';
import * as client from './suites/client.mjs';
import * as contracts from './suites/contracts.mjs';
import * as core from './suites/core.mjs';
import * as utils from './suites/utils.mjs';

const SUITES = [client, core, utils, contracts];

const options = readOptions();

if (options.help) {
  console.log(usage());
} else {
  const results = [];

  for (const suite of SUITES) {
    const bench = createBench(options);
    const note = suite.register(bench);

    if (bench.tasks.length === 0) {
      results.push(collectSuite(suite, bench, note ?? 'нет задач'));
      continue;
    }

    await bench.run();
    results.push(collectSuite(suite, bench));
  }

  if (options.json) {
    console.log(JSON.stringify(report(results, options), null, 2));
  } else {
    console.log(render(results, options));
    console.log('\nnetwork: mocked (ни одного живого запроса)');
  }

  const failed = results.some((suite) => suite.tasks.some((task) => task.error !== undefined));
  if (failed) {
    process.exitCode = 1;
  }
}

/**
 * Отчёт для `--json`.
 *
 * Таблица отвечает «сколько операций в секунду», JSON отдаёт ещё медиану,
 * разброс и число сэмплов — их видно в регрессиях по CI-логам.
 */
function report(results, options) {
  return {
    generatedAt: new Date().toISOString(),
    runtime: describeEnvironment(),
    options: {
      iterations: options.iterations,
      time: options.time,
      warmupIterations: options.warmupIterations,
    },
    transport: 'mock',
    suites: results,
  };
}

/** Человеческий отчёт: шапка, по таблице на набор, сноска про методику. */
function render(results, options) {
  const lines = [
    `infobus-kz benchmarks — ${describeEnvironment()}`,
    `iterations=${options.iterations}, warmup=${options.warmupIterations}, time=${options.time} ms`,
  ];

  for (const suite of results) {
    lines.push('', `${suite.name} — ${suite.title}`);

    if (suite.tasks.length === 0) {
      lines.push(`  ${suite.skipped ?? 'пропущен'}`);
      continue;
    }

    lines.push(formatTable(suite.tasks));
  }

  lines.push(
    '',
    'ops/sec и среднее считает tinybench по сэмплам внутри процесса:',
    'цифры машинозависимы и не описывают сеть.',
  );

  return lines.join('\n');
}

/** Флаги с человеческой ошибкой вместо стектрейса на опечатку. */
function readOptions() {
  try {
    return parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error('see --help');
    process.exit(1);
  }
}
