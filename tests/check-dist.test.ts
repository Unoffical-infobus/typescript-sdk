import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { scanText } from '../scripts/check-dist.mjs';

describe('scanText', () => {
  it('чистый бандл не даёт находок', () => {
    const bundle = [
      'var client = require("./client-abc.js");',
      'var contracts = require("@bejiihiu/design-contracts");',
      'const url = new URL("https://infobus.kz/cities");',
    ].join('\n');

    expect(scanText(bundle, 'dist/index.cjs')).toEqual([]);
  });

  it('ловит process, Buffer и импорт node:*', () => {
    const bundle = [
      'const env = process.env.NODE_ENV;',
      'const bytes = Buffer.from("x");',
      'import { readFileSync } from "node:fs";',
    ].join('\n');

    const hits = scanText(bundle, 'dist/index.js');

    expect(hits.map((hit) => hit.line)).toEqual([1, 2, 3]);
    expect(hits.map((hit) => hit.label)).toEqual(['process', 'Buffer', 'импорт node:*']);
    expect(hits[0]?.file).toBe('dist/index.js');
  });

  it('ловит require встроенного модуля, но не peer-пакета', () => {
    expect(scanText('var fs = require("fs");', 'x.cjs')).toHaveLength(1);
    expect(scanText('var fs = require("node:fs");', 'x.cjs')).toHaveLength(1);
    expect(scanText('var peer = require("@bejiihiu/design-contracts");', 'x.cjs')).toEqual([]);
  });

  it('на строке с двумя причинами отчитывается один раз', () => {
    const hits = scanText('if (process.env.X) Buffer.from("");', 'x.js');

    expect(hits).toHaveLength(1);
    expect(hits[0]?.snippet).toContain('process.env.X');
  });
});

describe('CLI', () => {
  /** Гоняет скрипт как чужой процесс: то же, что делает CI. */
  function runCli() {
    const script = fileURLToPath(new URL('../scripts/check-dist.mjs', import.meta.url));
    const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  it('на собранном пакете выходит с нулём', () => {
    // тест гоняется и до сборки (npm test в CI идёт раньше build) — тогда
    // скрипт честно говорит, что dist нет, и это не наша ошибка
    let built = true;
    try {
      readFileSync(new URL('../dist/index.js', import.meta.url));
    } catch {
      built = false;
    }
    if (!built) return;

    const { status, stdout } = runCli();

    expect(status).toBe(0);
    expect(stdout).toContain('Node-only API нет');
  });

  it('без сборки говорит, что делать', () => {
    let built = true;
    try {
      readFileSync(new URL('../dist/index.js', import.meta.url));
    } catch {
      built = false;
    }
    if (built) return;

    const { status, stderr } = runCli();

    expect(status).toBe(2);
    expect(stderr).toContain('npm run build');
  });
});
