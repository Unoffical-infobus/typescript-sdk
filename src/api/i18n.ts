import type { HttpCore, Lang } from '../core';
import { parseProperties } from '../utils/properties';

/**
 * Языковые бандлы веб-клиента — `GET /bundle/Messages_{lang}.properties`.
 *
 * Это единственное место в сервисе с настоящими переводами: `?lang=` у JSON-путей
 * ничего не переводит, язык задаётся именем файла. На 2026-12-20 в каждом бандле
 * 38 ключей, состав совпадает; в `ru` и `kk` кириллица закодирована эскейпами
 * `\uXXXX`, `en` — обычный ASCII.
 *
 * Ответ приходит как `application/octet-stream`, поэтому здесь
 * {@link HttpCore.getText}, а не JSON-геттер. Декодирование эскейпов — работа
 * {@link parseProperties}, см. {@link getMessagesParsed}.
 *
 * Кэш-бастер `?_=<ms>` клиент добавляет стандартным jQuery-механизмом (обход
 * кэша IE): сервер параметр игнорирует, а на содержимое он не влияет. Здесь его
 * нет намеренно — `fetch` кэшем распоряжается по HTTP-заголовкам, а чистый URL
 * проще сверять с докой и зеркалировать. Если всё же нужен свежий файл в обход
 * кэша, это забота вызывающего слоя, а не контракта эндпоинта.
 */

/**
 * Сырой бандл — `GET /bundle/Messages_{lang}.properties`.
 *
 * Возвращается текст как есть: `\u041C\u0430\u0440\u0448\u0440\u0443\u0442`
 * останется эскейпом. Для готовых строк берите {@link getMessagesParsed}.
 *
 * Доступны только `ru`, `kk`, `en`; другой суффикс даёт `404` —
 * {@link InfobusApiError}. Файл `Messages.properties` (без суффикса) по
 * содержанию равен русскому, отдельного языка для него нет.
 *
 * @param core транспорт клиента
 * @param lang язык бандла
 * @returns тело файла `Messages_{lang}.properties` строкой
 * @throws InfobusApiError если сервер ответил не-2xx
 */
export function getMessages(core: HttpCore, lang: Lang): Promise<string> {
  return core.getText(`/bundle/Messages_${lang}.properties`);
}

/**
 * Разобранный бандл — тот же `GET /bundle/Messages_{lang}.properties` плюс
 * {@link parseProperties}.
 *
 * Набор ключей принадлежит вендору и меняется с релизами его клиента, поэтому
 * тип — `Record<string, string>`, без фиксированного интерфейса на 38 полей:
 * отсутствующий ключ в таком интерфейсе врал бы типом. На 2026-12-20 ключи
 * такие: `ArrivalPoint`, `BusAmount`, `Filling`, `LastSyncAt`, `total`
 * (строчная) и ещё 33 — сверяйте состав, новые ключи означают обновление
 * клиента сервиса.
 *
 * @param core транспорт клиента
 * @param lang язык бандла
 * @returns пары ключ/значение с декодированными `\uXXXX`
 * @throws InfobusApiError если сервер ответил не-2xx
 */
export async function getMessagesParsed(
  core: HttpCore,
  lang: Lang,
): Promise<Record<string, string>> {
  return parseProperties(await getMessages(core, lang));
}
