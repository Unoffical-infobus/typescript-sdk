import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { collect, formatTable, measure, toJson } from '../scripts/size.mjs';

const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));

/** Один фикстурный файл как «точка входа»: dist собирать не нужно. */
const targets = [{ file: 'openapi-slice.yaml', format: 'esm' }];

describe('measure', () => {
  it('считает raw и сжимает тем же буфером', () => {
    const buffer = Buffer.from('a'.repeat(1000));
    const size = measure(buffer);

    expect(size.raw).toBe(1000);
    expect(size.gzip).toBeGreaterThan(0);
    expect(size.gzip).toBeLessThan(size.raw);
    expect(size.brotli).toBeLessThan(size.gzip);
  });

  it('на пустом файле не падает и не выдумывает отрицательных размеров', () => {
    const size = measure(Buffer.alloc(0));

    expect(size.raw).toBe(0);
    expect(size.gzip).toBeGreaterThanOrEqual(0);
    expect(size.brotli).toBeGreaterThanOrEqual(0);
  });
});

describe('collect', () => {
  it('меряет существующий файл и не ставит лимит, которого нет', () => {
    const { rows, missing } = collect(fixtures, targets);

    expect(missing).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.file).toBe('openapi-slice.yaml');
    expect(rows[0]?.format).toBe('esm');
    expect(rows[0]?.raw).toBeGreaterThan(0);
    expect(rows[0]?.limit).toBeNull();
    expect(rows[0]?.overLimit).toBe(false);
  });

  it('файл, который не прочитался, уходит в missing, а не в исключение', () => {
    const { rows, missing } = collect(fixtures, [{ file: 'nope.js', format: 'esm' }]);

    expect(rows).toEqual([]);
    expect(missing).toEqual(['nope.js']);
  });

  it('помечает превышение лимита по gzip', () => {
    const { rows } = collect(fixtures, targets, new Map([['openapi-slice.yaml', 10]]));

    expect(rows[0]?.limit).toBe(10);
    expect(rows[0]?.overLimit).toBe(true);
  });

  it('лимит на другой файл не задевает этот', () => {
    const { rows } = collect(fixtures, targets, new Map([['dist/index.js', 10]]));

    expect(rows[0]?.limit).toBeNull();
    expect(rows[0]?.overLimit).toBe(false);
  });
});

describe('formatTable', () => {
  const { rows } = collect(fixtures, targets, new Map([['openapi-slice.yaml', 10]]));

  it('печатает шапку, имя файла и пометку о превышении', () => {
    const table = formatTable(rows);

    expect(table).toContain('файл');
    expect(table).toContain('gzip');
    expect(table).toContain('openapi-slice.yaml');
    expect(table).toContain('превышен');
  });

  it('держит колонки ровными', () => {
    const [header = '', rule = '', row = ''] = formatTable(rows).split('\n');

    // значения стоят под своими заголовками, разделитель длиннее любой строки
    expect(header.indexOf('формат')).toBe(row.indexOf('esm'));
    expect(rule.length).toBeGreaterThanOrEqual(header.length);
    expect(rule.startsWith('---')).toBe(true);
  });

  it('прочерк вместо лимита, если порога нет', () => {
    const plain = collect(fixtures, targets).rows;

    expect(formatTable(plain)).toContain('—');
  });
});

describe('toJson', () => {
  it('отдаёт ok: false, когда хоть один файл за лимитом', () => {
    const over = collect(fixtures, targets, new Map([['openapi-slice.yaml', 10]])).rows;
    const fine = collect(fixtures, targets).rows;

    expect(toJson(over).ok).toBe(false);
    expect(toJson(fine).ok).toBe(true);
    expect(toJson(fine).files[0]).toMatchObject({
      file: 'openapi-slice.yaml',
      limit: null,
      overLimit: false,
    });
  });
});

describe('CLI', () => {
  /** Гоняет скрипт как чужой процесс: то же, что делает CI. */
  function runCli(args: string[]) {
    const script = fileURLToPath(new URL('../scripts/size.mjs', import.meta.url));
    const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  it('--help печатает справку и выходит с нулём', () => {
    const { status, stdout } = runCli(['--help']);

    expect(status).toBe(0);
    expect(stdout).toContain('node scripts/size.mjs');
    expect(stdout).toContain('--json');
  });

  it('на собранном пакете печатает все три файла', () => {
    // тест гоняется после build (npm test в CI до сборки — тогда проверяем только help)
    let built = true;
    try {
      readFileSync(new URL('../dist/index.js', import.meta.url));
    } catch {
      built = false;
    }
    if (!built) return;

    const { status, stdout } = runCli(['--json']);
    const report = JSON.parse(stdout);

    expect(status).toBe(0);
    expect(report.ok).toBe(true);
    expect(report.files.map((file: { file: string }) => file.file)).toEqual([
      'dist/index.js',
      'dist/index.cjs',
      'dist/contracts/index.js',
    ]);
  });
});
