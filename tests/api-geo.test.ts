import { describe, expect, it } from 'vitest';

import { getAllCities, getCities, getCity, getCountries } from '../src/api/geo';
import { HttpCore } from '../src/core';
import { InfobusApiError } from '../src/errors';
import type { City, CityDetail, Country } from '../src/types/geo';
import { captureFetch, jsonResponse } from './helpers/mockFetch';

/** `GET /api/countries` дословно — вербатим `get-countries-lang-ru.json`. */
const COUNTRIES: Country[] = [
  { id: 1, code: 'KZ', name: 'Казахстан' },
  { id: 2, code: 'RU', name: 'Россия' },
  { id: 3, code: 'UA', name: 'Україна' },
  { id: 4, code: 'AA', name: 'Организации' },
];

/** `GET /api/countries/1/cities` дословно — вербатим `get-countries-1-cities-lang-ru.json`. */
const KZ_CITIES: City[] = [
  { id: 1, name: 'Астана', serviceURL: 'https://infobus.kz' },
  { id: 55, name: 'Абайская область', serviceURL: 'https://infobus.kz' },
  { id: 16, name: 'Актау', serviceURL: 'https://infobus.kz' },
  { id: 47, name: 'Аягоз', serviceURL: 'https://infobus.kz' },
  { id: 13, name: 'Кокшетау', serviceURL: 'https://infobus.kz' },
  { id: 7, name: 'Костанай', serviceURL: 'https://infobus.kz' },
  { id: 45, name: 'Кульсары', serviceURL: 'https://infobus.kz' },
  { id: 23, name: 'Петропавловск', serviceURL: 'https://infobus.kz' },
  { id: 48, name: 'Риддер', serviceURL: 'https://infobus.kz' },
  { id: 6, name: 'Семей', serviceURL: 'https://infobus.kz' },
  { id: 2, name: 'Талдыкорган', serviceURL: 'https://infobus.kz' },
  { id: 54, name: 'Ескельдинский район', serviceURL: 'https://infobus.kz' },
  { id: 4, name: 'Щучинск', serviceURL: 'https://infobus.kz' },
];

/** `GET /cities/6` дословно — вербатим `get-cities-6-lang-ru.json`. */
const SEMEY: CityDetail = {
  id: 6,
  name: 'Семей',
  lat: 50.4166,
  lon: 80.2562,
  mapZoom: 13,
  mapLayers: ['2gis', 'osm'],
  message:
    'Құрметті пайдаланушылар! iPhone иелері қолданбаның 2.2 нұсқасын орнатуы қажет. Ол үшін қазіргі орнатылған нұсқаны жойып, қайта орнатыңыз. Егер сізде 2.2 нұсқасы орнатулы болса, ешқандай әрекет жасаудың қажеті жоқ. \nУважаемые пользователи! Владельцам iPhone необходимо установить версию приложения 2.2, для это удалите уже установленное и установите заново. Если у вас версия 2.2 ничего делать не нужно.',
  displayMessage: false,
};

/** Самая короткая запись `GET /cities` — город 50 без баннера. */
const KRG: CityDetail = {
  id: 50,
  name: 'Bus Service KRG',
  lat: 49.8064,
  lon: 73.0855,
  mapZoom: 12,
  mapLayers: ['2gis', 'osm'],
  message: '',
  displayMessage: false,
};

const GO_PARSE_500 = '{"code":500,"error":"strconv.ParseInt: parsing \\"abc\\": invalid syntax"}';

function coreWith(responses: Parameters<typeof captureFetch>[0]): {
  core: HttpCore;
  calls: { url: string }[];
} {
  const capture = captureFetch(responses);
  return { core: new HttpCore({ fetch: capture.fetch }), calls: capture.calls };
}

describe('getCountries', () => {
  it('бьёт в /api/countries и отдаёт список как есть', async () => {
    const { core, calls } = coreWith([jsonResponse(COUNTRIES)]);

    await expect(getCountries(core)).resolves.toEqual(COUNTRIES);
    expect(calls.map((call) => call.url)).toEqual(['https://infobus.kz/api/countries']);
  });

  it('добавляет lang в query только когда язык задан', async () => {
    const { core, calls } = coreWith([jsonResponse(COUNTRIES), jsonResponse(COUNTRIES)]);

    await getCountries(core, 'kk');
    await getCountries(core, undefined);

    expect(calls[0]?.url).toBe('https://infobus.kz/api/countries?lang=kk');
    expect(calls[1]?.url).toBe('https://infobus.kz/api/countries');
  });

  it('пробрасывает InfobusApiError как есть', async () => {
    const { core } = coreWith([jsonResponse({ code: 500, error: 'boom' }, 500)]);

    const error = await getCountries(core).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InfobusApiError);
    expect((error as InfobusApiError).status).toBe(500);
    expect((error as InfobusApiError).url).toBe('https://infobus.kz/api/countries');
  });
});

describe('getCities', () => {
  it('бьёт в /api/countries/{id}/cities и сохраняет порядок ответа', async () => {
    const { core, calls } = coreWith([jsonResponse(KZ_CITIES)]);

    const cities = await getCities(core, 1);

    expect(cities).toHaveLength(13);
    // порядок серверный, не по id: полагаться на него нельзя, но и трогать не наше дело
    expect(cities.map((city) => city.id)).toEqual([1, 55, 16, 47, 13, 7, 45, 23, 48, 6, 2, 54, 4]);
    expect(calls.map((call) => call.url)).toEqual(['https://infobus.kz/api/countries/1/cities']);
  });

  it('передаёт lang в query', async () => {
    const { core, calls } = coreWith([jsonResponse([])]);

    await expect(getCities(core, 99, 'en')).resolves.toEqual([]);
    expect(calls[0]?.url).toBe('https://infobus.kz/api/countries/99/cities?lang=en');
  });

  it('пустой массив — валидный ответ для неизвестной страны', async () => {
    const { core } = coreWith([jsonResponse([])]);

    await expect(getCities(core, 99)).resolves.toEqual([]);
  });

  it('пробрасывает 500 на нечисловой id', async () => {
    const { core } = coreWith([jsonResponse(JSON.parse(GO_PARSE_500), 500)]);

    const error = await getCities(core, 1).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InfobusApiError);
    expect((error as InfobusApiError).status).toBe(500);
    expect((error as InfobusApiError).code).toBe(500);
  });
});

describe('getAllCities', () => {
  it('бьёт в /cities и отдаёт детали всех городов', async () => {
    const { core, calls } = coreWith([jsonResponse([KRG])]);

    await expect(getAllCities(core)).resolves.toEqual([KRG]);
    expect(calls.map((call) => call.url)).toEqual(['https://infobus.kz/cities']);
  });

  it('передаёт lang, когда он задан', async () => {
    const { core, calls } = coreWith([jsonResponse([KRG])]);

    await getAllCities(core, 'ru');

    expect(calls[0]?.url).toBe('https://infobus.kz/cities?lang=ru');
  });
});

describe('getCity', () => {
  it('бьёт в /cities/{id} и отдаёт детали города', async () => {
    const { core, calls } = coreWith([jsonResponse(SEMEY)]);

    await expect(getCity(core, 6)).resolves.toEqual(SEMEY);
    expect(calls.map((call) => call.url)).toEqual(['https://infobus.kz/cities/6']);
  });

  it('передаёт lang, когда он задан', async () => {
    const { core, calls } = coreWith([jsonResponse(SEMEY)]);

    await getCity(core, 6, 'en');

    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6?lang=en');
  });

  it('пробрасывает 404 с пустым телом вместо того, чтобы вернуть undefined', async () => {
    const { core } = coreWith([jsonResponse({}, 404)]);

    const error = await getCity(core, 999).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InfobusApiError);
    expect((error as InfobusApiError).status).toBe(404);
    expect((error as InfobusApiError).body).toBe('{}');
    expect((error as InfobusApiError).url).toBe('https://infobus.kz/cities/999');
  });

  it('пробрасывает 400 на нечисловой id', async () => {
    const { core } = coreWith([
      jsonResponse({ code: 400, error: 'strconv.ParseInt: parsing "abc": invalid syntax' }, 400),
    ]);

    await expect(getCity(core, 6)).rejects.toBeInstanceOf(InfobusApiError);
  });
});
