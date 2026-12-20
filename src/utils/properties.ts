/**
 * Разбор Java `.properties` — формата языковых бандлов `/bundle/Messages_*.properties`.
 *
 * Поддерживается то, что реально приходит от сервиса, плюс обычные правила
 * формата: комментарии `#`/`!`, пустые строки, `\uXXXX`-эскейпы (в русском и
 * казахском бандлах кириллица закодирована только ими), `\t`, `\n`, `\r`, `\f`,
 * `\\`, `\:`, `\=`, `\ ` и продолжение строки обратным слешем в конце.
 *
 * Осознанные отступления от `java.util.Properties`:
 *
 * - разделитель — только первый неэкранированный `=`; строка без `=` не
 *   считается ключом с пустым значением, а просто пропускается;
 * - пробелы по краям ключа и значения срезаются;
 * - битый `\uXX` не бросает исключение — он остаётся в тексте как есть, чтобы
 *   один испорченный ключ не ронял весь интерфейс.
 */

const SIMPLE_ESCAPES: Readonly<Record<string, string>> = {
  t: '\t',
  n: '\n',
  r: '\r',
  f: '\f',
};

const UNICODE_ESCAPE = /^[0-9a-fA-F]{4}$/;

/**
 * Разбирает текст бандла в обычный объект `ключ → значение`.
 *
 * @param text тело `Messages_{lang}.properties` как есть (Latin-1-безопасное)
 * @returns пары ключ/значение; при повторе ключа побеждает последнее значение
 *
 * @example
 * ```ts
 * parseProperties('ArrivalPoint = \\u041F\\u0443\\u043D\\u043A\\u0442');
 * // { ArrivalPoint: 'Пункт' }
 * ```
 */
export function parseProperties(text: string): Record<string, string> {
  const messages: Record<string, string> = {};

  for (const line of splitLogicalLines(text)) {
    const trimmed = line.trim();

    // пустая строка, `#` и `!` — комментарии формата
    if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('!')) {
      continue;
    }

    const separator = indexOfUnescapedEquals(line);
    if (separator === -1) {
      // без '=' это не пара — в бандлах такого нет, а падать из-за мусора незачем
      continue;
    }

    const key = unescape(line.slice(0, separator).trim());
    if (key === '') {
      continue;
    }

    messages[key] = unescape(line.slice(separator + 1).trim());
  }

  return messages;
}

/**
 * Достаёт строку из разобранного бандла.
 *
 * @param messages результат {@link parseProperties}
 * @param key ключ бандла, например `'LastSyncAt'`
 * @param fallback что вернуть, если ключа нет; по умолчанию сам ключ
 * @returns значение, а при промахе — `fallback` или `key`
 *
 * @example
 * ```ts
 * getMessage(messages, 'Route'); // 'Маршрут'
 * getMessage(messages, 'Nope', '—'); // '—'
 * getMessage(messages, 'Nope'); // 'Nope'
 * ```
 */
export function getMessage(
  messages: Record<string, string>,
  key: string,
  fallback?: string,
): string {
  // hasOwn, а не `messages[key]`: иначе 'constructor' или 'toString' вернут
  // прототипные функции вместо честного промаха
  const value = Object.hasOwn(messages, key) ? messages[key] : undefined;

  return value ?? fallback ?? key;
}

/**
 * Склеивает физические строки в логические: `\` в конце строки означает, что
 * значение продолжается на следующей, а её ведущие пробелы не считаются.
 *
 * Хвостовой `\` в самом конце файла просто отбрасывается — как в Java, где
 * конец файла равносилен концу строки.
 */
function splitLogicalLines(text: string): string[] {
  const lines: string[] = [];
  let pending: string | undefined;

  for (const physical of text.split(/\r\n|\r|\n/)) {
    const line = pending === undefined ? physical : pending + physical.trimStart();

    if (hasContinuation(line)) {
      pending = line.slice(0, -1);
      continue;
    }

    lines.push(line);
    pending = undefined;
  }

  if (pending !== undefined) {
    lines.push(pending);
  }

  return lines;
}

/** Продолжение — нечётное число обратных слешей в конце: `\\` это уже сам слеш. */
function hasContinuation(line: string): boolean {
  let backslashes = 0;

  for (let i = line.length - 1; i >= 0 && line.charAt(i) === '\\'; i -= 1) {
    backslashes += 1;
  }

  return backslashes % 2 === 1;
}

/** Первый `=`, который не экранирован: `key\=part = value` — валидный ключ. */
function indexOfUnescapedEquals(line: string): number {
  for (let i = 0; i < line.length; i += 1) {
    const char = line.charAt(i);
    if (char === '\\') {
      i += 1;
      continue;
    }
    if (char === '=') {
      return i;
    }
  }
  return -1;
}

/** Снимает эскейпы: `\uXXXX` в юникод-символ, `\n`/`\t` — в управляющие, `\x` → `x`. */
function unescape(text: string): string {
  let result = '';

  for (let i = 0; i < text.length; i += 1) {
    const char = text.charAt(i);
    if (char !== '\\') {
      result += char;
      continue;
    }

    if (i + 1 >= text.length) {
      // висячий слеш в конце значения
      result += '\\';
      break;
    }

    const next = text.charAt(i + 1);
    if (next !== 'u') {
      result += SIMPLE_ESCAPES[next] ?? next;
      i += 1;
      continue;
    }

    const hex = text.slice(i + 2, i + 6);
    if (UNICODE_ESCAPE.test(hex)) {
      result += String.fromCharCode(parseInt(hex, 16));
      i += 5;
      continue;
    }

    result += '\\u';
    i += 1;
  }

  return result;
}
