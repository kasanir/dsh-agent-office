# dsh-agent-office — контракт разработки (читать до кода)

Плагин DSH, который рисует анимированный пиксельный офис команды агентов: агенты за столами,
доска задач, переписка агентов, статусы и действия. Стиль утверждён: пиксель-арт, вид сверху с
лёгкой изометрией, спрайты рисуются процедурно (никаких внешних ассетов).

## Жёсткие правила

- Клиентские файлы (`src/office-*.js`) — **plain browser JS**, никаких `import`/`export`, никакого JSX,
  никаких npm-зависимостей. Каждый файл — IIFE, который кладёт свои функции в общий namespace:

  ```js
  (function () {
    'use strict';
    const O = (globalThis.__DSH_OFFICE__ = globalThis.__DSH_OFFICE__ || {});
    // ... код ...
    O.имяФункции = имяФункции;
  })();
  ```

- Целевой браузер — Chromium внутри DSH (современный) и Node 24 для тестов. ES2022 можно.
- Никакой сети, никакого `localStorage` (кроме необязательного), никаких записей на диск из клиента.
- Только `Office.react` (ставится entry-файлом) для React; UI-слой **не должен** зависеть от React
  (см. ниже: vanilla-DOM app, React только в обёртке Lead-а).
- CSS-классы с префиксом `dsh-office-`; стили — строкой в `O.officeCss` (инъекция делает entry).
- Тема: цвета из CSS-переменных DSH (`var(--dsw-alias-...)`) с fallback-значениями. Canvas-цвета
  UI передаёт сцене явно (см. `theme` ниже), разрешая переменные через `getComputedStyle`.
- Русские строки — только через словарь `t(...)` (ключи в списке ниже), не хардкодить в разметке
  (кроме отладочного превью, где передаётся собственный `t`).
- Тесты: `node --test tests/*.test.mjs` (Node 24). Node-бинарь:
  `~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node`.

## Владение файлами (не выходить за рамки)

| Файл | Владелец |
|---|---|
| `src/office-model.js`, `src/office-scene.js`, `harness/scene-preview.html`, `harness/mock-data.js`, `tests/office-model.test.mjs` | scene-artist |
| `src/office-data.js`, `src/office-app.js`, `src/office-styles.js`, `tests/office-data.test.mjs` | ui-builder |
| `src/client-entry.js`, `src/host-projection.js`, `lib/index.js`, `build.mjs`, `harness/preview.html`, `tests/host-projection.test.mjs`, `package.json`, `cordis.patch.yml`, `install.sh`, `README.md`, `docs/` | Lead |
| `research/**`, `probe/**` | api-scout |

Чужие файлы не редактировать. Нужное изменение в чужом файле — сообщение Lead-у.

## Данные (контракт)

### Wire-view проекции `agentOffice` (host-половина, регистрирует Lead)

Ключ проекции: `agentOffice`, на каждую сессию (реально наполняется только у сессии лида).

```ts
type OfficeView = {
  messages: OfficeMessage[]        // хронологически, новые в конце, максимум последние 100
  dropped: number                  // сколько старых вытеснено
  failure?: string
}
type OfficeMessage = {
  id: string
  senderId: string
  senderName: string
  targetId: string
  text: string                     // текст из content-блоков, обрезан до 1500 символов
  at: number                       // монотонный seq события (или timestamp)
}
```

### Готовые проекции DSH (читаются как есть)

`agentTeam` (DSH 0.2.2+, доска задач; ростера в ней больше нет):

```ts
type TeamView = {
  tasks: { id, revision, subject, description, status: 'pending'|'in_progress'|'completed',
           blockedBy: string[], writeScopes: string[], ownerName?: string, ready: boolean,
           writeScopeWarnings: string[] }[]
  failure?: string
}
```

Ростер в 0.2.2 — `subagentCatalog` лида (wire-view, массив):

```ts
type CatalogEntry = {
  id: string
  createdAt: number
  mode: 'continuable'|'one-shot'|'external'|'unknown'
  label?: string
  name?: string
}
```

`O.buildRoster(catalog)` превращает его в участников офиса: `name` берётся из `name` → `label` → id,
`mode: 'one-shot'|'external'` пропускается (это не тиммейты), остальные получают роль `teammate`.
Для DSH ≤ 0.2.1 совместимость сохранена: если `subagentCatalog` нет, `deriveOfficeState` читает
`team.members` (там поля `{ id, name, role, phase, error? }`).

### Нормализованное состояние для сцены и UI (`deriveOfficeState`)

```ts
type OfficeState = {
  agents: OfficeAgent[]            // lead первым, затем тиммейты в порядке создания
  tasks: OfficeTask[]
  chat: OfficeMessage[]
  selectedAgentId?: string
  revision: number                 // растёт при изменении входных данных
  now: number                      // Date.now()
}
type OfficeAgent = {
  id: string
  name: string
  role: 'lead'|'teammate'
  status: 'running'|'inactive'|'provisioning'|'failed'
  error?: string
  task: { id: string, subject: string, status: string } | null   // текущая (in_progress) или последняя completed
  completed: number                // сколько задач агент завершил
  lastMessage: { text: string, fromName: string, toName: string, direction: 'in'|'out', at: number } | null
  unread: number                   // сообщения к агенту с момента его последнего «прочтения» (эвристика)
  model?: string
}
type OfficeTask = {
  id: string
  subject: string
  description?: string
  status: 'pending'|'in_progress'|'completed'
  ownerName?: string
  ready: boolean
  blockedBy: string[]
  warnings: string[]
}
```

## API сцены (владелец: scene-artist)

```js
const scene = O.createOfficeScene({
  canvas,                    // HTMLCanvasElement
  theme,                     // см. ниже
  labels: {                  // подписи, которые сцена рисует сама
    lead: 'Лид',             // бейдж на столе лида
    typing: 'печатает…',
    idle: 'отдыхает',
    provisioning: 'подключается…',
    failed: 'ошибка',
    noTask: 'без задачи',
  },
  reducedMotion: false,      // при true — без длинных пробежек, только fade/мигание
  onSelectAgent: (agentId) => {},   // клик по агенту (id или null)
  onSelectTask: (taskId) => {},     // клик по карточке на доске
})
scene.setState(officeState)  // идемпотентно; изменения триггерят анимации (переходы, баблы, конфетти)
scene.setTheme(theme)
scene.setPaused(bool)
scene.setSpeed(0.5..2)
scene.setSelectedAgent(id|null)   // подсветка
scene.zoomIn() / scene.zoomOut() / scene.fit()
scene.resize()               // вызывается автоматически через ResizeObserver, но метод обязателен
scene.destroy()
```

`theme` (hex/rgba-строки, разрешает UI):
`bg, floor, floorAlt, wall, wallTrim, desk, deskEdge, chair, skin, hair, shirt, shirtAlt, pants, screen,
screenGlow, text, textDim, accent, ok, warn, err, bubbleBg, bubbleText, bubbleBorder, shadow, plant,
coffee, board, boardCard, selection, confetti[]`.

Сцена обязана:
- работать при 1..16 агентах, детерминированно раскладывать офис (seed от id агента);
- не падать при пустых/неполных данных (`agents: []`, `tasks: []`, `chat: []`);
- держать 60 fps на 16 агентах, ставиться на паузу при `document.hidden`;
- корректно себя вести при `prefers-reduced-motion` (передаётся флагом);
- не рисовать за пределами canvas; учитывать `devicePixelRatio`;
- клик/ховер: hit-test агентов и карточек доски → колбэки;
- рисовать доску задач на стене (колонки pending/in_progress/completed, мини-карточки, галочки),
  столы, кулер/кофе-зону, переговорку для provisioning, окно с параллаксом облаков;
- анимации: печать (running), ходьба к получателю сообщения и обратно, баблы с текстом реплики (до 90
  символов, обрезка с «…»), кофе/прогулка при idle, красная лампа при failed, конфетти при completed
  задаче, плавные переходы статусов.

Экспорт для тестов из `office-model.js` (чистые функции без DOM):
`O.sceneModel = { layoutWorld(agents, opts), createWorld(state, opts), stepWorld(world, state, dtMs, opts),
hitTest(world, x, y), worldToScreen(...), clampBubbleText(text, max), classifyActivity(agent) }`.
`office-model.js` не должен обращаться к DOM/canvas/`window` — тестируется в Node.

## API UI-слоя (владелец: ui-builder)

```js
// office-data.js
O.buildRoster(subagentCatalog) -> { id, name, role: 'teammate', phase: 'active' }[]
O.deriveOfficeState({ team, members, office, runningSignature, selectedSessionId, now }) -> OfficeState
//   team/office — проекции или undefined; members — ростер (buildRoster(catalog) или legacy team.members);
//   runningSignature — строка '0/1' по членам ростера (0 = не running, 1 = running); undefined-tolerant.

// office-app.js — vanilla DOM, без React
O.createOfficeApp(container, {
  t,                          // (key, vars?) => string
  onOpenAgentSession: (agentId) => void,   // «открыть беседу участника»
  reducedMotion: boolean,
}) -> {
  update(state /* OfficeState */),
  setTheme(theme),            // прокидывает в сцену и перекрашивает панели (data-theme)
  destroy(),
}

// office-styles.js
O.officeCss = '...'           // весь CSS строкой, классы dsh-office-*
```

UI обязан:
- полноэкранная раскладка: верхняя панель (заголовок, счётчики, кнопки пауза/скорость/зум),
  центр — canvas сцены, правая колонка 320–360px с вкладками «Чат» / «Доска» / «Агент»;
- на узких окнах (<900px) правая колонка уходит вниз/под сцену;
- чат: лента сообщений (аватар-инициал, `from → to`, текст, время), автоскролл вниз, пока
  пользователь не отскроллил вверх; пустое состояние;
- доска: три колонки, карточки с владельцем, зависимостями, подсветкой active/ready/blocked;
- карточка агента: имя, роль, статус, модель, текущая задача, кнопка «открыть беседу»;
- клик по агенту на сцене и по карточке в списке выбирает агента (подсветка в сцене и в UI);
- пустое состояние: если команды нет — аккуратная заглушка с подсказкой, что нужна Agent Teams-сессия;
- `prefers-reduced-motion`: без пульсаций/тряски;
- не течёт: `destroy()` снимает RAF, ResizeObserver, слушатели, таймеры.

Тема: UI резолвит CSS-переменные DSH в `theme` для сцены (`getComputedStyle`), при смене темы
(`MutationObserver` на `body[data-ds-dark-theme]`) пересчитывает и вызывает `scene.setTheme`.

Ключи локали (`t`), которые UI использует:
`page.title, page.subtitle (шаблон с {agents}/{running}/{idle}), page.description, empty.title, empty.body,
empty.hint, status.running, status.inactive,
status.provisioning, status.failed, board.title, board.pending, board.in_progress, board.completed,
board.empty, board.owner, board.unowned, board.ready, board.blocked, board.overlap, chat.title, chat.empty,
chat.fromTo, chat.now, agent.title, agent.roleLead, agent.roleTeammate, agent.open, agent.currentTask,
agent.noTask, agent.model, agent.tasksDone, agent.close, controls.pause, controls.play, controls.speed,
controls.zoomIn, controls.zoomOut, controls.fit, controls.selected, scene.hint, board.expand, chat.expand`.

## Сборка и интеграция (Lead)

`build.mjs` конкатенирует в `lib/client.js`:
header ModuleLoader → `O.react = require('react')` → `src/office-model.js` → `src/office-data.js` →
`src/office-scene.js` → `src/office-styles.js` → `src/office-app.js` → `src/client-entry.js` → footer.
Поэтому порядок объявления функций не важен (всё в одном scope через `O`), но каждый файл должен
быть валидным самостоятельным IIFE (его же грузит превью-харнесс через `<script src>`).

`src/client-entry.js` пишется как тело factory (имеет доступ к `O`, `exports`, `require`).
Регистрация: `inject = ['sessions', 'slots', 'locale', 'layout', 'uiWorkspace']`, main-панель
`key: 'office'` + пункт `sidebar.panellist` c `id: 'office'`, `label: () => t('panel')`.
React-обёртка (в entry) вызывает `useSessions` (2–3 селектора), `deriveOfficeState`, монтирует
`createOfficeApp` в `useEffect`, обновляет `app.update(state)`.

## Превью

`harness/preview.html` (Lead) грузит `src/*.js` + `harness/mock-data.js` и монтирует `createOfficeApp`
с мок-данными (без React) — вся сцена и панели видны без установки плагина.
`harness/scene-preview.html` (scene-artist) — только сцена с автопрокруткой сценария.

## Проверка перед сдачей

1. `node --test tests/*.test.mjs` — зелёный.
2. `node --check` для всех `src/*.js` не применим к IIFE-скриптам? применим — синтаксис.
3. `node build.mjs` → `lib/client.js` без ошибок; повторная сборка детерминирована.
4. Превью открывается и анимируется (проверяет человек; скриншот в docs/ при возможности).
5. Интеграция: headless `dsh web` с временным профилем отдаёт бандл (Lead).
