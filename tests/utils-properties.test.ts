import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { getMessage, parseProperties } from '../src/utils/properties';

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
}

/** Фрагмент русского бандла дословно — `docs/14-bundle.md`, пример из ответа. */
const RU_SNIPPET = [
  'ArrivalPoint = \\u041F\\u0443\\u043D\\u043A\\u0442 \\u043D\\u0430\\u0437\\u043D\\u0430\\u0447\\u0435\\u043D\\u0438\\u044F',
  '',
  'BusAmount = \\u0410\\u0432\\u0442\\u043E\\u0431\\u0443\\u0441\\u043E\\u0432 \\u043D\\u0430 \\u043C\\u0430\\u0440\\u0448\\u0440\\u0443\\u0442\\u0435',
  '',
  'Filling=\\u0417\\u0430\\u043F\\u043E\\u043B\\u043D\\u0435\\u043D\\u043D\\u043E\\u0441\\u0442\\u044C',
].join('\n');

describe('parseProperties: реальные бандлы', () => {
  it('разбирает фрагмент русского бандла', () => {
    expect(parseProperties(RU_SNIPPET)).toEqual({
      ArrivalPoint: 'Пункт назначения',
      BusAmount: 'Автобусов на маршруте',
      Filling: 'Заполненность',
    });
  });

  it('разбирает Messages_ru.properties целиком: 38 ключей', () => {
    const messages = parseProperties(fixture('Messages_ru.properties'));

    expect(Object.keys(messages)).toHaveLength(38);
    expect(messages['ArrivalPoint']).toBe('Пункт назначения');
    expect(messages['LastSyncAt']).toBe('Информация актуальна на');
    expect(messages['BusCount']).toBe('Количество автобусов');
    expect(messages['total']).toBe('всего');
    expect(messages['HowToUseSearch4']).toBe('Нажмите кнопку "Поиск"');

    for (const value of Object.values(messages)) {
      expect(value).not.toContain('\\u');
    }
  });

  it('разбирает Messages_en.properties без эскейпов', () => {
    const messages = parseProperties(fixture('Messages_en.properties'));

    expect(Object.keys(messages)).toHaveLength(38);
    expect(messages['Filling']).toBe('Filling');
    expect(messages['InvalidAdapted']).toBe('Equipped with a ramp');
    expect(messages['HowToUseSearch5']).toBe(
      `Will show travel options. If more than one, you'll see a link "next".`,
    );
  });

  it('одинаковый состав ключей у ru и en', () => {
    const ru = Object.keys(parseProperties(fixture('Messages_ru.properties'))).sort();
    const en = Object.keys(parseProperties(fixture('Messages_en.properties'))).sort();

    expect(ru).toEqual(en);
  });
});

describe('parseProperties: синтаксис формата', () => {
  it('декодирует \\uXXXX', () => {
    expect(parseProperties('Punkt = \\u041F\\u0443\\u043D\\u043A\\u0442')).toEqual({
      Punkt: 'Пункт',
    });
    // заглавные и строчные hex-цифры равноправны
    expect(parseProperties('a = \\u043f')).toEqual({ a: 'п' });
  });

  it('снимает \\n, \\t, \\r, \\\\', () => {
    expect(parseProperties('nl = a\\nb')).toEqual({ nl: 'a\nb' });
    expect(parseProperties('tab = a\\tb')).toEqual({ tab: 'a\tb' });
    expect(parseProperties('cr = a\\rb')).toEqual({ cr: 'a\rb' });
    expect(parseProperties('slash = a\\\\b')).toEqual({ slash: 'a\\b' });
  });

  it('снимает эскейпы разделителей: \\:, \\=, \\ (пробел)', () => {
    expect(parseProperties('key\\:with\\:colons = v')).toEqual({ 'key:with:colons': 'v' });
    expect(parseProperties('key\\=with\\=eq = v')).toEqual({ 'key=with=eq': 'v' });
    expect(parseProperties('key\\ with\\ space = v')).toEqual({ 'key with space': 'v' });
  });

  it('берёт первый неэкранированный = как разделитель', () => {
    expect(parseProperties('a = b=c=d')).toEqual({ a: 'b=c=d' });
    expect(parseProperties('a\\=b = value')).toEqual({ 'a=b': 'value' });
  });

  it('понимает запись без пробелов вокруг = и с ними', () => {
    expect(parseProperties('Filling=Заполненность')).toEqual({ Filling: 'Заполненность' });
    expect(parseProperties('City   =   Город  ')).toEqual({ City: 'Город' });
  });

  it('пропускает комментарии и пустые строки', () => {
    const messages = parseProperties(
      ['# это комментарий', '! и это тоже', '', '   ', 'City = Город'].join('\n'),
    );

    expect(messages).toEqual({ City: 'Город' });
  });

  it('пропускает строки без =, а не падает', () => {
    const messages = parseProperties(
      ['мусор без разделителя', 'City = Город', '=', '= orphan'].join('\n'),
    );

    expect(messages).toEqual({ City: 'Город' });
  });

  it('на дубликате ключа побеждает последнее значение', () => {
    expect(parseProperties('Key = first\nKey = second')).toEqual({ Key: 'second' });
  });

  it('склеивает продолжение строки через \\ в конце', () => {
    const text = 'Long = одна \\\n      вторая \\\n   третья\nNext = value';

    expect(parseProperties(text)).toEqual({ Long: 'одна вторая третья', Next: 'value' });
  });

  it('не считает продолжением строку, кончающуюся на \\\\', () => {
    const text = 'Path = C:\\\\\nNext = value';

    expect(parseProperties(text)).toEqual({ Path: 'C:\\', Next: 'value' });
  });

  it('поддерживает CRLF', () => {
    expect(parseProperties('A = 1\r\nB = 2\r\n')).toEqual({ A: '1', B: '2' });
  });

  it('битый \\uXXXX не роняет бандл', () => {
    expect(parseProperties('Bad = \\u041')).toEqual({ Bad: '\\u041' });
    expect(parseProperties('Bad = \\uZZZZ')).toEqual({ Bad: '\\uZZZZ' });
  });

  it('неизвестный эскейп отдаётся без слеша, как в Java', () => {
    expect(parseProperties('q = \\q')).toEqual({ q: 'q' });
  });

  it('пустой текст даёт пустой объект', () => {
    expect(parseProperties('')).toEqual({});
    expect(parseProperties('\n\n')).toEqual({});
  });
});

describe('getMessage', () => {
  const messages = { City: 'Город', total: 'всего' };

  it('отдаёт значение по ключу', () => {
    expect(getMessage(messages, 'City')).toBe('Город');
    expect(getMessage(messages, 'total')).toBe('всего');
  });

  it('на промахе отдаёт fallback, а без него — сам ключ', () => {
    expect(getMessage(messages, 'Nope', '—')).toBe('—');
    expect(getMessage(messages, 'Nope')).toBe('Nope');
  });

  it('не подставляет прототипные свойства вместо промаха', () => {
    expect(getMessage(messages, 'constructor')).toBe('constructor');
    expect(getMessage(messages, 'toString', '—')).toBe('—');
  });

  it('работает с бандлом, разобранным из фрагмента', () => {
    expect(getMessage(parseProperties(RU_SNIPPET), 'BusAmount')).toBe('Автобусов на маршруте');
  });
});
