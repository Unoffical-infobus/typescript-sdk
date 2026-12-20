# Зависимости и автообновление

Обновления ведёт Dependabot, PR на него смотрит отдельный воркфлоу. Правила
такие: минорные и патч-обновления уезжают в `main` сами, если зелёный CI;
мажорные и всё, что может сломать сборку, ждут человека.

## Как устроен Dependabot

Конфигурация — [`.github/dependabot.yml`](../.github/dependabot.yml).

| Что | Значение |
|---|---|
| Экосистемы | `npm` (`package.json` + `package-lock.json`) и `github-actions` |
| Расписание | раз в неделю, понедельник, часовой пояс `Europe/Almaty` |
| Лимит открытых PR | 10 на экосистему |
| Префикс коммита и заголовка PR | `chore(deps)` |
| Метка | `dependencies` |

Группы PR:

- `dev-minor-patch` — минорные и патч-обновления `devDependencies` приходят
  одним PR, а не десятком;
- `actions` — то же для версий GitHub Actions;
- всё, что не попало в группы (мажоры, обновления `dependencies`), приходит
  отдельным PR на каждую зависимость.

### Что не обновляется

`typescript` заморожен на `>=6.1.0`:

```yaml
ignore:
  - dependency-name: typescript
    versions:
      - ">=6.1.0"
```

Причина — тулинг. `typescript-eslint` 8 и `typedoc` 0.28 не поддерживают
TypeScript 7, а их peer-диапазоны кончаются на 6.1. Обновиться раньше их
означает красный `npm run lint` и сломанную генерацию документации.

Когда поддержка появится (свежие релизы `typescript-eslint` и `typedoc`
начнут заявлять TS 7 в peer-зависимостях), правило снимается:

1. удалить блок `ignore` из `.github/dependabot.yml`;
2. поднять `typescript` в `devDependencies` вручную или дать Dependabot
   сделать PR на следующем прогоне;
3. прогнать `npm run typecheck && npm run lint && npm test && npm run build`.

## Что мержится само

Воркфлоу [`.github/workflows/dependabot-auto-merge.yml`](../.github/workflows/dependabot-auto-merge.yml)
включает auto-merge для PR от `dependabot[bot]`, если тип обновления не
мажорный. Дальше PR сливается сам, но только после того, как обязательные
проверки CI стали зелёными, — `gh pr merge --auto` не обходит защиту ветки.

Авто-мерж получают:

- патч- и минорные обновления — по отдельности и внутри групп
  `dev-minor-patch` и `actions`;
- обновления GitHub Actions, если это не мажорный переход (`v4` → `v5` —
  мажор).

## Что требует человека

- **Мажорные обновления.** В PR приходит комментарий с напоминанием.
  Авто-мерж не включается: сначала читаем changelog и breaking changes,
  потом мержим руками.
- **Всё, что сломало CI.** Auto-merge стоит в очереди, но не сработает, пока
  проверки красные. Красный PR от Dependabot — это задача, а не шум.
- **`typescript` 6.1 и выше** — не приходит вообще, см. `ignore` выше.

## Настройки репозитория

Воркфлоу работает только при двух условиях в настройках репозитория:

1. **Settings → General → Allow auto-merge** включён. Без этого
   `gh pr merge --auto` падает с ошибкой.
2. В `main` есть защита ветки с обязательными проверками CI. Auto-merge
   ждёт именно их; без защиты PR сольётся сразу, не дождавшись тестов.

Воркфлоу висит на `pull_request`, а не на `pull_request_target`. Это осознанно:
`pull_request_target` даёт права на запись воркфлоу, который запускается в
контексте базовой ветки, и вместе с checkout кода из PR превращается в дыру.
На `pull_request` токен из fork-PR приходит только на чтение, поэтому чужие PR
не могут ничего смержить.

## Проверить руками

```bash
npm outdated                  # что отстало от registry
npm outdated --long           # то же плюс тип зависимости
git log --oneline -- package-lock.json | head -20
```

Посмотреть, что Dependabot видит в конфиге: **Insights → Dependency graph →
Dependabot**, там же история прогонов и ошибки разбора `dependabot.yml`.
