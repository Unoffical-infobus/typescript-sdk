import { describe, expect, it } from 'vitest';

import { findPath } from '../src/api/path';
import { HttpCore, InfobusApiError, InfobusError } from '../src/index';
import type { PathOption } from '../src/types/path';
import { captureFetch, textResponse } from './helpers/mockFetch';

const JSON_UTF8 = 'application/json; charset=utf-8';

/** Дословный `/cities/6/pathsbwpoints`: Семей, три варианта (прямой и два с пересадкой). */
const PATH_SEMEY =
  '[[{"departure_stop":{"id":816,"name":"Университет.","location":{"lat":50.41237,"lng":80.23533}},"arrival_stop":{"id":1375,"name":"ЖК Асыл","location":{"lat":50.45352,"lng":80.26233}},"route":{"id":15,"name":"Мясокомбинат - ТЛЦ Северный","number":"1"},"num_stops":24}],[{"departure_stop":{"id":448,"name":"Университет","location":{"lat":50.41246,"lng":80.23552}},"arrival_stop":{"id":779,"name":"Международный автовокзал","location":{"lat":50.44686,"lng":80.27481}},"route":{"id":128,"name":"Туб. диспансер - 10-ый пер. Юности","number":"10"},"num_stops":16},{"departure_stop":{"id":779,"name":"Международный автовокзал","location":{"lat":50.44686,"lng":80.27481}},"arrival_stop":{"id":468,"name":"Пос. энергетик","location":{"lat":50.45014,"lng":80.26304}},"route":{"id":125,"name":"ЖД Вокзал - Карагайлы","number":"45"},"num_stops":9}],[{"departure_stop":{"id":816,"name":"Университет.","location":{"lat":50.41237,"lng":80.23533}},"arrival_stop":{"id":1185,"name":"ТЛЦ Северный","location":{"lat":50.45202,"lng":80.25707}},"route":{"id":15,"name":"Мясокомбинат - ТЛЦ Северный","number":"1"},"num_stops":25},{"departure_stop":{"id":1185,"name":"ТЛЦ Северный","location":{"lat":50.45202,"lng":80.25707}},"arrival_stop":{"id":468,"name":"Пос. энергетик","location":{"lat":50.45014,"lng":80.26304}},"route":{"id":125,"name":"ЖД Вокзал - Карагайлы","number":"45"},"num_stops":1}]]';

/** Дословное тело валидатора на запрос без параметров. */
const GO_VALIDATOR_400 =
  "{\"code\":400,\"error\":\"Key: 'BetweenPointsOptions.SourceLat' Error:Field validation for 'SourceLat' failed on the 'required' tag\\nKey: 'BetweenPointsOptions.SourceLng' Error:Field validation for 'SourceLng' failed on the 'required' tag\\nKey: 'BetweenPointsOptions.TargetLat' Error:Field validation for 'TargetLat' failed on the 'required' tag\\nKey: 'BetweenPointsOptions.TargetLng' Error:Field validation for 'TargetLng' failed on the 'required' tag\"}";

const FROM = { lat: 50.41237, lng: 80.23533 };
const TO = { lat: 50.45352, lng: 80.26233 };

describe('findPath: URL и query', () => {
  it('передаёт ровно sourceLat/sourceLng/targetLat/targetLng и без lang', async () => {
    const { fetch, calls } = captureFetch([textResponse(PATH_SEMEY, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    await findPath(core, 6, FROM, TO);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      'https://infobus.kz/cities/6/pathsbwpoints?sourceLat=50.41237&sourceLng=80.23533&targetLat=50.45352&targetLng=80.26233',
    );
    expect(calls[0]?.url).not.toContain('lang=');
  });

  it('координаты не округляет и не переставляет местами', async () => {
    const { fetch, calls } = captureFetch([textResponse('[]', 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    await findPath(core, 6, { lat: 50.412371234, lng: 80.999999 }, { lat: -0.5, lng: 179.99 });

    expect(calls[0]?.url).toBe(
      'https://infobus.kz/cities/6/pathsbwpoints?sourceLat=50.412371234&sourceLng=80.999999&targetLat=-0.5&targetLng=179.99',
    );
  });
});

describe('findPath: тело ответа', () => {
  it('отдаёт варианты как есть: три цепочки разной длины', async () => {
    const { fetch } = captureFetch([textResponse(PATH_SEMEY, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const options = await findPath(core, 6, FROM, TO);

    expect(options).toEqual(JSON.parse(PATH_SEMEY) as PathOption[]);
    expect(options.map((steps) => steps.length)).toEqual([1, 2, 2]);
  });

  it('в пересадке остановка стыкуется по id, координаты на ключе lng', async () => {
    const { fetch } = captureFetch([textResponse(PATH_SEMEY, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const [, transfer] = await findPath(core, 6, FROM, TO);

    expect(transfer?.[0]?.arrival_stop.id).toBe(779);
    expect(transfer?.[1]?.departure_stop.id).toBe(779);
    expect(transfer?.[0]?.arrival_stop.location).toEqual({ lat: 50.44686, lng: 80.27481 });
    expect(transfer?.[0]?.arrival_stop.location).not.toHaveProperty('lon');
  });

  it('route.number остаётся строкой, num_stops — числом', async () => {
    const { fetch } = captureFetch([textResponse(PATH_SEMEY, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const [direct] = await findPath(core, 6, FROM, TO);
    const step = direct?.[0];

    expect(step?.route).toEqual({ id: 15, name: 'Мясокомбинат - ТЛЦ Северный', number: '1' });
    expect(step?.num_stops).toBe(24);
    expect(typeof step?.num_stops).toBe('number');
  });

  it('пустой массив — «не проложилось», а не null', async () => {
    const { fetch } = captureFetch([textResponse('[]', 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const options = await findPath(core, 6, FROM, TO);

    expect(Array.isArray(options)).toBe(true);
    expect(options).toEqual([]);
  });
});

describe('findPath: ошибки сервера', () => {
  it('400 валидатора пробрасывается как InfobusApiError с телом', async () => {
    const { fetch } = captureFetch([textResponse(GO_VALIDATOR_400, 400, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const promise = findPath(core, 6, FROM, TO);

    await expect(promise).rejects.toBeInstanceOf(InfobusApiError);
    await expect(promise).rejects.toMatchObject({
      status: 400,
      code: 400,
      body: GO_VALIDATOR_400,
    });
    await expect(promise).rejects.toThrow(/'SourceLat' failed on the 'required' tag/);
  });

  it('нечисловой cityId — 400', async () => {
    const { fetch } = captureFetch([
      textResponse(
        '{"code":400,"error":"strconv.ParseInt: parsing \\"abc\\": invalid syntax"}',
        400,
      ),
    ]);
    const core = new HttpCore({ fetch });

    await expect(findPath(core, Number.NaN, FROM, TO)).rejects.toMatchObject({
      status: 400,
      code: 400,
    });
  });
});

describe('findPath: валидация координат до запроса', () => {
  const broken: ReadonlyArray<
    readonly [name: string, point: { lat: number; lng: number }, field: string]
  > = [
    ['широта NaN', { lat: Number.NaN, lng: 80.23533 }, 'sourceLat'],
    ['долгота Infinity', { lat: 50.41237, lng: Number.POSITIVE_INFINITY }, 'sourceLng'],
    ['широта больше 90', { lat: 95, lng: 80.23533 }, 'sourceLat'],
    ['долгота больше 180', { lat: 50.41237, lng: 200 }, 'sourceLng'],
  ];

  for (const [name, point, field] of broken) {
    it(`бросает InfobusError и не ходит в сеть: ${name}`, async () => {
      const { fetch, calls } = captureFetch([textResponse('[]', 200, JSON_UTF8)]);
      const core = new HttpCore({ fetch });

      const promise = findPath(core, 6, point, TO);

      await expect(promise).rejects.toBeInstanceOf(InfobusError);
      await expect(promise).rejects.toThrow(field);
      expect(calls).toHaveLength(0);
    });
  }

  it('ругается и на точку назначения, называя её поле', async () => {
    const { fetch, calls } = captureFetch([textResponse('[]', 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const promise = findPath(core, 6, FROM, { lat: -90.5, lng: 80.26233 });

    await expect(promise).rejects.toThrow(/targetLat/);
    expect(calls).toHaveLength(0);
  });

  it('граничные значения принимает', async () => {
    const { fetch, calls } = captureFetch([textResponse('[]', 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    await findPath(core, 6, { lat: 90, lng: -180 }, { lat: -90, lng: 180 });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      'https://infobus.kz/cities/6/pathsbwpoints?sourceLat=90&sourceLng=-180&targetLat=-90&targetLng=180',
    );
  });
});
