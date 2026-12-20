/**
 * Модули эндпоинтов.
 *
 * Один файл — одна область API: `geo.ts` (страны, города), `routes.ts`,
 * `stations.ts`, `telemetry.ts` (борта и счётчики), `prediction.ts`,
 * `path.ts`, `stats.ts`, `i18n.ts` (бандлы), `tools.ts` (табло и закрытые
 * дороги).
 *
 * Формат модуля: экспортируемые функции принимают `HttpCore` первым
 * аргументом, а `InfobusClient` оборачивает их методами. Наружу пакет отдаёт
 * только клиент и утилиты — этот баррель нужен для внутренних импортов и
 * точечного доступа к функциям домена.
 */
export * from './geo';
export * from './i18n';
export * from './path';
export * from './prediction';
export * from './routes';
export * from './stations';
export * from './stats';
export * from './telemetry';
export * from './tools';
