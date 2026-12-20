# Релиз `v0.1.0`

Чеклист выпуска первой версии `infobus-kz`. Подробности — как устроен workflow,
что делать при каждом коде ошибки, ручной путь публикации — в
[docs/publishing.md](docs/publishing.md). Здесь только последовательность и то,
что проверяют руками.

## Что должно быть готово до тега

- [ ] **`NPM_TOKEN` в GitHub Secrets.** Settings → Secrets and variables →
      Actions → New repository secret. Значение — **Automation** token (classic)
      или granular token с правом read/write на `infobus-kz`.
- [ ] **2FA на npm-аккаунте** не мешает, если токен automation: обычный
      publish-токен потребует OTP и упадёт в CI. Токен создаётся на аккаунте,
      у которого есть доступ к пакету `infobus-kz`.
- [ ] **Provenance:** `permissions.id-token: write` в
      `.github/workflows/release.yml` и флаг `--provenance` в шаге publish,
      репозиторий публичный. Подпись появляется только при публикации из GitHub
      Actions; локальный `npm publish` идёт без неё (поэтому `provenance` не
      стоит в `publishConfig` — иначе локальная публикация падает с EUSAGE).
- [ ] **`version` = `0.1.0`** в `package.json` и секция `## [0.1.0]` в
      `CHANGELOG.md`. Тег сверяется с версией, а заметки GitHub Release
      вырезаются из CHANGELOG.
- [ ] **`main` зелёный:** CI на Node `22 / 24 / latest`, включая `npm run size`
      и `node scripts/check-dist.mjs`.
- [ ] **Локальный прогон проверок** (то же, что в CI, плюс живой API):

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run test:types
npm run build
npm run size
node scripts/check-package.mjs
node scripts/check-dist.mjs
node scripts/drift-check.mjs
npm run docs
npm run test:live        # ходит в настоящий infobus.kz, нужна сеть
npm run bench
npm pack --dry-run
```

`npm pack --dry-run` должен показать 90 файлов и около 320 КБ tarball, а в
списке — `dist/`, `docs/`, `README.md`, `README.ru.md`, `CHANGELOG.md`,
`CONTRIBUTING.md`, `ARCHITECTURE.md`, `SECURITY.md`, `RELEASE.md`, `LICENSE`.
Если состав другой — сначала разберитесь, `node scripts/check-package.mjs`
ловит большинство таких расхождений.

## Шаги выпуска

1. **Версия и CHANGELOG.** Для `v0.1.0` уже сделано: версия и секция на месте.
   Для следующих релизов — поднять `version` в `package.json` и добавить
   `## [X.Y.Z] — YYYY-MM-DD` в `CHANGELOG.md`, затем закоммитить оба файла.
2. **Влить код в `main` и запушить.** Тег должен указывать на запушенный коммит:

```bash
git push origin main
```

3. **Поставить тег и запушить его.** Это и есть запуск релиза:

```bash
git tag -a v0.1.0 -m "infobus-kz 0.1.0"
git push origin v0.1.0
```

4. **Дождаться Release workflow.** Actions → Release → job `publish to npm`,
   обычно 5–10 минут. Workflow упадёт на первом шаге, если тег не совпадает с
   `version` в `package.json`.
5. **Проверить результат** — раздел ниже. Публикация прошла, только когда
   `npm view` отдаёт версию и на странице пакета есть provenance.

## Что делает `.github/workflows/release.yml`

Триггер — push тега `v*`. Один job, `ubuntu-latest`, Node 24,
`timeout-minutes: 15`. Два тега подряд не публикуются одновременно, начатая
публикация не отменяется (лучше дождаться, чем оставить npm и GitHub в разных
состояниях).

| Шаг                                        | Зачем                                                          |
| ------------------------------------------ | -------------------------------------------------------------- |
| `npm ci`                                   | чистая установка по lock-файлу                                 |
| проверка тега                              | `v<tag>` должен совпадать с `version` в `package.json`         |
| `npm run typecheck`, `npm run lint`        | строгий `tsc --noEmit` и eslint                                |
| `npm test`                                 | юнит-тесты на записанных ответах, без сети                     |
| `npm run build`, `npm run size`            | ESM + CJS + `.d.ts`/`.d.cts`; порог gzip 16 КиБ                |
| `node scripts/check-package.mjs`           | предохранитель на состав tarball                               |
| `npm pack`                                 | тот самый tarball, который публикуется, — уходит в релиз       |
| `npm publish --provenance --access public` | публикация с подписью OIDC                                     |
| `gh release create`                        | GitHub Release с заметками из секции CHANGELOG                 |

Заметки берутся `awk`: от строки `## [0.1.0]` до следующего `## [`. Если секции
нет, в релиз уйдёт одна строка о том, что её не нашли, — это не повод
перезапускать публикацию, заметки правильнее дописать руками
(`gh release edit v0.1.0 --notes-file ...`).

## Проверка после публикации

```bash
npm view infobus-kz version dist-tags
npm view infobus-kz@0.1.0 --json
npm view infobus-kz time --json
```

- на `https://www.npmjs.com/package/infobus-kz` бейдж provenance со ссылкой на
  коммит и tarball из CI;
- установка в пустую папку проходит без peer-предупреждений (peer
  `@bejiihiu/design-contracts` опциональный) и клиент отвечает:

```bash
mkdir check-infobus && cd check-infobus
npm init -y
npm i infobus-kz
node -e "import('infobus-kz').then(({ InfobusClient }) => new InfobusClient().routeAmount(6)).then(console.log)"
```

- в установленном пакете есть `docs/`, `CHANGELOG.md`, `README.ru.md`;
- CDN отвечает по опубликованной версии:
  `https://esm.sh/infobus-kz@0.1.0` и
  `https://cdn.jsdelivr.net/npm/infobus-kz@0.1.0/+esm`. Пока пакета не было в
  npm, оба адреса отдавали 404 — это записано в `examples/README.md` и
  `examples/cdn.html`; после первой публикации статусные комментарии там стоит
  обновить (отдельным docs-коммитом, не в тег);
- GitHub Release `v0.1.0` существует, tarball приложен, заметки совпадают с
  секцией CHANGELOG;
- **раздел «Установка» в `README.md` и `README.ru.md`** до первой публикации
  говорит «публикация готовится, ставьте из git». После неё это неправда:
  поменяйте на `npm i infobus-kz` отдельным docs-коммитом (после тега, не в
  него);
- GitHub Pages с typedoc открывается —
  `https://unofficial-infobus.github.io/typescript-sdk/` (точный адрес
  показывает шаг deploy в workflow Pages). Страница пересобирается на push в
  `main`, к тегу не привязана.

## Откат

- **Первые 72 часа:** снять версию с публикации можно, если у неё нет
  зависимых пакетов:

```bash
npm unpublish infobus-kz@0.1.0
```

- **Дальше — только депрекация и новый патч.** Установка продолжает работать,
  npm показывает предупреждение:

```bash
npm deprecate infobus-kz@0.1.0 "Сломаны типы в prediction(); используйте 0.1.1"
```

- Перезаписать опубликованную версию нельзя: `npm publish` той же версии
  вернёт `403`. Выпускайте `0.1.1` и депрецируйте старую.
- Тег с ошибкой удаляется отдельно, GitHub Release после этого остаётся —
  удалите его руками:

```bash
git tag -d v0.1.0
git push origin :refs/tags/v0.1.0
gh release delete v0.1.0
```

## Если что-то упало

- `403 Forbidden` на `npm publish` — истёк или не тот `NPM_TOKEN`; нужен
  automation-токен с правом на пакет.
- `You cannot publish over the previously published versions` — версия уже в
  реестре, поднимите её.
- provenance не появился — job запущен не из Actions либо у workflow нет
  `id-token: write`.
- `gh: Not Found` при создании релиза — у `GITHUB_TOKEN` нет `contents: write`
  либо тег не запушен.

Полная таблица симптомов и ручной путь публикации —
[docs/publishing.md](docs/publishing.md).
