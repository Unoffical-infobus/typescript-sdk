import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  buildReport,
  collectSdkOperations,
  compareOperations,
  extractFromSource,
  normalizePath,
  parseSpecPaths,
} from '../scripts/drift-check.mjs';

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
}

/** Гоняет скрипт как чужой процесс: то же, что делает CI. */
function runCli(args: string[]) {
  const script = fileURLToPath(new URL('../scripts/drift-check.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('parseSpecPaths', () => {
  it('вытаскивает пары метод + путь из среза спеки', () => {
    expect(parseSpecPaths(fixture('openapi-slice.yaml'))).toEqual([
      { method: 'GET', path: '/api/countries' },
      { method: 'GET', path: '/cities/{cityId}' },
      { method: 'POST', path: '/statistic/add' },
    ]);
  });

  it('не считает методами parameters, responses и коды ответов', () => {
    const yaml = [
      'paths:',
      '  /cities/{cityId}:',
      '    parameters:',
      '      - name: cityId',
      '    get:',
      '      responses:',
      "        '200':",
      '          description: ок',
      '',
    ].join('\n');

    expect(parseSpecPaths(yaml)).toEqual([{ method: 'GET', path: '/cities/{cityId}' }]);
  });

  it('понимает кавычки вокруг пути и комментарий после двоеточия', () => {
    const yaml = ['paths:', "  '/bundle/x':  # бандл", '    get:', '      summary: тест'].join(
      '\n',
    );

    expect(parseSpecPaths(yaml)).toEqual([{ method: 'GET', path: '/bundle/x' }]);
  });

  it('разбирает CRLF и завершающий перевод строки без пустого пути', () => {
    const yaml = 'paths:\r\n  /cities:\r\n    get:\r\n      summary: города\r\n';

    expect(parseSpecPaths(yaml)).toEqual([{ method: 'GET', path: '/cities' }]);
  });

  it('останавливается на следующей секции верхнего уровня', () => {
    const yaml = [
      'paths:',
      '  /cities:',
      '    get:',
      'components:',
      '  schemas:',
      '    City:',
      '      type: object',
    ].join('\n');

    expect(parseSpecPaths(yaml)).toEqual([{ method: 'GET', path: '/cities' }]);
  });

  it('на пустом блоке путей отдаёт пустой список', () => {
    expect(parseSpecPaths('openapi: 3.1.0\npaths: {}\n')).toEqual([]);
  });

  it('без секции paths бросает ошибку, а не делает вид, что всё сошлось', () => {
    expect(() => parseSpecPaths('openapi: 3.1.0\ninfo:\n  title: без путей\n')).toThrow(/paths:/);
  });
});

describe('normalizePath', () => {
  it('сводит подстановки кода и спеки к одной записи', () => {
    expect(normalizePath('/cities/${cityId}')).toBe('/cities/{}');
    expect(normalizePath('/cities/{cityId}')).toBe('/cities/{}');
    expect(normalizePath('/api/countries/${countryId}/cities')).toBe('/api/countries/{}/cities');
  });

  it('не трогает подстановку внутри сегмента', () => {
    expect(normalizePath('/bundle/Messages_{lang}.properties')).toBe(
      '/bundle/Messages_{}.properties',
    );
    expect(normalizePath('/bundle/Messages_${lang}.properties')).toBe(
      '/bundle/Messages_{}.properties',
    );
  });

  it('снимает хвостовой слэш: сервер отдаёт на него редирект', () => {
    expect(normalizePath('/timetable/')).toBe('/timetable');
    expect(normalizePath('/closedroads/cr/api/v1/roads/')).toBe('/closedroads/cr/api/v1/roads');
    expect(normalizePath('/cities')).toBe('/cities');
  });

  it('отрезает query и hash', () => {
    expect(normalizePath('/timetable/?cid=6')).toBe('/timetable');
    expect(normalizePath('/cities?lang=ru#top')).toBe('/cities');
  });

  it('корень и путь без ведущего слэша', () => {
    expect(normalizePath('/')).toBe('/');
    expect(normalizePath('cities')).toBe('/cities');
  });
});

describe('extractFromSource', () => {
  it('находит путь в вызове core.get и ставит GET', () => {
    const source = "return core.get<Country[]>('/api/countries', { lang });\n";

    expect(extractFromSource(source)).toEqual([
      { method: 'GET', path: '/api/countries', inferred: false },
    ]);
  });

  it('разбирает многострочный вызов с шаблоном и дженериком', () => {
    const source = [
      'export function getRouteStations(core: HttpCore, cityId: number, routeId: number) {',
      '  return core.get<Station[]>(',
      '    `/cities/${cityId}/routes/${routeId}/stations`,',
      '  );',
      '}',
      '',
    ].join('\n');

    expect(extractFromSource(source)).toEqual([
      { method: 'GET', path: '/cities/{}/routes/{}/stations', inferred: false },
    ]);
  });

  it('postForm даёт POST, getText — GET', () => {
    const source = [
      "await core.postForm('/statistic/add', { cid: 6 });",
      'return core.getText(`/bundle/Messages_${lang}.properties`);',
    ].join('\n');

    expect(extractFromSource(source)).toEqual([
      { method: 'POST', path: '/statistic/add', inferred: false },
      { method: 'GET', path: '/bundle/Messages_{}.properties', inferred: false },
    ]);
  });

  it('игнорирует пути в комментариях', () => {
    const source = [
      '/**',
      ' * Остановки маршрута — `GET /cities/{cityId}/routes/{routeId}/stations`.',
      ' * Пример: return core.get<number>(`/cities/${cityId}/routeamount`);',
      ' */',
      'export function getRoutes(core) {',
      "  return core.get('/cities/${cityId}/routes');",
      '}',
    ].join('\n');

    expect(extractFromSource(source)).toEqual([
      { method: 'GET', path: '/cities/{}/routes', inferred: false },
    ]);
  });

  it('не принимает за эндпоинт служебные литералы core.url', () => {
    const source = [
      "const normalizedPath = path.startsWith('/') ? path : `/${path}`;",
      "const search = params.toString() === '' ? '/' : `/${query}`;",
    ].join('\n');

    expect(extractFromSource(source)).toEqual([]);
  });

  it('ловит путь из сборки ссылки и помечает метод угаданным', () => {
    const source = [
      'return (',
      '  `${serviceURL}/timetable/` +',
      '  `?serviceURL=${serviceURL}&cid=${params.cityId}`',
      ');',
    ].join('\n');

    expect(extractFromSource(source)).toEqual([
      { method: 'GET', path: '/timetable', inferred: true },
    ]);
  });

  it('не склеивает разные пути в один', () => {
    const source = [
      "core.get('/cities');",
      "core.get('/cities/6');",
      "core.get('/cities/6/routes');",
    ].join('\n');

    expect(extractFromSource(source).map((operation) => operation.path)).toEqual([
      '/cities',
      '/cities/6',
      '/cities/6/routes',
    ]);
  });
});

describe('compareOperations', () => {
  const sdk = (method: string, path: string) => ({ method, path, inferred: false });

  it('совпавшие пути — ok, даже если имена параметров разные', () => {
    const rows = compareOperations(
      [{ method: 'GET', path: '/api/countries/{countryId}/cities' }],
      [sdk('GET', '/api/countries/{}/cities')],
    );

    expect(rows).toEqual([
      { method: 'GET', path: '/api/countries/{countryId}/cities', status: 'ok' },
    ]);
  });

  it('путь из спеки без кода — missing_in_sdk', () => {
    const rows = compareOperations([{ method: 'GET', path: '/cities/{cityId}/busamounts' }], []);

    expect(rows).toEqual([
      {
        method: 'GET',
        path: '/cities/{cityId}/busamounts',
        status: 'missing_in_sdk',
        specMethods: ['GET'],
      },
    ]);
  });

  it('путь из кода без спеки — missing_in_spec', () => {
    const rows = compareOperations([], [sdk('GET', '/cities/{}/routes')]);

    expect(rows).toEqual([
      {
        method: 'GET',
        path: '/cities/{param}/routes',
        status: 'missing_in_spec',
        sdkMethods: ['GET'],
      },
    ]);
  });

  it('тот же путь с другим методом — method_mismatch', () => {
    const rows = compareOperations(
      [{ method: 'POST', path: '/statistic/add' }],
      [sdk('GET', '/statistic/add')],
    );

    expect(rows).toEqual([
      {
        method: 'POST',
        path: '/statistic/add',
        status: 'method_mismatch',
        specMethods: ['POST'],
        sdkMethods: ['GET'],
      },
    ]);
  });

  it('сортирует по пути и считает хвостовой слэш тем же путём', () => {
    const rows = compareOperations(
      [
        { method: 'GET', path: '/closedroads/cr/api/v1/roads' },
        { method: 'GET', path: '/api/countries' },
      ],
      [sdk('GET', '/closedroads/cr/api/v1/roads/'), sdk('GET', '/api/countries')],
    );

    expect(rows.map((row) => [row.path, row.status])).toEqual([
      ['/api/countries', 'ok'],
      ['/closedroads/cr/api/v1/roads', 'ok'],
    ]);
  });
});

describe('buildReport', () => {
  it('собирает счётчики и вердикт', () => {
    const report = buildReport({
      specSource: 'slice',
      specText: 'paths:\n  /a:\n    get:\n',
      specOperations: [{ method: 'GET', path: '/a' }],
      src: 'src',
      sdk: {
        files: ['src/api/a.ts'],
        operations: [
          { method: 'GET', path: '/a', inferred: false },
          { method: 'POST', path: '/b', inferred: false },
        ],
      },
    });

    expect(report.ok).toBe(false);
    expect(report.summary).toEqual({ paths: 2, ok: 1, drift: 1 });
    expect(report.spec).toMatchObject({ source: 'slice', paths: 1, operations: 1 });
    expect(report.sdk).toMatchObject({ src: 'src', files: ['src/api/a.ts'], operations: 2 });
  });
});

describe('исходники SDK и CLI', () => {
  it('находит в src и вызовы транспорта, и сборку ссылки на табло', () => {
    const { operations } = collectSdkOperations('src');
    const found = operations.map((operation) => `${operation.method} ${operation.path}`);

    expect(found).toContain('GET /cities/{}/routes/{}/stations');
    expect(found).toContain('GET /api/countries');
    expect(found).toContain('POST /statistic/add');
    expect(found).toContain('GET /timetable');
    expect(
      operations.filter((operation) => operation.inferred).map((operation) => operation.path),
    ).toEqual(['/timetable']);
  });

  it('на урезанной спеке выходит с кодом 1 и объясняет, чего не хватает', () => {
    const result = runCli([
      '--spec',
      fileURLToPath(new URL('./fixtures/openapi-slice.yaml', import.meta.url)),
    ]);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('нет в спеке');
    expect(result.stdout).toMatch(/Итог: расхождений \d+ из \d+/);
  });

  it('в режиме --json отдаёт разбираемый отчёт', () => {
    const result = runCli([
      '--spec',
      fileURLToPath(new URL('./fixtures/openapi-slice.yaml', import.meta.url)),
      '--json',
    ]);

    expect(result.status).toBe(1);
    const report = JSON.parse(result.stdout) as { ok: boolean; rows: { status: string }[] };
    expect(report.ok).toBe(false);
    expect(report.rows.some((row) => row.status === 'missing_in_spec')).toBe(true);
  });

  it('на несуществующей спеке выходит с кодом 2', () => {
    const result = runCli(['--spec', 'tests/fixtures/нет-такого.yaml']);

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('файла нет');
  });
});
