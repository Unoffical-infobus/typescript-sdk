/**
 * Типы публичной (тестируемой) части `size.mjs`.
 *
 * Скрипт — обычный ESM без сборки, поэтому объявления лежат рядом отдельным
 * файлом: тесты на TypeScript импортируют сам `.mjs` и получают отсюда типы.
 */

/** Точка входа, которую меряем. */
export interface SizeTarget {
  /** Путь относительно корня репозитория. */
  file: string;
  /** `esm`, `cjs` или `contracts` — только для подписи в таблице. */
  format: string;
}

/** Размер одного файла вместе с вердиктом по лимиту. */
export interface SizeRow extends SizeTarget {
  /** Размер как есть. */
  raw: number;
  /** zlib, уровень по умолчанию. */
  gzip: number;
  /** brotli, качество по умолчанию. */
  brotli: number;
  /** Порог по gzip в байтах; `null` — порога нет. */
  limit: number | null;
  /** `true`, если gzip выше порога. */
  overLimit: boolean;
}

/** То, что печатает `--json`. */
export interface SizeReport {
  /** `true`, если ни один файл не вышел за лимит. */
  ok: boolean;
  files: Array<{
    file: string;
    format: string;
    raw: number;
    gzip: number;
    brotli: number;
    limit: number | null;
    overLimit: boolean;
  }>;
}

/** Что меряем по умолчанию. */
export declare const TARGETS: SizeTarget[];

/** Пороги по gzip, байты. */
export declare const LIMITS: Map<string, number>;

export declare function measure(buffer: Uint8Array): {
  raw: number;
  gzip: number;
  brotli: number;
};

export declare function collect(
  rootDir?: string,
  targets?: SizeTarget[],
  limits?: Map<string, number>,
): { rows: SizeRow[]; missing: string[] };

export declare function formatTable(rows: SizeRow[]): string;

export declare function toJson(rows: SizeRow[]): SizeReport;
