/**
 * Опциональная надстройка: Design by Contract для `InfobusClient`.
 *
 * Модуль — отдельная точка входа пакета (`infobus-kz/contracts`), потому что
 * зависит от peer-пакета `@bejiihiu/design-contracts`. Корневой `infobus-kz`
 * его не импортирует: без установленного peer-пакета клиент работает как
 * обычно, а этот subpath просто падает на `ERR_MODULE_NOT_FOUND`.
 *
 * ```ts
 * import { InfobusClient } from "infobus-kz";
 * import { withContracts } from "infobus-kz/contracts";
 *
 * const client = withContracts(new InfobusClient(), { mode: "strict" });
 * await client.prediction(-1, 472); // PreconditionViolationError, сети не было
 * ```
 *
 * Что именно проверяется — таблица {@link SPECS} в `./specs`.
 */

import { contract, withConfig } from '@bejiihiu/design-contracts';
import type { ContractViolationError, Mode } from '@bejiihiu/design-contracts';

import type { InfobusClient } from '../client';
import { SPECS } from './specs';
import type { MethodSpec } from './specs';

export type { MethodSpec } from './specs';
export { SPECS } from './specs';

/** Имя метода клиента, для которого есть инварианты. */
export type ContractedMethod = keyof typeof SPECS;

/** Настройки {@link withContracts}. */
export interface WithContractsOptions {
  /**
   * Режим проверки: `strict` бросает, `warn` и `audit` сообщают и продолжают,
   * `silent` и `off` предикаты не выполняют.
   *
   * По умолчанию `strict` — независимо от `NODE_ENV`, чтобы поведение не
   * менялось между dev и прод без явного решения. В проде ставьте `off` или
   * `warn`: проверка каждого вызова стоит денег (см. docs/contracts.md).
   */
  mode?: Mode;
  /** Куда сообщать о нарушениях в `warn` и `audit`. Без обработчика — `console.warn`. */
  onViolation?: (error: ContractViolationError) => void;
  /** Оборачивать только перечисленные методы. */
  only?: readonly string[];
  /** Не оборачивать перечисленные методы; сильнее `only`. */
  skip?: readonly string[];
}

/**
 * Оборачивает методы клиента в runtime-контракты.
 *
 * Возвращается объект с тем же прототипом и полями, что у исходного клиента:
 * `instanceof InfobusClient` продолжает работать, `core` и любые поля, которых
 * нет в {@link SPECS}, пробрасываются как есть. Обёрнутые методы живут
 * собственными свойствами и вызывают исходный метод с тем же `this`, поэтому
 * конфиг, инжектированный `fetch` и приватные помощники клиента остаются
 * рабочими.
 *
 * Нарушение предусловия в `strict` приходит синхронным исключением (до сети и
 * до промиса): библиотека сначала проверяет аргументы, потом вызывает метод.
 * Нарушение постусловия приходит отказом промиса — метод уже сходил в сеть.
 *
 * Каждый вызов исполняется внутри `withConfig()`, так что режим и обработчик
 * локальны для обёртки и не текут в глобальный конфиг пакета.
 *
 * @param client клиент, который нужно обернуть
 * @param options режим, обработчик нарушений и фильтр методов
 * @returns клиент с теми же методами и контрактами поверх
 * @throws TypeError если в `only`/`skip` попало имя метода без инвариантов
 */
export function withContracts(
  client: InfobusClient,
  options: WithContractsOptions = {},
): InfobusClient {
  const scope = { mode: options.mode ?? 'strict', onViolation: options.onViolation };

  const wrapped = Object.create(
    Object.getPrototypeOf(client) as object,
    Object.getOwnPropertyDescriptors(client),
  ) as InfobusClient;

  for (const name of selectMethods(options)) {
    const original = client[name] as unknown as (...args: unknown[]) => unknown;
    const spec: MethodSpec = SPECS[name];
    const guarded = contract(original, {
      name,
      pre: spec.pre ?? [],
      post: spec.post ?? [],
    });

    Object.defineProperty(wrapped, name, {
      value: function (this: InfobusClient, ...args: unknown[]) {
        return withConfig(scope, () => guarded.apply(this, args));
      },
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }

  return wrapped;
}

function selectMethods(options: WithContractsOptions): ContractedMethod[] {
  const known = Object.keys(SPECS) as ContractedMethod[];

  for (const name of [...(options.only ?? []), ...(options.skip ?? [])]) {
    if (!(name in SPECS)) {
      throw new TypeError(`withContracts: no contract for method "${name}"`);
    }
  }

  const skip = new Set(options.skip ?? []);
  const names = new Set(options.only ?? known);

  return [...names].filter((name) => !skip.has(name)) as ContractedMethod[];
}
