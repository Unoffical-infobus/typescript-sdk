#!/usr/bin/env node
/* global console, process, URL */
/**
 * Опциональные контракты: строгий и мягкий режимы проверки ответов плюс
 * `PreconditionViolationError`.
 *
 * Пока ветка `feature/contracts` не влита, отдельного входа
 * `infobus-kz/contracts` в сборке нет. Импортировать его статически нельзя:
 * скрипт упал бы ещё до первой строки, а `node examples/*.mjs` должен
 * запускаться на текущем `dist`. Поэтому здесь только проверка наличия и
 * TODO — после мержа сюда встанет рабочий сценарий.
 *
 *     npm run build
 *     node examples/contracts.mjs
 *
 * TODO(feature/contracts): когда модуль появится в сборке, заменить блок
 * выхода ниже на сценарий:
 *
 *     const { strict, warn, PreconditionViolationError } = await import('../dist/contracts/index.js');
 *
 *     // строгий режим: нарушение контракта — исключение
 *     try {
 *       strict.validate(city);             // city без обязательного lat/lon
 *     } catch (error) {
 *       if (error instanceof PreconditionViolationError) {
 *         console.log('нарушен контракт:', error.message);
 *       }
 *     }
 *
 *     // мягкий режим: то же нарушение — предупреждение в консоли, ответ живёт
 *     warn.validate(city);
 */
import { existsSync } from 'node:fs';

const CONTRACTS_ENTRY = new URL('../dist/contracts/index.js', import.meta.url);

if (!existsSync(CONTRACTS_ENTRY)) {
  console.log('Модуль контрактов в этой сборке отсутствует: ветка feature/contracts ещё не влита.');
  console.log('Пример ничего не импортирует, чтобы сборка и остальные примеры оставались живыми.');
  console.log('Как только dist/contracts появится, сценарий strict/warn встанет на его место.');
  process.exit(0);
}

// Сюда доходит только сборка с контрактами — но их API ещё не зафиксирован
// в этом worktree, так что честно говорим об этом вместо угадывания имён.
console.log('Модуль контрактов найден в dist/contracts, но сценарий для этого worktree не писан.');
console.log('TODO(feature/contracts): сверьте имена экспортов с src/contracts и дополните пример.');
