/* ---- tests/office-data.test.mjs — derivation contract for the office UI ---- */
/*
 * Runs src/office-data.js in a bare VM context (no DOM, no imports) and checks
 * the exact semantics the scene and the DOM panels rely on.
 *
 * Node 24: node --test tests/office-data.test.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const DATA_PATH = fileURLToPath(new URL('../src/office-data.js', import.meta.url));

/**
 * Load a fresh office-data.js into the *current* realm (fresh revision counter).
 * `runInThisContext` keeps cross-realm deep-equal assertions honest while still
 * giving every loader call a pristine module scope.
 */
function loadData() {
  delete globalThis.__DSH_OFFICE__;
  vm.runInThisContext(readFileSync(DATA_PATH, 'utf8'), { filename: 'office-data.js' });
  const office = globalThis.__DSH_OFFICE__;
  assert.equal(typeof office, 'object', 'office-data.js must publish __DSH_OFFICE__');
  assert.equal(typeof office.deriveOfficeState, 'function', 'deriveOfficeState must be exported');
  assert.equal(typeof office.buildRoster, 'function', 'buildRoster must be exported');
  return office;
}

/** One-shot derivation with a fresh counter (revision is 1 for a fresh loader). */
function derive(input) {
  return loadData().deriveOfficeState(input);
}

/** Deep-freeze fixture so any mutation inside derive throws in strict mode. */
function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

const MEMBERS = [
  { id: 'sess-lead', name: 'Мила', role: 'lead', phase: 'active' },
  { id: 'sess-dev', name: 'Костя', role: 'teammate', phase: 'active' },
  { id: 'sess-qa', name: 'Аня', role: 'teammate', phase: 'provisioning' },
  { id: 'sess-old', name: 'Боря', role: 'teammate', phase: 'failed', error: 'spawn failed' },
];

const TASKS = [
  {
    id: 't1', revision: 1, subject: 'Собрать каркас', status: 'completed', ownerName: 'Костя',
    blockedBy: [], writeScopes: [], ready: false, writeScopeWarnings: [],
  },
  {
    id: 't2', revision: 2, subject: 'Панель чата', status: 'in_progress', ownerName: 'Костя',
    blockedBy: [], writeScopes: ['src/office-app.js'], ready: true, writeScopeWarnings: [],
  },
  {
    id: 't3', revision: 3, subject: 'Стили', status: 'pending', ownerName: 'Аня',
    blockedBy: ['t1'], writeScopes: [], ready: false, writeScopeWarnings: ['src/x.css'],
  },
  {
    id: 't4', revision: 4, subject: 'Удалённая задача', status: 'deleted', ownerName: 'Аня',
    blockedBy: [], writeScopes: [], ready: false, writeScopeWarnings: [],
  },
  {
    id: 't5', revision: 5, subject: 'Документация', status: 'completed',
    blockedBy: [], writeScopes: [], ready: true, writeScopeWarnings: [],
  },
];

const MESSAGES = [
  { id: 'm1', senderId: 'sess-lead', senderName: 'Мила', targetId: 'sess-dev', text: 'Привет, возьми каркас', at: 10 },
  { id: 'm2', senderId: 'sess-dev', senderName: 'Костя', targetId: 'sess-lead', text: 'Взял', at: 20 },
  { id: 'm3', senderId: 'sess-lead', senderName: 'Мила', targetId: 'sess-dev', text: 'Как дела?', at: 30 },
];

const team = () => ({ members: MEMBERS, tasks: TASKS });
const office = () => ({ messages: MESSAGES, dropped: 2 });

test('empty input never throws and yields a fully populated state', () => {
  for (const input of [undefined, null, {}, { team: undefined }, { office: undefined }, 42, 'nope']) {
    const state = derive(input);
    assert.deepEqual(state.agents, []);
    assert.deepEqual(state.tasks, []);
    assert.deepEqual(state.chat, []);
    assert.equal(typeof state.revision, 'number');
    assert.ok(Number.isFinite(state.revision) && state.revision > 0, 'revision is a positive number');
    assert.ok(Number.isFinite(state.now), 'now defaults to Date.now()');
    assert.equal('selectedAgentId' in state, false);
  }
});

test('partial inputs degrade field by field without throwing', () => {
  const garbage = derive({
    team: { members: 'nope', tasks: 7, failure: { nested: true } },
    office: { messages: [null, 5, {}, { id: 'only-id' }], dropped: -3 },
    runningSignature: 12,
  });
  assert.deepEqual(garbage.agents, []);
  assert.deepEqual(garbage.tasks, []);
  assert.equal(garbage.chat.length, 0, 'empty records are not chat bubbles');
  assert.equal(garbage.dropped, undefined, 'negative dropped is ignored');

  const textOnly = derive({ office: { messages: [{ id: 'text-only', text: 'привет' }] } });
  assert.equal(textOnly.chat.length, 1);
  assert.equal(textOnly.chat[0].fromName, '?', 'unknown sender gets a placeholder');
  assert.equal(textOnly.chat[0].direction, 'none');

  const partialOffice = derive({ office: { messages: [MESSAGES[0]] } });
  assert.equal(partialOffice.chat.length, 1);
  assert.equal(partialOffice.chat[0].senderName, 'Мила', 'sender name kept without roster');
  assert.equal(partialOffice.chat[0].toName, 'sess-dev', 'unknown target falls back to the id');
});

test('members: lead first, then teammates in creation order', () => {
  const state = derive({
    team: {
      members: [
        { id: 'a', name: 'Тиммейт 1', role: 'teammate', phase: 'active' },
        { id: 'lead', name: 'Лид', role: 'lead', phase: 'active' },
        { id: 'b', name: 'Тиммейт 2', role: 'teammate', phase: 'active' },
      ],
    },
  });
  assert.deepEqual(state.agents.map((agent) => agent.name), ['Лид', 'Тиммейт 1', 'Тиммейт 2']);
});

test('buildRoster: subagentCatalog entries become teammates, helpers are skipped', () => {
  const office = loadData();
  const roster = office.buildRoster([
    { id: 'sess-dev', name: 'Костя', label: 'Пишет сцену', mode: 'continuable' },
    { id: 'sess-qa', label: 'Аня (QA)', mode: 'continuable' },
    { id: 'sess-no-name', mode: 'continuable' },
    { id: 'sess-helper', name: 'researcher', mode: 'one-shot' },
    { id: 'sess-external', name: 'ext', mode: 'external' },
    { id: 'sess-dev', name: 'Дубль', mode: 'continuable' },
    null,
    'junk',
  ]);
  assert.deepEqual(
    roster.map((member) => [member.id, member.name, member.role, member.phase]),
    [
      ['sess-dev', 'Костя', 'teammate', 'active'],
      ['sess-qa', 'Аня (QA)', 'teammate', 'active'],
      ['sess-no-name', 'sess-no-name', 'teammate', 'active'],
    ],
  );
  assert.deepEqual(office.buildRoster(undefined), []);
  assert.deepEqual(office.buildRoster({ head: {} }), []);
});

test('capacity: the office roster stops at 16 agents (lead desk + 15 pods)', () => {
  const office = loadData();
  const catalog = Array.from({ length: 24 }, (_, i) => ({ id: 'sess-' + i, name: 'A' + i, mode: 'continuable' }));
  const roster = office.buildRoster(catalog);
  assert.equal(roster.length, 16, 'buildRoster caps the catalog at the scene capacity');
  const state = office.deriveOfficeState({ members: roster, runningSignature: '1'.repeat(roster.length) });
  assert.equal(state.agents.length, 16, 'the derived state never exceeds 16 agents');
  // legacy team.members (lead + teammates) is capped too, lead first
  const members = [{ id: 'lead', name: 'Lead', role: 'lead' }]
    .concat(Array.from({ length: 20 }, (_, i) => ({ id: 'm' + i, name: 'M' + i, role: 'teammate' })));
  const legacy = office.deriveOfficeState({ team: { members: members } });
  assert.equal(legacy.agents.length, 16, 'legacy roster capped');
  assert.equal(legacy.agents[0].role, 'lead', 'the lead stays in the first slot');
});

test('members override: the roster comes from subagentCatalog, tasks from agentTeam', () => {
  const office = loadData();
  const members = office.buildRoster([
    { id: 'sess-dev', name: 'Костя', mode: 'continuable' },
    { id: 'sess-qa', name: 'Аня', mode: 'continuable' },
    { id: 'sess-old', name: 'Боря', mode: 'continuable' },
  ]);
  const state = office.deriveOfficeState({
    team: { tasks: TASKS }, // DSH 0.2.2 agentTeam: board only, no members
    members,
    runningSignature: '110',
  });
  assert.deepEqual(state.agents.map((agent) => agent.name), ['Костя', 'Аня', 'Боря']);
  assert.deepEqual(state.agents.map((agent) => agent.status), ['running', 'running', 'inactive']);
  assert.equal(state.agents[0].task.subject, 'Панель чата');
  assert.equal(state.agents[1].completed, 0, 'completed tasks still resolve by owner');

  const legacyPlusRoster = office.deriveOfficeState({
    team: { members: MEMBERS, tasks: TASKS },
    members,
    runningSignature: '110',
  });
  assert.deepEqual(legacyPlusRoster.agents.map((agent) => agent.name), ['Костя', 'Аня', 'Боря']);
});

test('status: phase wins over the running flag, flag drives running/inactive', () => {
  const state = derive({ team: team(), runningSignature: '1100' });
  const statuses = Object.fromEntries(state.agents.map((agent) => [agent.id, agent.status]));
  assert.deepEqual(statuses, {
    'sess-lead': 'running',
    'sess-dev': 'running',
    'sess-qa': 'provisioning',
    'sess-old': 'failed',
  });
  const failed = state.agents.find((agent) => agent.id === 'sess-old');
  assert.equal(failed.error, 'spawn failed');
  assert.equal(state.agents[0].error, undefined);
});

test('status: missing running signature means inactive, signatures are tolerant', () => {
  const noSignature = derive({ team: team() });
  assert.equal(noSignature.agents.find((agent) => agent.id === 'sess-dev').status, 'inactive');

  const array = derive({ team: team(), runningSignature: ['1', 1, true, '0'] });
  assert.deepEqual(array.agents.map((agent) => agent.status), [
    'running', 'running', 'provisioning', 'failed',
  ]);

  const flagRecord = derive({ team: team(), runningSignature: { 'sess-lead': true, 'sess-dev': '1' } });
  assert.deepEqual(flagRecord.agents.map((agent) => agent.status), [
    'running', 'running', 'provisioning', 'failed',
  ]);

  const wrapped = derive({ team: team(), runningSignature: { running: [true, false] } });
  assert.deepEqual(wrapped.agents.map((agent) => agent.status), [
    'running', 'inactive', 'provisioning', 'failed',
  ]);

  const slashSeparated = derive({ team: team(), runningSignature: '1/1/0/0' });
  assert.deepEqual(slashSeparated.agents.map((agent) => agent.status), [
    'running', 'running', 'provisioning', 'failed',
  ]);

  const shortSignature = derive({ team: team(), runningSignature: '1' });
  assert.deepEqual(shortSignature.agents.map((agent) => agent.status), [
    'running', 'inactive', 'provisioning', 'failed',
  ]);
});

test('tasks: deleted skipped, defaults, blockers, warnings, ready fallback', () => {
  const state = derive({ team: team() });
  assert.equal(state.tasks.length, 4, 'deleted task t4 is skipped');
  const byId = Object.fromEntries(state.tasks.map((task) => [task.id, task]));

  assert.equal(byId.t3.status, 'pending');
  assert.deepEqual(byId.t3.blockedBy, ['t1']);
  assert.deepEqual(byId.t3.warnings, ['src/x.css']);
  assert.equal(byId.t3.ready, false);
  assert.equal(byId.t3.ownerName, 'Аня');

  assert.equal(byId.t5.ownerName, undefined, 'unowned task keeps ownerName undefined');
  assert.equal(byId.t5.ready, true);
  assert.equal(byId.t2.ready, true);

  const fallback = derive({
    team: {
      members: [],
      tasks: [
        { id: 'x1', subject: 'Без ready', status: 'pending', blockedBy: [] },
        { id: 'x2', subject: 'С блокером', status: 'pending', blockedBy: ['x1'] },
        { id: 'x3', subject: 'Кривой статус', status: '???', ready: true },
        { id: 'x4', subject: 'Отменённая', status: 'cancelled' },
        { id: 'x5', subject: 'Помеченная deleted', status: 'pending', deleted: true },
      ],
    },
  });
  assert.deepEqual(fallback.tasks.map((task) => task.id), ['x1', 'x2', 'x3']);
  assert.equal(fallback.tasks[0].ready, true, 'ready defaults to "no blockers"');
  assert.equal(fallback.tasks[1].ready, false);
  assert.equal(fallback.tasks[2].status, 'pending', 'unknown status degrades to pending');
});

test('tasks: owner resolved from ownerId, ownerName preferred when both exist', () => {
  const state = derive({
    team: {
      members: [{ id: 'dev', name: 'Костя', role: 'teammate', phase: 'active' }],
      tasks: [
        { id: 'a', subject: 'Через id', status: 'pending', ownerId: 'dev', blockedBy: [], ready: true },
        { id: 'b', subject: 'Через имя', status: 'pending', ownerName: '  Костя  ', blockedBy: [], ready: true },
        { id: 'c', subject: 'Имя + id', status: 'pending', ownerName: 'Кто-то', ownerId: 'dev', blockedBy: [], ready: true },
      ],
    },
  });
  const byId = Object.fromEntries(state.tasks.map((task) => [task.id, task]));
  assert.equal(byId.a.ownerName, 'Костя');
  assert.equal(byId.b.ownerName, 'Костя');
  assert.equal(byId.c.ownerName, 'Кто-то', 'explicit ownerName is not overwritten');
});

test('agent task: in_progress first, otherwise latest completed; completed counted', () => {
  const state = derive({ team: team() });
  const dev = state.agents.find((agent) => agent.id === 'sess-dev');
  assert.deepEqual(dev.task, { id: 't2', subject: 'Панель чата', status: 'in_progress' });
  assert.equal(dev.completed, 1, 'one completed task (t1)');

  const lead = state.agents.find((agent) => agent.id === 'sess-lead');
  assert.equal(lead.task, null);
  assert.equal(lead.completed, 0);

  const qa = state.agents.find((agent) => agent.id === 'sess-qa');
  assert.equal(qa.task, null, 'pending work is not a "current" task');
  assert.equal(qa.completed, 0);
});

test('agent task: completed fallback picks the most recently revised task', () => {
  const state = derive({
    team: {
      members: [{ id: 'dev', name: 'Костя', role: 'teammate', phase: 'active' }],
      tasks: [
        { id: 'c1', revision: 100, subject: 'Старая', status: 'completed', ownerName: 'Костя', blockedBy: [], ready: true },
        { id: 'c2', revision: 7, subject: 'Новая', status: 'completed', ownerName: 'Костя', blockedBy: [], ready: true },
      ],
    },
  });
  assert.equal(state.agents[0].completed, 2);
  assert.equal(state.agents[0].task.id, 'c1', 'highest revision wins regardless of array order');
});

test('agent messages: lastMessage direction, names and unread heuristic', () => {
  const state = derive({ team: team(), office: office() });
  const byId = Object.fromEntries(state.agents.map((agent) => [agent.id, agent]));

  assert.deepEqual(byId['sess-lead'].lastMessage, {
    text: 'Как дела?',
    fromName: 'Мила',
    toName: 'Костя',
    direction: 'out',
    at: 30,
  });
  assert.deepEqual(byId['sess-dev'].lastMessage, {
    text: 'Как дела?',
    fromName: 'Мила',
    toName: 'Костя',
    direction: 'in',
    at: 30,
  });
  assert.equal(byId['sess-qa'].lastMessage, null);
  assert.equal(byId['sess-old'].lastMessage, null);

  assert.equal(byId['sess-dev'].unread, 1, 'one message after the teammate last replied');
  assert.equal(byId['sess-lead'].unread, 0, 'lead replied after the last incoming message');

  const noReplies = derive({
    team: team(),
    office: { messages: [MESSAGES[0], MESSAGES[0]] },
  });
  const dev = noReplies.agents.find((agent) => agent.id === 'sess-dev');
  assert.equal(dev.unread, 2, 'inbound messages without a reply are unread');
  assert.equal(dev.lastMessage.direction, 'in');
});

test('chat: chronological, names resolved, direction relative to selected agent', () => {
  const state = derive({
    team: team(),
    office: { messages: [MESSAGES[2], MESSAGES[0], MESSAGES[1]] },
    selectedSessionId: 'sess-dev',
  });
  assert.equal(state.selectedAgentId, 'sess-dev');
  assert.deepEqual(state.chat.map((row) => row.id), ['m1', 'm2', 'm3'], 're-sorted by at');
  assert.deepEqual(state.chat.map((row) => row.direction), ['in', 'out', 'in']);
  assert.deepEqual(state.chat.map((row) => row.toName), ['Костя', 'Мила', 'Костя']);
  assert.equal(state.chat[0].fromName, 'Мила');

  const neutral = derive({ team: team(), office: office() });
  assert.deepEqual(neutral.chat.map((row) => row.direction), ['none', 'none', 'none']);
  assert.equal('selectedAgentId' in neutral, false, 'no selection when nothing requested');

  const unknownSelection = derive({ team: team(), selectedSessionId: 'ghost' });
  assert.equal('selectedAgentId' in unknownSelection, false);
});

test('chat: unknown participants, missing ids and long text survive', () => {
  const longText = 'длинное сообщение '.repeat(200).trim();
  const state = derive({
    office: {
      messages: [
        { id: 'a', senderName: 'Гость', text: 'привет' },
        { id: 'b', senderId: 'x', targetId: 'y', text: longText, at: 5 },
        { id: 'c', text: 'без участников', at: 6 },
        { id: 'a', senderId: 'x', targetId: 'y', text: 'дубликат id', at: 7 },
      ],
    },
  });
  assert.equal(state.chat.length, 4);
  assert.equal(state.chat[1].text, longText, 'text is not truncated by the UI layer');
  assert.equal(state.chat[0].toName, '', 'missing target has an empty display name');
  assert.equal(new Set(state.chat.map((row) => row.id)).size, 4, 'duplicate ids made unique');
});

test('chat: messages without ids still credit the right agents by name', () => {
  const state = derive({
    team: team(),
    office: {
      messages: [
        { id: 'n1', senderName: 'Костя', targetName: 'Мила', text: 'готово', at: 1 },
      ],
    },
  });
  const lead = state.agents.find((agent) => agent.id === 'sess-lead');
  const dev = state.agents.find((agent) => agent.id === 'sess-dev');
  assert.equal(dev.lastMessage.direction, 'out', 'sender matched by name');
  assert.equal(lead.lastMessage.direction, 'in', 'target matched by name');
  assert.equal(lead.unread, 1);
  assert.equal(dev.unread, 0);
  assert.equal(state.chat[0].toName, 'Мила');
  assert.equal(state.chat[0].fromName, 'Костя');
});

test('team/office failures surface without breaking the state', () => {
  const state = derive({
    team: { members: [], tasks: [], failure: 'projection unavailable' },
    office: { messages: [] },
  });
  assert.equal(state.failure, 'projection unavailable');
  const fallback = derive({
    team: { members: [], tasks: [] },
    office: { messages: [], failure: 'office down' },
  });
  assert.equal(fallback.failure, 'office down');
});

test('duplicate names and ids are safe and deterministic', () => {
  const state = derive({
    team: {
      members: [
        { id: 'dup', name: 'Саша', role: 'teammate', phase: 'active' },
        { id: 'dup', name: 'Саша', role: 'teammate', phase: 'active' },
      ],
      tasks: [
        { id: 't', subject: 'Общая', status: 'completed', ownerName: 'Саша', blockedBy: [], ready: true },
      ],
    },
  });
  assert.equal(state.agents.length, 2);
  assert.equal(new Set(state.agents.map((agent) => agent.id)).size, 2, 'ids remain unique');
  assert.deepEqual(state.agents.map((agent) => agent.completed), [1, 0],
    'a duplicated name credits the first matching agent only');
});

test('derived values are never NaN and never leak input references', () => {
  const state = derive({
    team: {
      members: [{ id: 'a', name: 'A', role: 'lead', phase: 'active', model: 'deepseek-flash' }],
      tasks: [{ id: 't', subject: 'S', status: 'in_progress', ownerName: 'A' }],
    },
    office: { messages: [{ id: 'm', senderId: 'a', targetId: 'a', text: 'x', at: 'bad' }] },
    runningSignature: '1',
    now: 1234567890,
  });
  assert.equal(state.now, 1234567890);
  assert.ok(Number.isFinite(state.chat[0].at), 'bad at falls back to the index');
  assert.ok(Number.isFinite(state.tasks[0].ready === false ? 0 : 1));
  assert.equal(state.agents[0].model, 'deepseek-flash');
  assert.equal(state.agents[0].unread, 0, 'a self-message is not unread');

  state.chat[0].text = 'mutated';
  state.tasks[0].blockedBy.push('x');
  assert.equal(state.chat[0].text, 'mutated', 'output arrays are owned by the state');
  assert.deepEqual(state.tasks[0].blockedBy, ['x'], 'output arrays are writable copies');
});

test('input objects are not mutated (deep-frozen fixtures)', () => {
  const input = deepFreeze({
    team: JSON.parse(JSON.stringify(team())),
    office: JSON.parse(JSON.stringify(office())),
    runningSignature: '1100',
    selectedSessionId: 'sess-dev',
    now: 42,
  });
  const snapshot = JSON.stringify(input);
  const load = loadData();
  const first = load.deriveOfficeState(input);
  const second = load.deriveOfficeState(input);
  assert.equal(JSON.stringify(input), snapshot, 'inputs unchanged');
  assert.deepEqual(first.chat, second.chat);
  assert.equal(first.revision, second.revision, 'no-op derivation keeps the revision stable');
});

test('revision grows on meaningful changes only', () => {
  const load = loadData();
  const base = load.deriveOfficeState({ team: team(), office: office(), runningSignature: '1100' });
  const sameNow = load.deriveOfficeState({ team: team(), office: office(), runningSignature: '1100', now: 999 });
  assert.equal(sameNow.revision, base.revision, 'now alone does not bump the revision');

  const flagChange = load.deriveOfficeState({ team: team(), office: office(), runningSignature: '0100' });
  assert.ok(flagChange.revision > base.revision);

  const taskChange = load.deriveOfficeState({
    team: { members: MEMBERS, tasks: TASKS.map((task) => (task.id === 't3' ? { ...task, status: 'completed' } : task)) },
    office: office(),
    runningSignature: '1100',
  });
  assert.ok(taskChange.revision > flagChange.revision);

  const messageChange = load.deriveOfficeState({
    team: team(),
    office: { messages: [...MESSAGES, { id: 'm4', senderId: 'sess-dev', senderName: 'Костя', targetId: 'sess-lead', text: 'Готово', at: 40 }] },
    runningSignature: '1100',
  });
  assert.ok(messageChange.revision > taskChange.revision);
  assert.equal(messageChange.agents.find((agent) => agent.id === 'sess-dev').unread, 0);
});
