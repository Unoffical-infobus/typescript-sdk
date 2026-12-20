import { describe, expect, it } from 'vitest';

import { getPrediction } from '../src/api/prediction';
import { HttpCore, InfobusApiError } from '../src/index';
import type { Prediction } from '../src/types/prediction';
import { captureFetch, textResponse } from './helpers/mockFetch';

const JSON_UTF8 = 'application/json; charset=utf-8';

/** Дословный `/cities/6/stations/472/prediction`: Семей, четыре записи, снят 2026-12-20. */
const PREDICTION_472 =
  '[{"avgSpeed":19,"busIMEI":"860103065306699","distance":385,"generatedTime":1797767368000,"mainPrediction":true,"messageTime":1797767368000,"prediction":72,"reverse":true,"routeId":15,"speed":33,"stationId":472},{"avgSpeed":20,"busIMEI":"863151075598935","distance":194,"generatedTime":1797767373000,"mainPrediction":true,"messageTime":1797767373000,"prediction":35,"reverse":true,"routeId":54,"speed":0,"stationId":472},{"avgSpeed":24,"busIMEI":"863591023118908","distance":879,"generatedTime":1797767407000,"mainPrediction":true,"messageTime":1797767407000,"prediction":149,"reverse":true,"routeId":102,"speed":-1,"stationId":472},{"avgSpeed":22,"busIMEI":"868204009313031","distance":164,"generatedTime":1797767401000,"mainPrediction":true,"messageTime":1797767401000,"prediction":26,"reverse":true,"routeId":109,"speed":14,"stationId":472}]';

/** Дословный `/cities/16/stations/1158/prediction`: Актау, одна запись. */
const PREDICTION_1158 =
  '[{"avgSpeed":7,"busIMEI":"863051062830806","distance":1772,"generatedTime":1797767366000,"mainPrediction":true,"messageTime":1797767366000,"prediction":896,"reverse":true,"routeId":44,"speed":-1,"stationId":1158}]';

const GO_PARSE_400 = '{"code":400,"error":"strconv.ParseInt: parsing \\"abc\\": invalid syntax"}';
const GO_PARSE_500 = '{"code":500,"error":"strconv.ParseInt: parsing \\"abc\\": invalid syntax"}';

describe('getPrediction: URL и запрос', () => {
  it('идёт по остановке города и не передаёт lang', async () => {
    const { fetch, calls } = captureFetch([textResponse(PREDICTION_472, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    await getPrediction(core, 6, 472);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/stations/472/prediction');
    expect(calls[0]?.init?.method).toBe('GET');
    expect(calls[0]?.url).not.toContain('lang=');
    expect(calls[0]?.url).not.toContain('?');
  });

  it('подставляет город и остановку из аргументов', async () => {
    const { fetch, calls } = captureFetch([textResponse(PREDICTION_1158, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    await getPrediction(core, 16, 1158);

    expect(calls[0]?.url).toBe('https://infobus.kz/cities/16/stations/1158/prediction');
  });
});

describe('getPrediction: тело ответа', () => {
  it('отдаёт записи ровно как пришёл сервер', async () => {
    const { fetch } = captureFetch([textResponse(PREDICTION_472, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const predictions = await getPrediction(core, 6, 472);

    expect(predictions).toEqual(JSON.parse(PREDICTION_472) as Prediction[]);
    expect(predictions).toHaveLength(4);
  });

  it('единицы не пересчитывает: секунды, метры, км/ч, unix-ms', async () => {
    const { fetch } = captureFetch([textResponse(PREDICTION_472, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const [first] = await getPrediction(core, 6, 472);

    expect(first).toMatchObject({
      routeId: 15,
      stationId: 472,
      prediction: 72,
      distance: 385,
      avgSpeed: 19,
      busIMEI: '860103065306699',
      reverse: true,
      mainPrediction: true,
    });
    // generatedTime — миллисекунды: 13 цифр, а не 10
    expect(String(first?.generatedTime)).toHaveLength(13);
  });

  it('speed: -1 остаётся -1 и не превращается в null или 0', async () => {
    const { fetch } = captureFetch([textResponse(PREDICTION_472, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const predictions = await getPrediction(core, 6, 472);
    const unknown = predictions.filter((row) => row.routeId === 102);

    expect(unknown).toHaveLength(1);
    expect(unknown[0]?.speed).toBe(-1);
  });

  it('порядок записей не сортирует: сервер прислал 72, 35, 149, 26', async () => {
    const { fetch } = captureFetch([textResponse(PREDICTION_472, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const predictions = await getPrediction(core, 6, 472);

    expect(predictions.map((row) => row.prediction)).toEqual([72, 35, 149, 26]);
  });

  it('одна запись на остановку — тоже массив', async () => {
    const { fetch } = captureFetch([textResponse(PREDICTION_1158, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const predictions = await getPrediction(core, 16, 1158);

    expect(predictions).toHaveLength(1);
    expect(predictions[0]).toMatchObject({ routeId: 44, prediction: 896, distance: 1772 });
  });

  it('пустой массив — норма, а не null', async () => {
    const { fetch } = captureFetch([textResponse('[]', 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const predictions = await getPrediction(core, 6, 999999);

    expect(Array.isArray(predictions)).toBe(true);
    expect(predictions).toEqual([]);
  });
});

describe('getPrediction: ошибки', () => {
  it('нечисловой stationId — 400 с Go-телом', async () => {
    const { fetch } = captureFetch([textResponse(GO_PARSE_400, 400, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const promise = getPrediction(core, 6, Number.NaN);

    await expect(promise).rejects.toBeInstanceOf(InfobusApiError);
    await expect(promise).rejects.toMatchObject({
      status: 400,
      code: 400,
      detail: 'strconv.ParseInt: parsing "abc": invalid syntax',
    });
  });

  it('500 пробрасывает как есть', async () => {
    const { fetch } = captureFetch([textResponse(GO_PARSE_500, 500, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    await expect(getPrediction(core, 6, 472)).rejects.toMatchObject({ status: 500, code: 500 });
  });
});
