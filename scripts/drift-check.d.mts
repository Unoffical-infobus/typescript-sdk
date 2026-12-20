/**
 * Типы публичной (тестируемой) части `drift-check.mjs`.
 *
 * Скрипт — обычный ESM без сборки, поэтому объявления лежат рядом отдельным
 * файлом: тесты на TypeScript импортируют сам `.mjs` и получают отсюда типы.
 */

/** Пара «метод + путь» как её нашли: в спеке или в исходниках. */
export interface SpecOperation {
  /** HTTP-метод заглавными: `GET`, `POST`. */
  method: string;
  /** Путь с подстановками, уже нормализованными до `{}`. */
  path: string;
}

/** Операция из исходников SDK. */
export interface SdkOperation extends SpecOperation {
  /** `true`, если метод угадан по литералу вне вызова транспорта (сборка ссылки). */
  inferred: boolean;
  /** Файл, где нашлась операция (заполняет `collectSdkOperations`). */
  file?: string;
}

/** Вердикт по конкретному пути. */
export type DriftStatus = 'ok' | 'missing_in_sdk' | 'missing_in_spec' | 'method_mismatch';

/** Строка таблицы расхождений. */
export interface DriftRow {
  /** Метод из спеки (или из SDK, если в спеке пути нет). */
  method: string;
  /** Путь для человека: имена параметров из спеки либо `{param}`. */
  path: string;
  status: DriftStatus;
  /** Методы спеки — только у расхождения и «нет в SDK». */
  specMethods?: string[];
  /** Методы SDK — только у расхождения и «нет в спеке». */
  sdkMethods?: string[];
}

/** Отчёт целиком: то, что печатает `--json`. */
export interface DriftReport {
  /** `true`, если расхождений нет. */
  ok: boolean;
  spec: { source: string; bytes: number; paths: number; operations: number };
  sdk: { src: string; files: string[]; operations: number };
  summary: { paths: number; ok: number; drift: number };
  rows: DriftRow[];
}

export declare function parseSpecPaths(text: string): SpecOperation[];

export declare function normalizePath(raw: string): string;

export declare function extractFromSource(source: string): SdkOperation[];

export declare function collectSdkOperations(srcDir: string): {
  files: string[];
  operations: SdkOperation[];
};

export declare function compareOperations(
  specOperations: SpecOperation[],
  sdkOperations: SdkOperation[],
): DriftRow[];

export declare function buildReport(input: {
  specSource: string;
  specText: string;
  specOperations: SpecOperation[];
  src: string;
  sdk: { files: string[]; operations: SdkOperation[] };
}): DriftReport;
