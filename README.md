# dsh-agent-office

English | [Русский](#русский)

Animated pixel-art **office for a DeepSeek Harness agent team**: a page in the Web GUI where the lead and
teammates sit at desks, type, walk to each other with messages, and the task board on the wall stays live.

The plugin writes nothing to disk, makes no network calls and does not change how the team works: it only
reads the session projections DSH already produces and draws them.

![The office scene with eight agents working, dark theme](docs/screenshots/office-scene-dark.png)

![The same team in the light theme](docs/screenshots/office-scene-light.png)

> Scene screenshots are rendered from the plugin's own scene code with the preview-harness demo data;
> the live page mounts the same canvas inside the DSH panel.

## What you get

- **The office** — 2D canvas in a cosy top-down 2.5D pixel style: the lead behind a glass partition,
  teammate pods with fabric screens, a kitchen with a coffee machine and a bar, a lounge, a meeting room,
  a back office, a window wall with parallax clouds, a clock and the task board. Floors are zoned (carpet,
  wood, tile), lamps cast light pools, dust drifts in the window beam. Everything is procedural, no assets,
  1–16 agents, and the layout adapts: a small team leaves room for a support nook and a huddle zone;
  before the first teammate arrives the pod area becomes a reading room.
- **Movement** — agents walk in four directions and leave the chair at the desk; routing is **A\*** over a
  walkability grid, going around furniture and walls, taking approach slots, queueing instead of overlapping
  (routes are cached and replanned only for a new target).
- **Agent states** — `running` types at the desk (live screens: code, caret, progress bar, desk glow),
  `inactive` drinks coffee or wanders, `provisioning` materializes in the meeting room and walks to its
  desk, `failed` gets a red lamp and a visit from a colleague.
- **Interactions** — message delivery by courier (envelope, walk to the recipient, bubbles, return), task
  claim and completion with a trip to the board and a flying sticker, collaborations at the huddle zone,
  coffee runs with a queue at the machine, periodic board walks by the lead.
- **Team chat and task board** — a side panel shows the conversation (who → whom, text) while a new message
  becomes a courier walk on the scene; the board has three columns, owners, dependencies, file overlaps and
  "takeable / blocked" highlighting, and a finished task gets a check, a sticker and confetti.
- **Controls and accessibility** — pause, speed 0.5×–2×, zoom, fit-to-office; a click on an agent opens its
  card with an "Open conversation" button; light and dark themes follow DSH variables, `prefers-reduced-motion`
  is honoured, `Esc` clears the selection and `1`/`2`/`3` switch tabs.

## Requirements

- DSH **0.2.1** or newer (Desktop or `dsh web`) with Agent Teams enabled
  (`dsh-experimental-agent-team`, `dsh-experimental-tool-agent-team`, durable session storage).
  Tested on `0.2.1-rc.3` and `0.2.2-rc.5`.
- Node.js ≥ 22 only if you build the client bundle yourself; the installed package ships it.
- A session that actually has a team — a lead plus a teammate or a task. A plain single-agent session shows
  a tidy empty state.

## Install

The plugin has two halves: the host half registers the `agentOffice` session projection (the team chat),
the client half draws the page. **Restart DSH after installing.**

```bash
dsh plugin --profile desktop add github:kasanir/dsh-agent-office
```

Then **Cmd-Q** in DeepSeek Harness, open it again, and an **Office** item appears in the left sidebar.

From a local checkout, `./install.sh` does the same against a linked directory, builds `lib/client.js` when
it is missing and verifies the result. `--manual` and `--manual-uninstall` cover the no-CLI path, and
`--uninstall` removes the plugin; do not mix the CLI and manual installs, two loader rows with the same
`id: agent-office` break profile startup.

## How it works

```
Lead session log ──► sessionProjections ──► snapshot ──► ctx.sessions.list (browser)
  team/message/queued   agentOffice (this plugin)        │
  team/task             agentTeam (stock DSH)            │
  subagent/catalog      subagentCatalog (stock DSH)      ▼
                                            React wrapper main/office
                                                   │ deriveOfficeState()
                                                   ▼
                                   createOfficeApp (vanilla DOM) ──► office-scene (canvas)
```

- **Host** (`lib/index.js`, `src/host-projection.js`) registers the `agentOffice` projection, which folds
  `team/message/queued` events from the lead's log into a compact wire view (the last 100 messages, text
  taken from content blocks, trimmed to 1500 characters). Events that are not chat return the same state
  reference, so the projection registry publishes nothing extra.
- **Client** (`lib/client.js`, built from `src/`) registers ru/en locales, styles, the `office` main panel
  and a `sidebar.panellist` item. A thin React wrapper subscribes to `ctx.sessions.list` and
  `ctx.uiWorkspace.selection`, normalizes the data into `OfficeState` and hands it to a vanilla-DOM app; the
  scene is a separate canvas module.
- **No new RPC and no network**: only the projections and live session statuses DSH already exposes.

## Limitations

- Agent Teams is experimental: DSH **0.2.2** moved the roster out of `agentTeam.members` into the Lead's
  `subagentCatalog`. The office reads the catalog and keeps the legacy `team.members` path as a fallback;
  the adjustments are localized in `office-data.js`.
- The chat is built from historical `team/message/queued` events, not the transcripts of the agents' own
  conversations. Fresh `send_message` deliveries use the target Agent inbox, so they may not reach the feed.
- A message's `at` is an event number rather than a timestamp, so the feed is ordered but shows no times
  (only a "now" marker on the latest message).
- The agent card may lack a model, because neither `agentTeam` nor `subagentCatalog` exposes it in its
  wire view.
- The unread marker is a heuristic (incoming messages after the agent's last reply) and is not persisted.

## Development

```bash
node build.mjs             # rebuild lib/client.js after editing src/
node --test tests/*.test.mjs
node --check lib/client.js
node tools/boot-check.mjs  # end-to-end: compose a throwaway DSH home, boot it, fetch the bundle
```

The 87 tests cover the projection, the roster from `subagentCatalog`, the scene model, walking directions,
A\* routing and approach slots, seat geometry, interaction pacing, z-order and the static cache, label
placement and renderer smoke tests.
The boot check passes 10/10 on `0.2.2-rc.5`.

## License

MIT.

## Русский

Анимированный пиксельный **офис команды агентов** для DeepSeek Harness (DSH): отдельная страница в Web
GUI, где лид и тиммейты сидят за столами, печатают, ходят друг к другу с сообщениями, а на стене висит
живая доска задач. Скриншоты — в английской части выше.

Плагин ничего не пишет на диск, не ходит в сеть и не меняет поведение команды: он только читает уже
существующие проекции сессии и рисует их.

### Что внутри

- **Офис** — canvas 2D, уютный пиксель-арт в духе top-down 2.5D: лид за стеклянной перегородкой, поды
  тиммейтов с тканевыми экранами, кухня с кофемашиной и баром, лаунж, переговорка, back-office, стена с
  окном (параллакс облаков, жалюзи, шторы), часы, постеры и живая доска задач. Полы зонированы, лампы
  дают световые пятна, в луче окна видны пылинки. Всё процедурно, без ассетов, 1–16 агентов; при
  маленькой команде освободившееся место занимают support-нук и хаддл-зона, а пока тиммейтов нет — поды
  становятся читальным уголком.
- **Движение** — направленная ходьба (спереди, со спины, профиль с зеркалированием), кресло остаётся у
  стола, когда агент уходит; **A\*-навигация** по сетке проходимости — агенты обходят мебель и стены,
  занимают подход-слоты, ждут в очереди и не стакаются.
- **Состояния** — `running` печатает за столом (живые экраны: код, каретка, прогресс-бар, подсветка
  стола), `inactive` пьёт кофе или гуляет, `provisioning` материализуется в переговорке и идёт к своему
  столу, `failed` — красная лампа и визит участия от коллеги.
- **Взаимодействия** — доставка сообщений курьером (конверт, подход к столу получателя, баблы, возврат),
  claim и complete задач с походом к доске и полётом стикера, спонтанные коллаборации у хаддл-зоны,
  кофе-раны с очередью к кофемашине, периодический обход доски лидом.
- **Чат и доска** — лента в боковой панели показывает переписку (кто → кому, текст), а на сцене новое
  сообщение превращается в прогулку курьера с баблом; у доски три колонки, владельцы, зависимости,
  пересечения файлов и подсветка «можно брать / заблокировано».
- **Управление и доступность** — пауза, скорость 0.5×–2×, зум, «вписать офис»; клик по агенту открывает
  его карточку с кнопкой «Открыть беседу»; светлая и тёмная темы из переменных DSH,
  `prefers-reduced-motion`, `Esc` и `1`/`2`/`3`.

### Требования

- DSH **0.2.1** или новее (Desktop или `dsh web`) с включёнными Agent Teams
  (`dsh-experimental-agent-team`, `dsh-experimental-tool-agent-team`, durable-хранилище сессий).
  Проверено на `0.2.1-rc.3` и `0.2.2-rc.5`.
- Node.js ≥ 22 — только для сборки бандла; в установленном пакете он уже собран.
- Сессия, в которой есть команда: лид плюс хотя бы один тиммейт или задача. В одиночной сессии плагин
  показывает аккуратную заглушку.

### Установка

```bash
dsh plugin --profile desktop add github:kasanir/dsh-agent-office
```

Затем **Cmd-Q** в DeepSeek Harness → открыть заново → в левом сайдбаре появится пункт **«Офис»**.
Плагин состоит из двух половин (host-проекция `agentOffice` и клиентская страница), поэтому перезапуск
обязателен.

Из локального чекаута то же делает `./install.sh` (собирает `lib/client.js`, если его нет, ставит
`link:` и проверяет результат). Флаги `--manual` / `--manual-uninstall` — путь без CLI, `--uninstall` —
удаление. Не смешивайте оба пути: две строки загрузчика с `id: agent-office` ломают старт профиля.

### Ограничения

- Agent Teams экспериментален: в DSH **0.2.2** ростер переехал из `agentTeam.members` в
  `subagentCatalog` лида. Офис читает каталог, а старый `team.members` оставлен фолбэком; правки
  локализованы в `office-data.js`.
- Чат строится на исторических событиях `team/message/queued`, а не на транскриптах бесед агентов.
  Свежие доставки `send_message` идут в inbox целевого агента и могут не попасть в ленту.
- `at` у сообщений — номер события в логе, а не время: лента сортируется по нему, время не показывается.
- В карточке агента может не быть модели: ни `agentTeam`, ни `subagentCatalog` не отдают её в wire-view.
- Индикатор непрочитанного — эвристика, не персистится.

### Разработка

```bash
node build.mjs             # пересобрать lib/client.js после правок src/
node --test tests/*.test.mjs
node --check lib/client.js
node tools/boot-check.mjs  # сквозная проверка на временном DSH_HOME
```

87 тестов покрывают проекцию, ростер из `subagentCatalog`, модель сцены, направления ходьбы,
A\*-навигацию и подход-слоты, геометрию посадки, темп взаимодействий, z-order и статический кеш,
расстановку подписей и smoke-тесты рендерера.
Boot-check проходит 10/10 на `0.2.2-rc.5`.

### Лицензия

MIT.
