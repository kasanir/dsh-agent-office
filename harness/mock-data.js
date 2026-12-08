/* dsh-agent-office — mock data for the standalone previews (no React, no build).
 * Loaded as a plain <script> by harness/preview.html and harness/scene-preview.html.
 * Exposes globalThis.DSH_OFFICE_MOCK (alias: OFFICE_MOCK).
 *
 * API:
 *   MOCK.themes.dark / MOCK.themes.light   -> concrete scene theme objects
 *   MOCK.agents, MOCK.tasks, MOCK.messages -> base arrays
 *   MOCK.state()                           -> a nice static OfficeState
 *   MOCK.scenarioState(tick)               -> deterministic OfficeState for a scripted
 *                                             100-tick loop (empty office -> 1 -> 3 -> 8 ->
 *                                             16 -> 4 agents, messages, task completions,
 *                                             a provisioning newcomer and a failure)
 *   MOCK.cycle                             -> ticks in one scenario loop
 * Wire-view mocks for office-data.js are exposed too:
 *   MOCK.team = { members, tasks }, MOCK.office = { messages, dropped },
 *   MOCK.runningSignature
 */
(function () {
  'use strict';

  const NAMES = [
    'Алиса', 'Борис', 'Вера', 'Глеб', 'Дарья', 'Егор', 'Жанна', 'Захар',
    'Ирина', 'Кирилл', 'Лена', 'Мирон', 'Нина', 'Олег', 'Полина', 'Рустам',
  ];
  const SUBJECTS = [
    'Собрать макет офиса и палитру',
    'Починить анимацию ходьбы агентов',
    'Разметить доску задач на стене',
    'Проверить интеграцию проекций',
    'Написать тесты модели сцены',
    'Отполировать пузыри сообщений',
    'Подключить кулер и кофемашину',
    'Настроить комнату провижининга',
  ];
  const MESSAGES = [
    'Макет готов, забирай ветку.',
    'Проверил проекции — чат приходит целиком.',
    'Кто возьмёт тесты ходьбы?',
    'Палитру поправил под тёмную тему.',
    'Доску видно, кнопки работают.',
    'Закрываю задачу, проверь конфетти.',
    'Можно я сяду у окна?',
    'Кулер починили, вода холодная.',
    'Новый тиммейт подключается к комнате.',
    'Осторожно, у меня упал прогон.',
  ];

  const THEMES = {
    dark: {
      bg: '#0e1219', floor: '#2b3140', floorAlt: '#262c39', wall: '#1a1f2a', wallTrim: '#3a4252',
      desk: '#5a4632', deskEdge: '#392c1f', chair: '#364052', skin: '#e8b48a', hair: '#2a2320',
      shirt: '#5a7fc4', shirtAlt: '#5fae94', pants: '#2c3340', screen: '#0b1622', screenGlow: '#63d8ff',
      text: '#e9eef7', textDim: '#94a1b8', accent: '#5ec7ff', ok: '#5bd08a', warn: '#ffc857',
      err: '#ff5f6d', bubbleBg: '#f5f8fc', bubbleText: '#1a2230', bubbleBorder: '#c9d4e2',
      shadow: 'rgba(0,0,0,0.3)', plant: '#4fa86b', coffee: '#b07c44', board: '#eef3fa',
      boardCard: '#ffffff', selection: '#ffd166',
      confetti: ['#ffd166', '#5bd08a', '#59c2ff', '#ff5f6d', '#c084fc'],
    },
    light: {
      bg: '#f2f4f8', floor: '#dfe4ee', floorAlt: '#d6dce7', wall: '#e7ebf2', wallTrim: '#b9c3d3',
      desk: '#b78452', deskEdge: '#8a6238', chair: '#7b8aa3', skin: '#f0c19a', hair: '#3a2f28',
      shirt: '#4f74c8', shirtAlt: '#43a389', pants: '#54607a', screen: '#22303d', screenGlow: '#2c9dff',
      text: '#1e2734', textDim: '#5d6a80', accent: '#2f7fe0', ok: '#2f9e59', warn: '#c98a12',
      err: '#d0463b', bubbleBg: '#ffffff', bubbleText: '#1f2733', bubbleBorder: '#cfd8e5',
      shadow: 'rgba(30,40,60,0.22)', plant: '#3f9a5e', coffee: '#9a6c3a', board: '#ffffff',
      boardCard: '#fbfcfe', selection: '#e8a91b',
      confetti: ['#e8a91b', '#2f9e59', '#2f7fe0', '#d0463b', '#8f5bd8'],
    },
  };

  const CYCLE = 100;

  function hash(n) {
    let x = (n | 0) * 2654435761;
    x = (x ^ (x >>> 13)) >>> 0;
    x = Math.imul(x, 1274126177) >>> 0;
    return (x ^ (x >>> 16)) >>> 0;
  }

  function agentDef(index) {
    return {
      id: 'agent-' + index,
      name: NAMES[index % NAMES.length],
      role: index === 0 ? 'lead' : 'teammate',
    };
  }

  // roster phases of the 100-tick loop: [startTick, headcount]
  const PHASES = [
    { start: 0, count: 0 },
    { start: 3, count: 1 },
    { start: 8, count: 3 },
    { start: 32, count: 8 },
    { start: 58, count: 16 },
    { start: 82, count: 4 },
  ];

  function phaseAt(t) {
    let current = PHASES[0];
    for (let i = 0; i < PHASES.length; i++) if (t >= PHASES[i].start) current = PHASES[i];
    return current;
  }
  function previousPhaseCount(phase) {
    const index = PHASES.indexOf(phase);
    return index > 0 ? PHASES[index - 1].count : 0;
  }

  function tasksAt(t, roster) {
    const tasks = [];
    for (let i = 0; i < 6; i++) {
      const started = 6 + i * 9;
      const completed = 15 + i * 9;
      let status = 'pending';
      if (t >= completed) status = 'completed';
      else if (t >= started) status = 'in_progress';
      const ownerIndex = 1 + ((i * 3) % Math.max(1, roster.length - 1));
      const owner = roster.length > 1 ? roster[ownerIndex] : roster[0];
      tasks.push({
        id: 'task-' + (i + 1),
        subject: SUBJECTS[i % SUBJECTS.length],
        description: '',
        status: status,
        ownerName: status === 'pending' || !owner ? undefined : owner.name,
        ready: i !== 2 || t > 12,
        blockedBy: i === 2 && t <= 12 ? ['task-1'] : [],
        warnings: i === 4 && t % 7 === 0 ? ['write scopes overlap with task-5'] : [],
      });
    }
    return tasks;
  }

  function messagesAt(t) {
    const count = Math.min(70, Math.max(0, Math.floor((t - 4) / 2) + 1));
    const out = [];
    for (let i = 0; i < count; i++) {
      const from = i % 16;
      const to = (i * 5 + 3) % 16;
      out.push({
        id: 'msg-' + i,
        senderId: 'agent-' + from,
        senderName: NAMES[from],
        targetId: 'agent-' + to,
        text: MESSAGES[i % MESSAGES.length],
        at: i + 1,
      });
    }
    return out;
  }

  function scenarioState(tick) {
    const absolute = Math.max(0, Math.floor(Number(tick) || 0));
    const t = absolute % CYCLE;
    const phase = phaseAt(t);
    const prev = previousPhaseCount(phase);
    const roster = [];
    for (let i = 0; i < phase.count; i++) roster.push(agentDef(i));
    const tasks = tasksAt(t, roster);
    const messages = messagesAt(t);
    const inProgressOwners = {};
    for (let i = 0; i < tasks.length; i++) {
      if (tasks[i].status === 'in_progress' && tasks[i].ownerName) inProgressOwners[tasks[i].ownerName] = tasks[i];
    }
    const agents = roster.map(function (def, index) {
      let status = 'inactive';
      const provisioning = t - phase.start < 2 && index >= prev;
      const failing = t >= 62 && t < 66 && index === (phase.count > 2 ? 2 : 0) && phase.count > 0;
      if (provisioning) status = 'provisioning';
      else if (failing) status = 'failed';
      else if (inProgressOwners[def.name]) status = 'running';
      else status = hash(t + index * 977) % 5 < 3 ? 'running' : 'inactive';
      const myTask = inProgressOwners[def.name] ? { id: inProgressOwners[def.name].id, subject: inProgressOwners[def.name].subject, status: 'in_progress' } : null;
      let lastMessage = null;
      for (let mi = messages.length - 1; mi >= 0; mi--) {
        const m = messages[mi];
        if (m.senderId === def.id) {
          lastMessage = { text: m.text, fromName: m.senderName, toName: NAMES[(mi * 5 + 3) % 16], direction: 'out', at: m.at };
          break;
        }
        if (m.targetId === def.id) {
          lastMessage = { text: m.text, fromName: m.senderName, toName: def.name, direction: 'in', at: m.at };
          break;
        }
      }
      return {
        id: def.id,
        name: def.name,
        role: def.role,
        status: status,
        error: status === 'failed' ? 'Не удалось выполнить прогон модели' : undefined,
        task: myTask,
        completed: Math.max(0, Math.min(6, Math.floor((t - 10) / 9) - index % 3)),
        lastMessage: lastMessage,
        unread: hash(t + index * 31) % 4,
        model: 'deepseek-flash',
      };
    });
    return {
      agents: agents,
      tasks: tasks,
      chat: messages,
      revision: absolute + 1,
      now: Date.now(),
    };
  }

  function state() {
    return scenarioState(40);
  }

  // ---- wire-view mock (for harness/preview.html + office-data.js consumers)
  const members = [];
  for (let i = 0; i < 6; i++) {
    members.push({
      id: i === 0 ? 'lead-session' : 'member-' + i,
      name: NAMES[i],
      role: i === 0 ? 'lead' : 'teammate',
      phase: 'active',
    });
  }
  const wireTasks = [];
  for (let i = 0; i < 6; i++) {
    wireTasks.push({
      id: 'task-' + (i + 1),
      revision: 1,
      subject: SUBJECTS[i % SUBJECTS.length],
      description: '',
      status: i < 2 ? 'completed' : i < 4 ? 'in_progress' : 'pending',
      blockedBy: i === 5 ? ['task-5'] : [],
      writeScopes: [],
      ownerName: i < 4 ? members[i % members.length].name : undefined,
      ready: i !== 5,
      writeScopeWarnings: [],
    });
  }
  const wireMessages = [];
  for (let i = 0; i < 8; i++) {
    const from = members[(i + 1) % members.length];
    const to = members[(i + 3) % members.length];
    wireMessages.push({
      id: 'msg-' + i,
      senderId: from.id,
      senderName: from.name,
      targetId: to.id,
      text: MESSAGES[i % MESSAGES.length],
      at: i,
    });
  }

  const MOCK = {
    cycle: CYCLE,
    themes: THEMES,
    agents: NAMES.map(function (name, index) { return agentDef(index); }),
    tasks: tasksAt(40, NAMES.map(function (_, i) { return agentDef(i); })),
    messages: messagesAt(40),
    state: state,
    scenarioState: scenarioState,
    team: { members: members, tasks: wireTasks },
    office: { messages: wireMessages, dropped: 2 },
    runningSignature: members.map(function (_, i) { return i % 3 === 0 ? '0' : '1'; }).join(''),
  };

  globalThis.DSH_OFFICE_MOCK = MOCK;
  globalThis.OFFICE_MOCK = MOCK;
})();
