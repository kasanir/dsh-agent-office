/* ---- src/client-entry.js — browser entry (factory body, assembled by build.mjs) ---- */
/*
 * dsh-agent-office — Web half.
 *
 * Registers the localized copy, the pixel-office styles, a full-screen `main`
 * panel keyed `office`, and its sidebar launcher. The panel is root-scoped: it
 * learns the active Session from `ctx.uiWorkspace.selection` and reads the
 * Lead Session's `agentTeam` + agentOffice projections from the Session list
 * store, so no extra RPC is involved.
 *
 * The React component here is intentionally thin: it only subscribes to
 * stores and hands a normalized state to the vanilla-DOM app in office-app.js.
 */

/** Reduced-motion preference; the scene and UI honour it. */
if (typeof Office.prefersReducedMotion !== 'function') {
  Office.prefersReducedMotion = () => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches === true;
    } catch {
      return false;
    }
  };
}

/** Snapshot used when the renderer does not supply the session-status hook. */
const EMPTY_STATUS_MAP = new Map();

/** Stand-in for `useSessionStatus` in a renderer without the session-status source. */
function useAbsentSessionStatus(selector) {
  return selector(EMPTY_STATUS_MAP);
}

/**
 * Rows of the session-list snapshot. DSH 0.2.2 exposes `items`; older builds
 * exposed `ids` + `byId`, so both shapes are tolerated.
 */
function sessionListRows(listSnapshot) {
  if (Array.isArray(listSnapshot?.items)) return listSnapshot.items;
  const ids = Array.isArray(listSnapshot?.ids) ? listSnapshot.ids : [];
  return ids
    .map((id) => listSnapshot?.byId?.[id])
    .filter((row) => row !== undefined && row !== null);
}

/** One row of the session-list snapshot by session id, across both shapes. */
function sessionRow(listSnapshot, sessionId) {
  const direct = listSnapshot?.byId?.[sessionId];
  if (direct !== undefined) return direct;
  for (const row of sessionListRows(listSnapshot)) {
    const id = row?.sessionId ?? row?.id;
    if (id === sessionId) return row;
  }
  return undefined;
}

/**
 * Pick the team to visualize: the selection's lead when its team projection is
 * already attached, otherwise any session that owns a team (teammates in the
 * subagent catalog, or tasks on the board; prefer the running/newest one).
 * Keeps the panel useful after reloads where `selection` is empty or points at
 * a session without a team.
 */
function findLeadSessionId(selection, listSnapshot) {
  const candidate = resolveLeadSessionId(selection);
  const teamViewOf = (sessionId) => listSnapshot?.projectionsBySession?.[sessionId]?.values?.agentTeam;
  const catalogOf = (sessionId) => listSnapshot?.projectionsBySession?.[sessionId]?.values?.subagentCatalog;
  // Every Session owns a synthetic lead-only `agentTeam` view, so presence is
  // not evidence of a team: a fallback candidate needs teammates or tasks.
  const hasRealTeam = (sessionId) => {
    const view = teamViewOf(sessionId);
    if (view === undefined || view === null) return false;
    const members = Array.isArray(view.members) ? view.members : [];
    const tasks = Array.isArray(view.tasks) ? view.tasks : [];
    const catalog = catalogOf(sessionId);
    return members.length > 1 || tasks.length > 0 || (Array.isArray(catalog) && catalog.length > 0);
  };
  // An explicit selection stays authoritative: a lead-only office is legitimate.
  if (candidate !== undefined && teamViewOf(candidate) !== undefined) return candidate;
  let best;
  let bestRunning = false;
  let bestUpdatedAt = -1;
  for (const row of sessionListRows(listSnapshot)) {
    const sessionId = row?.sessionId ?? row?.id;
    if (typeof sessionId !== 'string' || !hasRealTeam(sessionId)) continue;
    const running = row?.running === true;
    const updatedAt = typeof row?.updatedAt === 'number' ? row.updatedAt : 0;
    const better = best === undefined
      || (running && !bestRunning)
      || (running === bestRunning && updatedAt > bestUpdatedAt);
    if (better) {
      best = sessionId;
      bestRunning = running;
      bestUpdatedAt = updatedAt;
    }
  }
  return best ?? candidate;
}

const OFFICE_NS = 'agent-office';
const OFFICE_PANEL_ID = 'office';

const OFFICE_EN = {
  panel: 'Office',
  'page.title': 'Agent office',
  'page.subtitle': '{agents} in team · {running} working · {idle} idle',
  'page.description': 'Live view of the team: who is working, what is on the board, and what they say to each other.',
  'empty.title': 'This session has no Agent Team',
  'empty.body': 'The office comes alive as soon as the Lead creates teammates and shared tasks.',
  'empty.hint': 'Open a session with an active team, or ask the Lead to create one.',
  'status.running': 'Working',
  'status.inactive': 'Inactive',
  'status.provisioning': 'Provisioning',
  'status.failed': 'Failed',
  'board.title': 'Task board',
  'board.pending': 'Pending',
  'board.in_progress': 'In progress',
  'board.completed': 'Completed',
  'board.empty': 'No tasks on the board yet.',
  'board.owner': 'Owner',
  'board.unowned': 'Unowned',
  'board.ready': 'Ready',
  'board.blocked': 'Blocked',
  'board.overlap': 'Write scope overlap',
  'chat.title': 'Team chat',
  'chat.empty': 'No messages yet. Teammates will show up here as they talk.',
  'chat.fromTo': '{from} → {to}',
  'chat.now': 'now',
  'agent.title': 'Agent',
  'agent.roleLead': 'Lead',
  'agent.roleTeammate': 'Teammate',
  'agent.open': 'Open conversation',
  'agent.currentTask': 'Current task',
  'agent.noTask': 'No task claimed',
  'agent.model': 'Model',
  'agent.tasksDone': 'Completed tasks',
  'agent.close': 'Clear selection',
  'controls.pause': 'Pause animation',
  'controls.play': 'Resume animation',
  'controls.speed': 'Speed',
  'controls.zoomIn': 'Zoom in',
  'controls.zoomOut': 'Zoom out',
  'controls.fit': 'Fit office',
  'controls.selected': 'Selected',
  'scene.hint': 'Click an agent or a card on the whiteboard',
  'board.expand': 'Show full board',
  'chat.expand': 'Show full chat',
};

const OFFICE_RU = {
  panel: 'Офис',
  'page.title': 'Офис агентов',
  'page.subtitle': '{agents} в команде · {running} работают · {idle} отдыхают',
  'page.description': 'Живая картина команды: кто работает, что на доске и о чём агенты переписываются.',
  'empty.title': 'В этой сессии нет команды агентов',
  'empty.body': 'Офис оживёт, как только лид создаст тиммейтов и общие задачи.',
  'empty.hint': 'Откройте сессию с активной командой или попросите лида её создать.',
  'status.running': 'Работает',
  'status.inactive': 'Неактивен',
  'status.provisioning': 'Подключается',
  'status.failed': 'Ошибка',
  'board.title': 'Доска задач',
  'board.pending': 'Ожидают',
  'board.in_progress': 'В работе',
  'board.completed': 'Готово',
  'board.empty': 'На доске пока нет задач.',
  'board.owner': 'Владелец',
  'board.unowned': 'Не назначена',
  'board.ready': 'Можно брать',
  'board.blocked': 'Заблокирована',
  'board.overlap': 'Пересечение файлов',
  'chat.title': 'Чат команды',
  'chat.empty': 'Сообщений пока нет. Реплики агентов появятся здесь.',
  'chat.fromTo': '{from} → {to}',
  'chat.now': 'сейчас',
  'agent.title': 'Агент',
  'agent.roleLead': 'Лид',
  'agent.roleTeammate': 'Тиммейт',
  'agent.open': 'Открыть беседу',
  'agent.currentTask': 'Текущая задача',
  'agent.noTask': 'Задача не взята',
  'agent.model': 'Модель',
  'agent.tasksDone': 'Завершено задач',
  'agent.close': 'Снять выделение',
  'controls.pause': 'Пауза',
  'controls.play': 'Продолжить',
  'controls.speed': 'Скорость',
  'controls.zoomIn': 'Приблизить',
  'controls.zoomOut': 'Отдалить',
  'controls.fit': 'Вписать офис',
  'controls.selected': 'Выбран',
  'scene.hint': 'Кликните агента или карточку на доске',
  'board.expand': 'Вся доска',
  'chat.expand': 'Весь чат',
};

/** Browser service dependencies: navigation, session stores, slots, copy. */
const OFFICE_INJECT = ['sessions', 'slots', 'locale', 'uiWorkspace'];

/** Read one DSH snapshot store through `useSyncExternalStore`. */
function useOfficeSnapshot(store) {
  const React = Office.react;
  return React.useSyncExternalStore(
    (listener) => (store !== undefined && typeof store.subscribe === 'function'
      ? store.subscribe(listener)
      : () => {}),
    () => (store !== undefined && typeof store.getSnapshot === 'function'
      ? store.getSnapshot()
      : undefined),
  );
}

/** Resolve the Lead Session id from a Workspace selection (`/lead` or `/lead/member`). */
function resolveLeadSessionId(selection) {
  if (selection === undefined || selection === null) return undefined;
  const address = selection.subagentAddress;
  if (address !== undefined && address !== null && typeof address.parentSessionId === 'string') {
    return address.parentSessionId;
  }
  return typeof selection.sessionId === 'string' ? selection.sessionId : undefined;
}

/** Build the per-agent running signature `'0/1'` in roster order. */
function buildRunningSignature(listSnapshot, members, statusMap) {
  if (!Array.isArray(members) || members.length === 0) return '';
  let signature = '';
  for (const member of members) {
    const fromStatus = statusMap !== undefined && typeof statusMap.get === 'function'
      ? statusMap.get(member.id)?.running
      : undefined;
    const running = fromStatus !== undefined
      ? fromStatus === true
      : sessionRow(listSnapshot, member.id)?.running === true;
    signature += running ? '1' : '0';
  }
  return signature;
}

/** Thin React host: subscribe, derive, hand the normalized state to the DOM app. */
function OfficePage(props) {
  const React = Office.react;
  const { t, officeContext } = props;
  const useStatus = typeof props.useSessionStatus === 'function' ? props.useSessionStatus : useAbsentSessionStatus;
  const statusMap = useStatus((state) => state);
  const selectionSnapshot = useOfficeSnapshot(officeContext.selectionStore);
  const listSnapshot = useOfficeSnapshot(officeContext.sessionsList);
  const leadSessionId = findLeadSessionId(selectionSnapshot, listSnapshot);
  const projections = leadSessionId === undefined
    ? undefined
    : listSnapshot?.projectionsBySession?.[leadSessionId]?.values;
  const team = projections?.agentTeam;
  const officeView = projections?.agentOffice;
  const catalog = projections?.subagentCatalog;
  // DSH 0.2.2 moved the team roster from `agentTeam.members` to the Lead-owned
  // `subagentCatalog`; keep the old wire view as a fallback for older builds.
  const roster = React.useMemo(() => {
    if (Array.isArray(catalog)) return Office.buildRoster(catalog);
    return Array.isArray(team?.members) ? team.members : [];
  }, [catalog, team]);
  const runningSignature = buildRunningSignature(listSnapshot, roster, statusMap);
  const containerRef = React.useRef(null);
  const appRef = React.useRef(null);
  const lastStateRef = React.useRef(null);
  const leadIdRef = React.useRef(leadSessionId);
  leadIdRef.current = leadSessionId;
  const refreshedRef = React.useRef(new Set());

  React.useEffect(() => {
    if (leadSessionId === undefined) return;
    if (projections !== undefined && projections.subagentCatalog !== undefined) return;
    if (refreshedRef.current.has(leadSessionId)) return;
    refreshedRef.current.add(leadSessionId);
    try {
      const attempt = officeContext.refreshProjections(leadSessionId);
      if (attempt !== undefined && typeof attempt.catch === 'function') attempt.catch(() => {});
    } catch {
      /* projection refresh is best-effort; the empty state still renders */
    }
  }, [leadSessionId, projections]);

  React.useEffect(() => {
    const app = Office.createOfficeApp(containerRef.current, {
      t,
      onOpenAgentSession: (agentId) => officeContext.openAgentSession(agentId, leadIdRef.current),
      reducedMotion: Office.prefersReducedMotion(),
    });
    appRef.current = app;
    if (lastStateRef.current !== null) app.update(lastStateRef.current);
    return () => {
      appRef.current = null;
      app.destroy();
    };
  }, [t]);

  React.useEffect(() => {
    const state = Office.deriveOfficeState({
      team,
      members: roster,
      office: officeView,
      runningSignature,
      selectedSessionId: leadSessionId,
      now: Date.now(),
    });
    lastStateRef.current = state;
    const app = appRef.current;
    if (app === null || app === undefined) return;
    app.update(state);
  }, [team, roster, officeView, runningSignature, leadSessionId]);

  return React.createElement('div', {
    ref: containerRef,
    className: 'dsh-office-mount',
    'data-agent-office': 'root',
    style: { height: '100%', minHeight: 0, display: 'flex' },
  });
}

/** Sidebar glyph: a tiny desk under a lamp. Receives `{ size, active }`. */
function OfficeIcon(props) {
  const React = Office.react;
  const size = typeof props.size === 'number' ? props.size : 16;
  const stroke = props.active === true ? 'currentColor' : 'currentColor';
  return React.createElement('svg', {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': 'true',
    focusable: 'false',
  }, React.createElement('path', {
    d: 'M4 20h16M6 20v-5m12 5v-5M4 15h16M7 15V8l5-3 5 3v7',
    stroke,
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  }), React.createElement('path', {
    d: 'M10 11h4v4h-4z',
    stroke,
    strokeWidth: 1.5,
    strokeLinejoin: 'round',
  }));
}

/**
 * Register dictionaries, styles, the office panel, and its sidebar launcher.
 * @param ctx - client plugin context.
 */
function applyOfficeUi(ctx) {
  ctx.effect(() => ctx.locale.register(OFFICE_NS, {
    en: OFFICE_EN,
    ru: OFFICE_RU,
  }), 'agent-office: dictionaries');

  const t = ctx.locale.bind(OFFICE_NS);
  const workspace = ctx.uiWorkspace;
  const sessions = ctx.sessions;

  const openAgentSession = (agentId, leadSessionId) => {
    const parentSessionId = leadSessionId
      ?? resolveLeadSessionId(workspace.selection.getSnapshot())
      ?? sessions.subagentAddress?.(agentId)?.parentSessionId;
    if (typeof parentSessionId !== 'string' || parentSessionId === '') return;
    if (agentId === parentSessionId) {
      workspace.openSession(parentSessionId);
      return;
    }
    workspace.openSession({ parentSessionId, childSessionId: agentId, mode: 'continuable' });
  };

  const officeContext = {
    selectionStore: workspace.selection,
    sessionsList: sessions.list,
    openAgentSession,
    // The office is a root-scoped panel: switching to it must not depend on the
    // conversation having already warmed this Session's projection stores.
    refreshProjections: (sessionId) => sessions.refreshProjections(sessionId),
  };

  ctx.effect(() => {
    const style = document.createElement('style');
    style.dataset.plugin = 'dsh-agent-office';
    style.dataset.pluginCss = 'dsh-agent-office/office.css';
    style.textContent = Office.officeCss;
    document.head.appendChild(style);
    return () => {
      style.remove();
    };
  }, 'agent-office: styles');

  ctx.slots.inject('main', function* registerOfficePanel() {
    yield ctx.slots.register({
      name: 'main',
      key: OFFICE_PANEL_ID,
      locale: OFFICE_NS,
      inject: () => ({ officeContext }),
    }, OfficePage);
  });

  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: OFFICE_PANEL_ID,
    order: 25,
    label: () => t('panel'),
    locale: OFFICE_NS,
  }, OfficeIcon));
}

exports.inject = OFFICE_INJECT;
exports.apply = applyOfficeUi;
