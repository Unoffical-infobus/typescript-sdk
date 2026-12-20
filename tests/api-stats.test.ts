import { describe, expect, it } from 'vitest';

import { sendRouteView, sendStationView } from '../src/api/stats';
import { HttpCore, InfobusApiError, InfobusError } from '../src/index';
import type { RouteViewStat, StationViewStat } from '../src/types/stats';
import { captureFetch, textResponse } from './helpers/mockFetch';

/** Маршрут 15 Семея: номер `1`, название «Мясокомбинат - ТЛЦ Северный». */
const ROUTE_VIEW = {
  cid: 6,
  rid: 15,
  rn: '1 - Мясокомбинат - ТЛЦ Северный',
  t: 'web',
} as const satisfies RouteViewStat;

/** Остановка 472: имя как есть, с хвостом. */
const STATION_VIEW = {
  cid: 6,
  sid: 472,
  sn: 'Мясокомбинат (3)',
  t: 'web',
} as const satisfies StationViewStat;

const FORM = 'application/x-www-form-urlencoded; charset=UTF-8';

function formOf(body: string | undefined): Array<[string, string]> {
  return [...new URLSearchParams(body ?? '').entries()];
}

describe('sendRouteView', () => {
  it('шлёт форму на /statistic/add с t=web', async () => {
    const { fetch, calls } = captureFetch([textResponse('{}', 200, 'application/json')]);
    const core = new HttpCore({ fetch });

    await expect(sendRouteView(core, ROUTE_VIEW)).resolves.toBeUndefined();

    const call = calls[0]!;
    expect(call.url).toBe('https://infobus.kz/statistic/add');
    expect(call.init?.method).toBe('POST');
    expect(call.init?.headers?.['content-type']).toBe(FORM);
    expect(formOf(call.init?.body)).toEqual([
      ['cid', '6'],
      ['rid', '15'],
      ['rn', '1 - Мясокомбинат - ТЛЦ Северный'],
      ['t', 'web'],
    ]);
  });

  it('не пускает rid/rn в query и не шлёт JSON', async () => {
    const { fetch, calls } = captureFetch([textResponse('{}', 200, 'application/json')]);

    await sendRouteView(new HttpCore({ fetch }), ROUTE_VIEW);

    const call = calls[0]!;
    expect(call.url).not.toContain('?');
    expect(call.init?.body?.trimStart().startsWith('{')).toBe(false);
  });

  it('t — константа web, что бы ни лежало во входе', async () => {
    const { fetch, calls } = captureFetch([textResponse('{}', 200, 'application/json')]);
    const lie = { ...ROUTE_VIEW, t: 'mobile' } as unknown as RouteViewStat;

    await sendRouteView(new HttpCore({ fetch }), lie);

    expect(formOf(calls[0]?.init?.body)).toContainEqual(['t', 'web']);
  });

  it('без rid бросает InfobusError до запроса', async () => {
    const { fetch, calls } = captureFetch([]);
    const broken = { cid: 6, rn: '1 - Мясокомбинат' } as RouteViewStat;

    const promise = sendRouteView(new HttpCore({ fetch }), broken);

    await expect(promise).rejects.toBeInstanceOf(InfobusError);
    await expect(promise).rejects.not.toBeInstanceOf(InfobusApiError);
    await expect(promise).rejects.toThrow(/sendRouteView: rid/);
    expect(calls).toHaveLength(0);
  });

  it('NaN в rid — тоже InfobusError, а не форма с мусором', async () => {
    const { fetch, calls } = captureFetch([]);

    await expect(
      sendRouteView(new HttpCore({ fetch }), { ...ROUTE_VIEW, rid: Number.NaN }),
    ).rejects.toThrow(/rid must be a positive integer/);
    expect(calls).toHaveLength(0);
  });

  it('не-2xx превращается в InfobusApiError', async () => {
    const { fetch } = captureFetch([textResponse('404 page not found', 404)]);

    await expect(sendRouteView(new HttpCore({ fetch }), ROUTE_VIEW)).rejects.toMatchObject({
      status: 404,
      detail: '404 page not found',
      url: 'https://infobus.kz/statistic/add',
    });
  });
});

describe('sendStationView', () => {
  it('шлёт форму с sid/sn и t=web', async () => {
    const { fetch, calls } = captureFetch([textResponse('{}', 200, 'application/json')]);

    await sendStationView(new HttpCore({ fetch }), STATION_VIEW);

    const call = calls[0]!;
    expect(call.url).toBe('https://infobus.kz/statistic/add');
    expect(call.init?.headers?.['content-type']).toBe(FORM);
    expect(formOf(call.init?.body)).toEqual([
      ['cid', '6'],
      ['sid', '472'],
      ['sn', 'Мясокомбинат (3)'],
      ['t', 'web'],
    ]);
  });

  it('без sid бросает InfobusError до запроса', async () => {
    const { fetch, calls } = captureFetch([]);
    const broken = { cid: 6, sn: 'Мясокомбинат (3)' } as StationViewStat;

    const promise = sendStationView(new HttpCore({ fetch }), broken);

    await expect(promise).rejects.toBeInstanceOf(InfobusError);
    await expect(promise).rejects.toThrow(/sendStationView: sid/);
    expect(calls).toHaveLength(0);
  });

  it('нечисловой sid не уходит на сервер', async () => {
    const { fetch, calls } = captureFetch([]);

    await expect(
      sendStationView(new HttpCore({ fetch }), {
        ...STATION_VIEW,
        sid: Number.NaN,
      }),
    ).rejects.toThrow(/sid must be a positive integer/);
    expect(calls).toHaveLength(0);
  });

  it('не-2xx превращается в InfobusApiError', async () => {
    const { fetch } = captureFetch([textResponse('{}', 500, 'application/json')]);

    await expect(sendStationView(new HttpCore({ fetch }), STATION_VIEW)).rejects.toBeInstanceOf(
      InfobusApiError,
    );
  });
});
