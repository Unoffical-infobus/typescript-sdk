# Changelog

Формат — [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/), версии — [SemVer](https://semver.org/lang/ru/).

## [0.1.0] — 2026-12-20

Первая версия.

### Added

- Клиент `InfobusClient` для 18 публичных эндпоинтов infobus.kz: страны, города,
  маршруты, остановки, телеметрия бортов, прогноз прибытия, поиск пути,
  счётчики, статистика просмотров, языковые бандлы и HTML-табло.
- Типы данных ровно в том виде, в каком их отдаёт сервер (имена полей не
  переименовываются).
- `InfobusApiError` с полями `status`, `code`, `detail`, `url`, `body`.
- Утилиты `parseLocation`, `formatPrediction`, `parseProperties`.
- Ноль рантайм-зависимостей, сборка ESM + CJS с типами.
