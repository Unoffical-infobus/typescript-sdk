import { afterEach, describe, expect, it, vi } from 'vitest';

import { createCache, DEFAULT_CACHE_METHODS } from '../src';
import { resolveCacheMethods } from '../src/cache';

/** Часы на веревочке: время двигаем руками. */
function clock(start = 1_000) {
  let current = start;
  return {
    now: () => current,
    advance(ms: number) {
      current += ms;
    },
  };
}

describe('createCache: базовое поведение', () => {
  it('промах возвращает undefined', () => {
    const cache = createCache<number>({ now: () => 0 });

    expect(cache.get('nope')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('сохраняет и возвращает значение', () => {
    const cache = createCache<string>({ now: () => 0 });

    cache.set('ru', 'Привет');

    expect(cache.get('ru')).toBe('Привет');
    expect(cache.size).toBe(1);
  });

  it('перезапись ключа не увеличивает размер и освежает время жизни', () => {
    const time = clock();
    const cache = createCache<string>({ ttlMs: 100, now: time.now });

    cache.set('key', 'old');
    time.advance(90);
    cache.set('key', 'new');
    time.advance(50);

    expect(cache.size).toBe(1);
    expect(cache.get('key')).toBe('new');
  });

  it('delete убирает запись и говорит, была ли она', () => {
    const cache = createCache<number>({ now: () => 0 });
    cache.set('a', 1);

    expect(cache.delete('a')).toBe(true);
    expect(cache.delete('a')).toBe(false);
    expect(cache.get('a')).toBeUndefined();
  });

  it('clear опустошает кэш', () => {
    const cache = createCache<number>({ now: () => 0 });
    cache.set('a', 1);
    cache.set('b', 2);

    cache.clear();

    expect(cache.size).toBe(0);
    expect(cache.get('a')).toBeUndefined();
  });

  it('значение по ссылке: кэш ничего не копирует', () => {
    const cache = createCache<{ n: number }>({ now: () => 0 });
    const value = { n: 1 };

    cache.set('a', value);

    expect(cache.get('a')).toBe(value);
  });
});

describe('createCache: TTL', () => {
  it('отдаёт запись, пока она свежая', () => {
    const time = clock();
    const cache = createCache<string>({ ttlMs: 100, now: time.now });
    cache.set('a', 'v');

    time.advance(99);

    expect(cache.get('a')).toBe('v');
  });

  it('на границе ttl запись уже просрочена', () => {
    const time = clock();
    const cache = createCache<string>({ ttlMs: 100, now: time.now });
    cache.set('a', 'v');

    time.advance(100);

    expect(cache.get('a')).toBeUndefined();
  });

  it('просроченная запись удаляется на get', () => {
    const time = clock();
    const cache = createCache<string>({ ttlMs: 100, now: time.now });
    cache.set('a', 'v');
    time.advance(150);

    cache.get('a');

    expect(cache.size).toBe(0);
  });

  it('размер не считает просроченные записи', () => {
    const time = clock();
    const cache = createCache<string>({ ttlMs: 100, now: time.now });
    cache.set('a', 'v');
    time.advance(100);

    expect(cache.size).toBe(0);
  });

  it('просроченные записи вычищаются на set', () => {
    const time = clock();
    const cache = createCache<string>({ ttlMs: 100, maxEntries: 3, now: time.now });
    cache.set('a', '1');
    cache.set('b', '2');
    time.advance(100);

    cache.set('c', '3');

    expect(cache.size).toBe(1);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('c')).toBe('3');
  });

  it('ttlMs: Infinity — запись не протухает', () => {
    const time = clock();
    const cache = createCache<string>({ ttlMs: Infinity, now: time.now });
    cache.set('a', 'v');

    time.advance(10 ** 12);

    expect(cache.get('a')).toBe('v');
  });

  it('без инжекции часов живёт на Date.now', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(0);
      const cache = createCache<string>({ ttlMs: 100 });
      cache.set('a', 'v');

      vi.setSystemTime(100);

      expect(cache.get('a')).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('createCache: LRU и maxEntries', () => {
  it('вытесняет самую давно использованную запись', () => {
    const cache = createCache<string>({ maxEntries: 2, now: () => 0 });
    cache.set('a', '1');
    cache.set('b', '2');

    cache.get('a'); // a становится свежей
    cache.set('c', '3');

    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe('1');
    expect(cache.get('c')).toBe('3');
  });

  it('без обращений вытесняется первая вставленная', () => {
    const cache = createCache<string>({ maxEntries: 2, now: () => 0 });
    cache.set('a', '1');
    cache.set('b', '2');

    cache.set('c', '3');

    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe('2');
  });

  it('перезапись ключа не вытесняет соседа', () => {
    const cache = createCache<string>({ maxEntries: 2, now: () => 0 });
    cache.set('a', '1');
    cache.set('b', '2');

    cache.set('a', '1b');

    expect(cache.size).toBe(2);
    expect(cache.get('b')).toBe('2');
  });

  it('maxEntries: 1 держит ровно одну запись', () => {
    const cache = createCache<string>({ maxEntries: 1, now: () => 0 });
    cache.set('a', '1');
    cache.set('b', '2');

    expect(cache.size).toBe(1);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe('2');
  });
});

describe('createCache: настройки', () => {
  it('по умолчанию принимает пустые настройки', () => {
    const cache = createCache<number>();
    cache.set('a', 1);

    expect(cache.get('a')).toBe(1);
  });

  it('ругается на отрицательный ttlMs', () => {
    expect(() => createCache({ ttlMs: -1 })).toThrow(TypeError);
  });

  it('ругается на NaN в ttlMs', () => {
    expect(() => createCache({ ttlMs: Number.NaN })).toThrow(TypeError);
  });

  it('ругается на неположительный maxEntries', () => {
    expect(() => createCache({ maxEntries: 0 })).toThrow(TypeError);
    expect(() => createCache({ maxEntries: 1.5 })).toThrow(TypeError);
  });
});

describe('resolveCacheMethods', () => {
  it('без списка берёт все справочные методы', () => {
    expect([...resolveCacheMethods()]).toEqual([...DEFAULT_CACHE_METHODS]);
  });

  it('живые методы не пускает, даже если их попросили', () => {
    const methods = resolveCacheMethods(['countries', 'busses', 'prediction']);

    expect([...methods]).toEqual(['countries']);
  });

  it('пустой список — ничего не кэшируем', () => {
    expect(resolveCacheMethods([]).size).toBe(0);
  });
});

afterEach(() => {
  vi.useRealTimers();
});
