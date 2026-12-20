import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { getMessages, getMessagesParsed } from '../src/api/i18n';
import { HttpCore, InfobusApiError } from '../src/index';
import type { Lang } from '../src/index';
import { captureFetch, textResponse } from './helpers/mockFetch';

const OCTET_STREAM = 'application/octet-stream';

/** Голова русского бандла дословно — `docs/60-appendix/verbatim/get-bundle-Messages_ru.properties`. */
const RU_SNIPPET = [
  '',
  'ArrivalPoint = \\u041F\\u0443\\u043D\\u043A\\u0442 \\u043D\\u0430\\u0437\\u043D\\u0430\\u0447\\u0435\\u043D\\u0438\\u044F',
  '',
  'Filling=\\u0417\\u0430\\u043F\\u043E\\u043B\\u043D\\u0435\\u043D\\u043D\\u043E\\u0441\\u0442\\u044C',
].join('\n');

/** Полный английский бандл со всеми 38 ключами, снят 2026-12-20. */
function bundle(lang: 'ru' | 'en'): string {
  return readFileSync(new URL(`./fixtures/Messages_${lang}.properties`, import.meta.url), 'utf8');
}

describe('getMessages: URL по языкам', () => {
  it.each(['ru', 'kk', 'en'] as const)('%s идёт на свой файл бандла', async (lang) => {
    const { fetch, calls } = captureFetch([textResponse('', 200, OCTET_STREAM)]);
    const core = new HttpCore({ fetch });

    await getMessages(core, lang);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`https://infobus.kz/bundle/Messages_${lang}.properties`);
    expect(calls[0]?.init?.method).toBe('GET');
  });

  it('не добавляет кэш-бастер и не шлёт ?lang=', async () => {
    const { fetch, calls } = captureFetch([textResponse('', 200, OCTET_STREAM)]);

    await getMessages(new HttpCore({ fetch }), 'ru');

    expect(calls[0]?.url).not.toContain('?');
    expect(calls[0]?.url).not.toContain('lang=');
    expect(calls[0]?.url).not.toContain('_=');
  });

  it('идёт через текстовый геттер, а не JSON: accept text/plain', async () => {
    const { fetch, calls } = captureFetch([textResponse('', 200, OCTET_STREAM)]);

    await getMessages(new HttpCore({ fetch }), 'en');

    expect(calls[0]?.init?.headers).toEqual({ accept: 'text/plain' });
  });
});

describe('getMessages: тело как есть', () => {
  it('русский бандл не декодируется: \\uXXXX остаются', async () => {
    const { fetch } = captureFetch([textResponse(RU_SNIPPET, 200, OCTET_STREAM)]);

    const text = await getMessages(new HttpCore({ fetch }), 'ru');

    expect(text).toBe(RU_SNIPPET);
    expect(text).toContain('\\u041F');
    expect(text).not.toContain('Пункт');
  });

  it('octet-stream не считается ошибкой разбора', async () => {
    const { fetch } = captureFetch([textResponse(RU_SNIPPET, 200, OCTET_STREAM)]);

    await expect(getMessages(new HttpCore({ fetch }), 'ru')).resolves.toBeTypeOf('string');
  });

  it('несуществующий язык — InfobusApiError 404', async () => {
    const { fetch } = captureFetch([textResponse('404 page not found', 404)]);

    const error = (await getMessages(new HttpCore({ fetch }), 'fr' as unknown as Lang).catch(
      (caught: unknown) => caught,
    )) as InfobusApiError;

    expect(error).toBeInstanceOf(InfobusApiError);
    expect(error.status).toBe(404);
    expect(error.url).toBe('https://infobus.kz/bundle/Messages_fr.properties');
    expect(error.detail).toBe('404 page not found');
  });
});

describe('getMessagesParsed', () => {
  it('отдаёт 38 ключей из русского бандла с декодированными значениями', async () => {
    const { fetch } = captureFetch([textResponse(bundle('ru'), 200, OCTET_STREAM)]);

    const messages = await getMessagesParsed(new HttpCore({ fetch }), 'ru');

    expect(Object.keys(messages)).toHaveLength(38);
    expect(messages['ArrivalPoint']).toBe('Пункт назначения');
    expect(messages['LastSyncAt']).toBe('Информация актуальна на');
    expect(messages['total']).toBe('всего');
    for (const value of Object.values(messages)) {
      expect(value).not.toContain('\\u');
    }
  });

  it('английский бандл разбирается без эскейпов', async () => {
    const { fetch } = captureFetch([textResponse(bundle('en'), 200, OCTET_STREAM)]);

    const messages = await getMessagesParsed(new HttpCore({ fetch }), 'en');

    expect(Object.keys(messages)).toHaveLength(38);
    expect(messages['Filling']).toBe('Filling');
  });

  it('ходит тем же URL бандла', async () => {
    const { fetch, calls } = captureFetch([textResponse(bundle('ru'), 200, OCTET_STREAM)]);

    await getMessagesParsed(new HttpCore({ fetch }), 'kk');

    expect(calls[0]?.url).toBe('https://infobus.kz/bundle/Messages_kk.properties');
  });
});
