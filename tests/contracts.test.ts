import {
  PostconditionViolationError,
  PreconditionViolationError,
  condition,
} from '@bejiihiu/design-contracts';
import type { ContractViolationError } from '@bejiihiu/design-contracts';
import { describe, expect, it } from 'vitest';

import { InfobusClient } from '../src';
import { withContracts } from '../src/contracts';
import { SPECS } from '../src/contracts/specs';
import { captureFetch, jsonResponse } from './helpers/mockFetch';
import type { MockHandler } from './helpers/mockFetch';

/** Строка прогноза ровно в том виде, в котором её отдаёт живой сервер. */
const PREDICTION_ROW = {
  routeId: 15,
  stationId: 472,
  prediction: 120,
  distance: 900,
  avgSpeed: 27,
  speed: 25,
  reverse: false,
  mainPrediction: true,
  generatedTime: 1_766_000_000_000,
  messageTime: 1_766_000_000_000,
  busIMEI: '357000000000001',
};

function makeClient(responses: readonly MockHandler[]) {
  const mock = captureFetch(responses);
  return { client: new InfobusClient({ fetch: mock.fetch }), calls: mock.calls };
}

describe('withContracts: strict', () => {
  it('отсекает невалидный id до сети', () => {
    const { client, calls } = makeClient([jsonResponse([])]);
    const strict = withContracts(client, { mode: 'strict' });

    expect(() => strict.prediction(-1, 472)).toThrow(PreconditionViolationError);
    expect(calls).toHaveLength(0);
  });

  it('ловит постусловие на испорченном ответе', async () => {
    const { client, calls } = makeClient([jsonResponse({ count: 3 })]);
    const strict = withContracts(client, { mode: 'strict' });

    await expect(strict.routeAmount(6)).rejects.toBeInstanceOf(PostconditionViolationError);
    expect(calls).toHaveLength(1);
  });

  it('пропускает корректный ответ', async () => {
    const { client } = makeClient([jsonResponse(45)]);
    const strict = withContracts(client, { mode: 'strict' });

    await expect(strict.routeAmount(6)).resolves.toBe(45);
  });

  it('проверяет список прогнозов', async () => {
    const { client } = makeClient([jsonResponse([PREDICTION_ROW])]);
    const strict = withContracts(client, { mode: 'strict' });

    await expect(strict.prediction(6, 472)).resolves.toEqual([PREDICTION_ROW]);
  });

  it('проверяет синхронный метод', () => {
    const { client } = makeClient([]);
    const strict = withContracts(client, { mode: 'strict' });

    expect(() =>
      strict.timetableUrl({
        cityId: 6,
        stationId: 472,
        directionForward: true,
        stationName: '   ',
      }),
    ).toThrow(PreconditionViolationError);
  });
});

describe('withContracts: warn и audit', () => {
  it('warn не бросает и зовёт onViolation', async () => {
    const violations: ContractViolationError[] = [];
    const { client } = makeClient([jsonResponse({ count: 3 })]);
    const warn = withContracts(client, {
      mode: 'warn',
      onViolation: (error) => violations.push(error),
    });

    await expect(warn.routeAmount(6)).resolves.toEqual({ count: 3 });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toBeInstanceOf(PostconditionViolationError);
    expect(violations[0]?.contractName).toBe('routeAmount');
  });

  it('audit не бросает и тоже зовёт onViolation', async () => {
    const violations: ContractViolationError[] = [];
    const { client } = makeClient([jsonResponse({ count: 3 })]);
    const audited = withContracts(client, {
      mode: 'audit',
      onViolation: (error) => violations.push(error),
    });

    await expect(audited.routeAmount(6)).resolves.toEqual({ count: 3 });
    expect(violations).toHaveLength(1);
  });
});

describe('withContracts: off', () => {
  it('не выполняет предикаты и не бросает', async () => {
    const original = SPECS.routeAmount;
    let checks = 0;
    const counter = condition(
      () => {
        checks += 1;
        return true;
      },
      { name: 'counter' },
    );
    SPECS.routeAmount = { pre: [counter], post: [counter] };

    try {
      const offMock = captureFetch([jsonResponse({ count: 3 })]);
      const off = withContracts(new InfobusClient({ fetch: offMock.fetch }), { mode: 'off' });

      await expect(off.routeAmount(6)).resolves.toEqual({ count: 3 });
      expect(checks).toBe(0);

      // тот же счётчик в strict доказывает, что он вообще вызывается
      const strictMock = captureFetch([jsonResponse(45)]);
      const strict = withContracts(new InfobusClient({ fetch: strictMock.fetch }), {
        mode: 'strict',
      });

      await expect(strict.routeAmount(6)).resolves.toBe(45);
      expect(checks).toBe(2);
    } finally {
      SPECS.routeAmount = original;
    }
  });
});

describe('withContracts: фильтры и проброс', () => {
  it('only оборачивает только перечисленные методы', async () => {
    const { client, calls } = makeClient([jsonResponse([])]);
    const only = withContracts(client, { mode: 'strict', only: ['routeAmount'] });

    await expect(only.prediction(-1, 472)).resolves.toEqual([]);
    expect(calls).toHaveLength(1);
    expect(() => only.routeAmount(-1)).toThrow(PreconditionViolationError);
  });

  it('skip убирает методы из обёртки', async () => {
    const { client, calls } = makeClient([jsonResponse([])]);
    const skipped = withContracts(client, { mode: 'strict', skip: ['prediction'] });

    await expect(skipped.prediction(-1, 472)).resolves.toEqual([]);
    expect(calls).toHaveLength(1);
    expect(() => skipped.routeAmount(-1)).toThrow(PreconditionViolationError);
  });

  it('обычные вызовы возвращают те же данные, core пробрасывается как есть', async () => {
    const routes = [{ busreportRouteId: 15, routeNumber: '1' }];
    const { client, calls } = makeClient([jsonResponse([]), jsonResponse(routes)]);
    const wrapped = withContracts(client);

    expect(wrapped).toBeInstanceOf(InfobusClient);
    expect(wrapped.core).toBe(client.core);
    await expect(wrapped.allCities()).resolves.toEqual([]);
    await expect(wrapped.routes(6)).resolves.toEqual(routes);
    expect(calls[0]?.url).toBe('https://infobus.kz/cities?lang=ru');
    expect(calls[1]?.url).toBe('https://infobus.kz/cities/6/routes?lang=ru');
  });

  it('неизвестное имя метода в only/skip — ошибка, а не тихий пропуск', () => {
    const { client } = makeClient([]);

    expect(() => withContracts(client, { only: ['nope'] })).toThrow(TypeError);
    expect(() => withContracts(client, { skip: ['predictionn'] })).toThrow(TypeError);
  });
});
