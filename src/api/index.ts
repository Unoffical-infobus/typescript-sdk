/**
 * Модули эндпоинтов.
 *
 * Один файл — одна область API: `geo.ts` (страны, города), `routes.ts`,
 * `stations.ts`, `telemetry.ts` (борта), `prediction.ts`, `path.ts`,
 * `amounts.ts`, `stats.ts`, `closedroads.ts`, `i18n.ts` (бандлы и табло).
 *
 * Формат модуля: экспортируемые функции принимают `HttpCore` первым
 * аргументом, а `InfobusClient` их переэкспортирует методами.
 */
export {};
