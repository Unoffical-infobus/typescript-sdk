/**
 * Типы публичной (тестируемой) части `check-dist.mjs`.
 *
 * Скрипт — обычный ESM без сборки, поэтому объявления лежат рядом отдельным
 * файлом: тесты на TypeScript импортируют сам `.mjs` и получают отсюда типы.
 */

/** Одно правило: что ищем и как это назвать в отчёте. */
export interface NodeOnlyPattern {
  /** Подпись для человека. */
  label: string;
  /** Регулярка по строке файла. */
  re: RegExp;
}

/** Строка с Node-only API. */
export interface ScanHit {
  /** Путь файла, как его передали в `scanText`. */
  file: string;
  /** Номер строки, с единицы. */
  line: number;
  /** Что именно нашли. */
  label: string;
  /** Начало строки — чтобы видеть контекст в отчёте. */
  snippet: string;
}

/** Точки входа, без которых сборка считается неполной. */
export declare const ENTRY_POINTS: string[];

/** Правила: Node-only API, которого в ядре быть не должно. */
export declare const NODE_ONLY: NodeOnlyPattern[];

export declare function scanText(text: string, file?: string): ScanHit[];

export declare function collectFiles(distDir?: string): string[];
