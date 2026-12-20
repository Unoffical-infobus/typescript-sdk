# Публикация пакета

Как выпустить `infobus-kz` в npm. Автоматический путь — тег и GitHub Actions;
ручной — на случай, если workflow недоступен.

## Что нужно один раз настроить

1. **Право на имя пакета.** Пакет `infobus-kz` живёт в npm-аккаунте владельца
   организации [Unoffical-infobus](https://github.com/Unoffical-infobus). Публиковать
   может только аккаунт с доступом к пакету.
2. **`NPM_TOKEN` в GitHub.** Settings → Secrets and variables → Actions →
   New repository secret:
   - имя `NPM_TOKEN`;
   - значение — **Automation** token (classic) либо granular token с правом
     read/write на `infobus-kz`. Для аккаунтов с включённой 2FA нужен именно
     automation-токен: обычный publish-токен потребует OTP и упадёт в CI.
3. **Provenance.** В workflow стоит `permissions.id-token: write` и флаг
   `--provenance`; в `publishConfig` его намеренно нет — npm подписывает пакет
   через OIDC GitHub Actions только из CI. Побочное условие: репозиторий
   должен быть публичным. Локальная публикация (`npm publish`) проходит без
   подписи, и это нормально для первого релиза с машины мейнтейнера.
4. **`gh` в раннере.** GitHub-hosted ubuntu-latest содержит `gh` и
   `GITHUB_TOKEN`; отдельный секрет для релиза не нужен.

## Выпуск: автоматический путь

```bash
# 1. поднять версию в package.json (0.1.0 → 0.1.1 или 0.2.0 по SemVer)
#    и описать изменения в CHANGELOG.md под новым заголовком "## [0.1.1] — YYYY-MM-DD"

git add package.json CHANGELOG.md
git commit -m "chore(release): 0.1.1"
git push                       # сначала код в main, чтобы тег указывал на него

git tag -a v0.1.1 -m "infobus-kz 0.1.1"
git push origin v0.1.1         # это и запускает релиз
```

Тег обязан совпадать с `version` в `package.json` — workflow падает на первом
шаге, если `v0.1.1` не равен версии из манифеста. Это защита от публикации
не того кода.

### Что делает `.github/workflows/release.yml`

Триггер — push тега `v*`. Один job, node 24, `ubuntu-latest`:

| Шаг                                        | Зачем                                                          |
| ------------------------------------------ | -------------------------------------------------------------- |
| `npm ci`                                   | чистая установка по lock-файлу                                 |
| проверка тега                              | `v<tag>` должен совпадать с `version` в `package.json`         |
| `npm run typecheck`                        | строгий `tsc --noEmit`                                         |
| `npm test`                                 | unit-тесты на записанных ответах, без сети                     |
| `npm run build`                            | ESM + CJS + `.d.ts`/`.d.cts` через tsup                        |
| `node scripts/check-package.mjs`           | предохранитель: что именно уедет в npm                         |
| `npm pack`                                 | тот же tarball, который публикуется, — уходит в GitHub Release |
| `npm publish --provenance --access public` | сама публикация                                                |
| `gh release create`                        | GitHub Release с заметками из секции CHANGELOG                 |

`scripts/check-package.mjs` падает с ненулевым кодом, если в пакете нет
`dist/index.{js,cjs,d.ts,d.cts}`, `README.md`/`README.ru.md`, `LICENSE` или
`CHANGELOG.md`; если туда просочились `src/`, `tests/`, `examples/`,
`node_modules`; если пусты `name`/`version`/`license`/`repository`/`exports`/
`publishConfig`; если пропал `dist/contracts/*` при объявленном peer
`@bejiihiu/design-contracts`; если tarball тяжелее 500 КБ.

## Выпуск: ручной путь

Если Actions недоступны — те же шаги руками. Нужен `npm login` (браузер и 2FA)
на аккаунте с доступом к пакету.

```bash
npm ci
npm run typecheck
npm test
npm run build
node scripts/check-package.mjs      # должен сказать "Пакет готов к публикации"

npm pack --dry-run                  # глазами: список файлов
npm publish --access public         # provenance здесь не будет: он только из CI
```

Чеклист перед `npm publish`:

- [ ] `version` в `package.json` поднят, `CHANGELOG.md` содержит секцию этой версии;
- [ ] `node scripts/check-package.mjs` завершился с кодом 0;
- [ ] `npm pack --dry-run` не показывает `src/`, `tests/`, `examples/`;
- [ ] в `dist/` лежат `index.js`, `index.cjs`, `index.d.ts`, `index.d.cts`;
- [ ] изменения влиты в `main` и запушены — npm возьмёт gitHead из локального
      коммита, и он должен существовать в репозитории;
- [ ] после публикации создан GitHub Release (руками: `gh release create v0.1.0`).

Локальный `npm publish --provenance` не запускать: без OIDC-токена Actions он
либо упадёт, либо опубликует пакет без подписи, которую потом не добавить.

## Проверка после публикации

```bash
npm view infobus-kz                       # последняя версия, dist-tags, описание
npm view infobus-kz@0.1.0 --json          # метаданные конкретной версии
npm view infobus-kz time --json           # когда что опубликовано
```

Что смотреть глазами:

- на странице `https://www.npmjs.com/package/infobus-kz` появился бейдж
  provenance и ссылка на коммит;
- `npm i infobus-kz@0.1.0` в пустой папке ставится без peer-предупреждений
  (peer `@bejiihiu/design-contracts` опциональный);
- в установленном пакете есть `CHANGELOG.md` и `README.ru.md`.

## Откат

Версию из npm удалить можно только в течение 72 часов, и только если у неё нет
зависимых пакетов. Практически всегда правильный откат — депрекация и новый
патч:

```bash
# помечаем плохую версию, установка продолжает работать с предупреждением
npm deprecate infobus-kz@0.1.0 "Сломаны типы в prediction(); используйте 0.1.1"

# или снять с публикации в первые 72 часа
npm unpublish infobus-kz@0.1.0
```

Опубликованную версию перезаписать нельзя: `npm publish` той же версии вернёт
`403`. Выпускайте новую (`0.1.1`) и депрецируйте старую. Тег с ошибкой
удаляется отдельно:

```bash
git tag -d v0.1.0
git push origin :refs/tags/v0.1.0
```

GitHub Release, созданный workflow, при этом остаётся — удалите его вручную или
через `gh release delete v0.1.0`.

## Если что-то упало

- `403 Forbidden` на `npm publish` — истёк или не тот `NPM_TOKEN`; проверьте
  право на пакет и тип токена (automation, не publish-only).
- `You cannot publish over the previously published versions` — версия уже в
  реестре; поднимите её.
- `provenance` не появился — job запущен не из GitHub Actions, либо у workflow
  нет `id-token: write`.
- `gh: Not Found` на создании релиза — у `GITHUB_TOKEN` нет `contents: write`
  (см. `permissions` в workflow) либо тег не запушен.
