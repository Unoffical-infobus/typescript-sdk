import { describe, expect, it } from 'vitest';

import { HttpCore, InfobusApiError, InfobusError, InfobusParseError } from '../src/index';
import { captureFetch, textResponse } from './helpers/mockFetch';

/** Голова русского бандла дословно — эскейпы должны дойти до вызывающего как есть. */
const RU_SNIPPET = [
  '',
  'ArrivalPoint = \\u041F\\u0443\\u043D\\u043A\\u0442 \\u043D\\u0430\\u0437\\u043D\\u0430\\u0447\\u0435\\u043D\\u0438\\u044F',
  '',
  'Filling=\\u0417\\u0430\\u043F\\u043E\\u043B\\u043D\\u0435\\u043D\\u043D\\u043E\\u0441\\u0442\\u044C',
].join('\n');

const OCTET_STREAM = 'application/octet-stream';

describe('HttpCore#getText: запрос', () => {
  it('делает GET с accept text/plain и отдаёт тело строкой', async () => {
    const { fetch, calls } = captureFetch([textResponse(RU_SNIPPET, 200, OCTET_STREAM)]);
    const core = new HttpCore({ fetch });

    await expect(core.getText('/bundle/Messages_ru.properties')).resolves.toBe(RU_SNIPPET);

    const call = calls[0]!;
    expect(call.url).toBe('https://infobus.kz/bundle/Messages_ru.properties');
    expect(call.init?.method).toBe('GET');
    expect(call.init?.headers).toEqual({ accept: 'text/plain' });
    expect(call.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('кодирует query и пропускает undefined — как url()', async () => {
    const { fetch, calls } = captureFetch([textResponse('Route = R')]);
    const core = new HttpCore({ fetch });

    await core.getText('/bundle/Messages.properties', { _: 1766313600000, lang: undefined });

    expect(calls[0]?.url).toBe('https://infobus.kz/bundle/Messages.properties?_=1766313600000');
  });
});

describe('HttpCore#getText: тело', () => {
  it('не трогает \\uXXXX: эскейпы остаются текстом', async () => {
    const { fetch } = captureFetch([textResponse(RU_SNIPPET, 200, OCTET_STREAM)]);
    const core = new HttpCore({ fetch });

    const text = await core.getText('/bundle/Messages_ru.properties');

    expect(text).toContain('\\u041F\\u0443\\u043D\\u043A\\u0442');
    expect(text).not.toContain('Пункт');
  });

  it('не падает на не-JSON: parse не участвует', async () => {
    const { fetch } = captureFetch([textResponse('<html>oops</html>', 200, 'text/html')]);
    const core = new HttpCore({ fetch });

    const promise = core.getText('/bundle/Messages_en.properties');

    await expect(promise).resolves.toBe('<html>oops</html>');
    await expect(promise).resolves.toBeTypeOf('string');
  });

  it('пустое тело — пустая строка, не ошибка', async () => {
    const { fetch } = captureFetch([textResponse('', 200, OCTET_STREAM)]);
    const core = new HttpCore({ fetch });

    await expect(core.getText('/bundle/Messages_kk.properties')).resolves.toBe('');
  });
});

describe('HttpCore#getText: ошибки', () => {
  it('не-2xx → InfobusApiError с телом в body и текстом в detail', async () => {
    const body = '404 page not found';
    const { fetch } = captureFetch([textResponse(body, 404)]);
    const core = new HttpCore({ fetch });

    const error = (await core
      .getText('/bundle/Messages_fr.properties')
      .catch((caught: unknown) => caught)) as InfobusApiError;

    expect(error).toBeInstanceOf(InfobusApiError);
    expect(error).toBeInstanceOf(InfobusError);
    expect(error).not.toBeInstanceOf(InfobusParseError);
    expect(error.status).toBe(404);
    expect(error.body).toBe(body);
    expect(error.detail).toBe(body);
    expect(error.url).toBe('https://infobus.kz/bundle/Messages_fr.properties');
  });

  it('HTML от nginx сохраняется в body целиком, в detail — обрезанным', async () => {
    const html = `<html><head><title>404 Not Found</title></head><body>${'x'.repeat(400)}</body></html>`;
    const { fetch } = captureFetch([textResponse(html, 404, 'text/html')]);
    const core = new HttpCore({ fetch });

    const error = (await core
      .getText('/closedroads/cr/api/v1/roads/')
      .catch((caught: unknown) => caught)) as InfobusApiError;

    expect(error.status).toBe(404);
    expect(error.body).toBe(html);
    expect(error.detail).toHaveLength(201); // 200 символов + многоточие
  });

  it('обрывает запрос по таймауту так же, как get', async () => {
    const { fetch } = captureFetch([
      (call) =>
        new Promise<never>((_resolve, reject) => {
          call.init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    ]);
    const core = new HttpCore({ fetch, timeoutMs: 5 });

    const error = (await core
      .getText('/bundle/Messages_ru.properties')
      .catch((caught: unknown) => caught)) as InfobusApiError;

    expect(error).toBeInstanceOf(InfobusApiError);
    expect(error.status).toBe(0);
    expect(error.detail).toBe('Request timed out after 5 ms');
  });

  it('обрыв сети — InfobusError без статуса', async () => {
    const { fetch } = captureFetch([new Error('ECONNRESET')]);
    const core = new HttpCore({ fetch });

    const promise = core.getText('/bundle/Messages_ru.properties');

    await expect(promise).rejects.toBeInstanceOf(InfobusError);
    await expect(promise).rejects.not.toBeInstanceOf(InfobusApiError);
    await expect(promise).rejects.toThrow(
      'Network request to https://infobus.kz/bundle/Messages_ru.properties failed',
    );
  });
});
