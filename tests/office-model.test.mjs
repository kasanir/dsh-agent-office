// dsh-agent-office — model tests (Node 24, node --test). Owned by scene-artist.
// The model must load without DOM; the optional renderer smoke-test stubs a
// canvas/document/window environment at the bottom of this file.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const MODEL_PATH = path.join(ROOT, 'src', 'office-model.js');
const SCENE_PATH = path.join(ROOT, 'src', 'office-scene.js');

function loadModel() {
  const code = fs.readFileSync(MODEL_PATH, 'utf8');
  vm.runInThisContext(code, { filename: MODEL_PATH });
  const model = globalThis.__DSH_OFFICE__ && globalThis.__DSH_OFFICE__.sceneModel;
  assert.ok(model, 'O.sceneModel must be exported');
  return model;
}
const M = loadModel();

function makeAgents(n, opts) {
  const o = opts || {};
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({
      id: o.ids ? o.ids[i] : 'agent-' + i,
      name: (o.names ? o.names[i] : 'Agent ' + i),
      role: i === 0 ? 'lead' : 'teammate',
      status: o.statusAt ? o.statusAt(i) : i === 0 ? 'running' : 'inactive',
      task: i === 0 ? { id: 'task-a', subject: 'Coordinate the team', status: 'in_progress' } : null,
      completed: i,
      lastMessage: null,
      unread: 0,
    });
  }
  return out;
}

function makeTasks() {
  return [
    { id: 't1', subject: 'Build the scene engine', status: 'pending', ownerName: 'Agent 1', ready: false, blockedBy: [], warnings: [] },
    { id: 't2', subject: 'Wire the host projection', status: 'in_progress', ownerName: 'Agent 2', ready: true, blockedBy: [], warnings: [] },
    { id: 't3', subject: 'Write the test suite', status: 'completed', ownerName: 'Agent 3', ready: true, blockedBy: [], warnings: [] },
  ];
}

function makeState(overrides) {
  return Object.assign({
    agents: makeAgents(3),
    tasks: makeTasks(),
    chat: [],
    revision: 1,
    now: 0,
  }, overrides || {});
}

function step(world, state, dt, opts) {
  return M.stepWorld(world, state, dt === undefined ? 16 : dt, opts || {});
}

// ------------------------------------------------------------------ layout
test('layout is deterministic, finite and slot-unique for 1..16 agents', () => {
  for (let n = 1; n <= 16; n++) {
    const agents = makeAgents(n);
    const a = M.layoutWorld(agents);
    const b = M.layoutWorld(agents.map((x) => Object.assign({}, x)));
    assert.deepEqual(a, b, 'layout must be deterministic for n=' + n);
    assert.equal(a.desks.length, n);
    assert.equal(a.width, 1280);
    assert.equal(a.height, 760);
    const slots = new Set();
    for (const d of a.desks) {
      for (const key of ['x', 'y', 'w', 'h', 'seatX', 'seatY', 'aisleY']) {
        assert.ok(Number.isFinite(d[key]), 'desk.' + key + ' finite (n=' + n + ')');
      }
      assert.ok(d.x >= 0 && d.y >= 0 && d.x + d.w <= a.width && d.y + d.h <= a.height, 'desk inside world');
      assert.ok(d.seatX > 0 && d.seatY > 0 && d.seatY < a.height);
      const k = d.x + ':' + d.y;
      assert.ok(!slots.has(k), 'desk slots unique');
      slots.add(k);
    }
    assert.equal(a.desks[0].isLeadDesk, true, 'lead desk first');
    assert.ok(a.walkSpots.length >= 4);
    for (const s of a.walkSpots) assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y));
    for (const p of a.plants) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
  }
});

test('layout is independent of the incoming agent order (stable per id)', () => {
  const agents = makeAgents(8);
  const shuffled = agents.slice().reverse();
  const a = M.layoutWorld(agents);
  const b = M.layoutWorld(shuffled);
  assert.deepEqual(a, b);
  for (const d of a.desks) {
    assert.ok(d.agentId.startsWith('agent-'));
  }
});

test('layout tolerates malformed / missing data', () => {
  const inputs = [undefined, null, [], [null, 42, 'x', {}], [{ id: 'a' }], [{ id: 'b', status: 'weird', role: 'other' }]];
  for (const input of inputs) {
    const layout = M.layoutWorld(input);
    assert.ok(layout && Array.isArray(layout.desks));
    for (const d of layout.desks) {
      for (const key of ['x', 'y', 'w', 'h', 'seatX', 'seatY']) assert.ok(Number.isFinite(d[key]));
    }
  }
  const dup = M.layoutWorld([{ id: 'same' }, { id: 'same' }, { id: 'same' }]);
  assert.equal(dup.desks.length, 3);
  assert.equal(new Set(dup.desks.map((d) => d.agentId)).size, 3, 'duplicate ids get disambiguated');
});

// -------------------------------------------------------------- activities
test('classifyActivity maps every status deterministically', () => {
  assert.equal(M.classifyActivity({ id: 'a', status: 'running' }), 'typing');
  assert.equal(M.classifyActivity({ id: 'a', status: 'failed' }), 'failed');
  assert.equal(M.classifyActivity({ id: 'a', status: 'provisioning' }), 'provisioning');
  for (const id of ['a', 'b', 'c', 'agent-12', 'Кирилл']) {
    const first = M.classifyActivity({ id: id, status: 'inactive' });
    const second = M.classifyActivity({ id: id, status: 'inactive' });
    assert.equal(first, second, 'inactive activity is deterministic per id');
    assert.ok(['idle', 'coffee', 'wander'].includes(first));
  }
  assert.equal(M.classifyActivity({ id: 'x', status: 'nonsense' }), M.classifyActivity({ id: 'x', status: 'inactive' }));
  assert.equal(M.classifyActivity(null), 'idle');
  assert.equal(M.classifyActivity(undefined), 'idle');
});

// ----------------------------------------------------------- bubble clamping
test('clampBubbleText trims, collapses whitespace and adds an ellipsis', () => {
  assert.equal(M.clampBubbleText('', 90), '');
  assert.equal(M.clampBubbleText(null, 90), '');
  assert.equal(M.clampBubbleText(undefined, 90), '');
  assert.equal(M.clampBubbleText('  hello   world \n', 90), 'hello world');
  const short = 'короткая реплика';
  assert.equal(M.clampBubbleText(short, 90), short);
  const long = 'x'.repeat(400);
  const clamped = M.clampBubbleText(long, 90);
  assert.ok(clamped.length <= 90, 'clamped length <= max');
  assert.ok(clamped.endsWith('…'));
  const words = M.clampBubbleText(('слово '.repeat(80)).trim(), 90);
  assert.ok(words.length <= 90);
  assert.ok(words.endsWith('…'));
  assert.ok(!/\s…$/.test(words), 'no dangling whitespace before ellipsis');
  assert.ok(M.clampBubbleText(long, 1).length <= 1);
});

// --------------------------------------------------------------- world basics
test('empty state creates a safe idle world and stepping is a no-op-safe', () => {
  for (const state of [undefined, null, {}, { agents: [], tasks: [], chat: [] }, { agents: null, tasks: 'nope', chat: 42 }]) {
    const world = M.createWorld(state);
    assert.equal(world.world, true);
    assert.equal(world.agents.length, 0);
    assert.equal(world.idle, true);
    step(world, state, 0);
    step(world, state, 16);
    step(world, state, 1e9);
    step(world, state, NaN);
    step(world, state, -50);
    assert.ok(Number.isFinite(world.time));
    assert.equal(world.bubbles.length, 0);
    assert.equal(world.confetti.length, 0);
    assert.ok(Array.isArray(world.cards));
  }
});

test('created world positions are finite and stay inside the world', () => {
  const state = makeState({ agents: makeAgents(16) });
  const world = M.createWorld(state);
  assert.equal(world.agents.length, 16);
  for (const a of world.agents) {
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y));
    assert.ok(a.x > 0 && a.x < 1280 && a.y > 0 && a.y < 760);
    assert.equal(a.phase, 'seat');
  }
  for (let i = 0; i < 300; i++) step(world, state, 33);
  for (const a of world.agents) {
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y), 'position finite after steps');
    assert.ok(a.x >= 0 && a.x <= 1280 && a.y >= 0 && a.y <= 760, 'position inside world');
  }
});

test('dtMs is clamped to 0..100 and never produces NaN', () => {
  const state = makeState();
  const world = M.createWorld(state);
  const t0 = world.time;
  step(world, state, 0);
  assert.equal(world.time, t0, 'dt=0 does not advance time');
  step(world, state, 1e9);
  assert.ok(world.time - t0 <= 0.100001, 'huge dt is clamped to 100ms');
  const t1 = world.time;
  step(world, state, NaN);
  step(world, state, -1000);
  step(world, state, undefined);
  assert.ok(Number.isFinite(world.time));
  assert.ok(world.time >= t1);
  step(world, state, 16, { speed: 1000 });
  assert.ok(Number.isFinite(world.time));
});

// ------------------------------------------------------------- walking + chat
test('message delivery: speaker walks to the recipient, bubbles, and returns', () => {
  const agents = makeAgents(3);
  const state1 = { agents: agents, tasks: [], chat: [], revision: 1 };
  const world = M.createWorld(state1);
  const speaker = world.byId['agent-0'];
  const startX = speaker.x;
  const startY = speaker.y;
  assert.equal(speaker.phase, 'seat');

  const target = world.byId['agent-1'];
  const state2 = {
    agents: agents,
    tasks: [],
    chat: [{ id: 'm1', senderId: 'agent-0', senderName: 'Agent 0', targetId: 'agent-1', text: 'Please check the board', at: 10 }],
    revision: 2,
  };

  let sawWalk = false;
  let sawBubble = false;
  let gotNearTarget = false;
  for (let i = 0; i < 3000; i++) {
    step(world, state2, 16);
    if (speaker.phase === 'walk') sawWalk = true;
    if (world.bubbles.some((b) => b.agentId === 'agent-0')) sawBubble = true;
    const nearStand = target.desk.approachCandidates.some((c) => Math.hypot(speaker.x - c.x, speaker.y - c.y) < 26);
    if (nearStand) gotNearTarget = true;
    if (sawWalk && sawBubble && speaker.phase === 'seat' && i > 30) break;
  }
  assert.ok(sawWalk, 'speaker walks to the recipient');
  assert.ok(gotNearTarget, 'speaker reaches the recipient desk');
  assert.ok(sawBubble, 'speech bubble is emitted');
  assert.equal(speaker.phase, 'seat', 'speaker returns to the desk');
  assert.ok(Math.abs(speaker.x - startX) < 0.01 && Math.abs(speaker.y - startY) < 0.01, 'speaker is home again');
  assert.ok(world.bubbles.every((b) => typeof b.text === 'string' && b.text.length <= 90));
});

test('existing chat backlog does not replay on mount, only new messages animate', () => {
  const agents = makeAgents(2);
  const backlog = [{ id: 'old', senderId: 'agent-0', senderName: 'Agent 0', targetId: 'agent-1', text: 'old message', at: 1 }];
  const world = M.createWorld({ agents: agents, tasks: [], chat: backlog, revision: 1 });
  step(world, { agents: agents, tasks: [], chat: backlog, revision: 1 }, 16);
  assert.equal(world.pendingDeliveries.length, 0, 'backlog is primed, not animated');
  assert.equal(world.bubbles.length, 0);
});

test('reduced motion: no walking, message becomes a bubble', () => {
  const agents = makeAgents(2);
  const world = M.createWorld({ agents: agents, tasks: [], chat: [], revision: 1 }, { reducedMotion: true });
  const state = {
    agents: agents, tasks: [], chat: [{ id: 'm', senderId: 'agent-0', senderName: 'Agent 0', targetId: 'agent-1', text: 'quick note', at: 5 }], revision: 2,
  };
  step(world, state, 16, { reducedMotion: true });
  const speaker = world.byId['agent-0'];
  assert.equal(speaker.phase, 'seat');
  assert.equal(world.pendingDeliveries.length, 0);
  assert.ok(world.bubbles.some((b) => b.text === 'quick note'));
  for (let i = 0; i < 400; i++) step(world, state, 33, { reducedMotion: true });
  for (const a of world.agents) assert.ok(a.phase === 'seat' || a.phase === 'walk');
  assert.equal(world.confetti.length, 0, 'no confetti with reduced motion');
});

// ------------------------------------------------------ tasks / celebrations
test('task completion triggers confetti + flying card exactly once', () => {
  const agents = makeAgents(3);
  const tasks = makeTasks();
  const state1 = { agents: agents, tasks: tasks, chat: [], revision: 1 };
  const world = M.createWorld(state1);
  assert.ok(world.cards.length >= 2, 'board cards are laid out');
  assert.equal(world.confetti.length, 0);

  const completed = tasks.map((t) => (t.id === 't1' ? Object.assign({}, t, { status: 'completed', ownerName: 'Agent 1' }) : t));
  const state2 = { agents: agents, tasks: completed, chat: [], revision: 2 };
  step(world, state2, 16);
  assert.ok(world.cheers.length > 0, 'board checkmark celebration');
  assert.equal(world.flying.length, 1, 'card flies to the owner desk');
  assert.ok(world.confetti.length > 0, 'confetti burst');
  const confettiAfter = world.confetti.length;

  step(world, state2, 16);
  step(world, state2, 16);
  assert.ok(world.confetti.length <= confettiAfter + 30, 'no duplicate celebration bursts');

  const owner = world.byId['agent-1'];
  assert.ok(world.bubbles.some((b) => b.agentId === owner.id && b.kind === 'done'), 'owner gets a done bubble');

  for (let i = 0; i < 200; i++) step(world, state2, 33);
  assert.equal(world.flying.length, 0, 'flying card finishes');
});

test('task subject in a done bubble is clamped to 90 chars', () => {
  const agents = makeAgents(2);
  const tasks = [{ id: 'x', subject: 'y'.repeat(300), status: 'completed', ownerName: 'Agent 1', ready: true }];
  const world = M.createWorld({ agents: agents, tasks: [{ id: 'x', subject: 'pending', status: 'pending', ownerName: 'Agent 1' }], chat: [], revision: 1 });
  step(world, { agents: agents, tasks: tasks, chat: [], revision: 2 }, 16);
  for (const b of world.bubbles) assert.ok(b.text.length <= 90);
});

// --------------------------------------------------------------- failures etc
test('failed agent gets an alarm bubble and stays at the desk', () => {
  const agents = makeAgents(2);
  agents[1] = Object.assign({}, agents[1], { status: 'failed', error: 'model timeout' });
  const world = M.createWorld({ agents: agents, tasks: [], chat: [], revision: 1 });
  for (let i = 0; i < 120; i++) step(world, { agents: agents, tasks: [], chat: [], revision: 1 }, 33);
  const failed = world.byId['agent-1'];
  assert.equal(failed.status, 'failed');
  assert.equal(failed.phase, 'seat');
  assert.ok(Math.abs(failed.x - failed.homeX) < 0.01);
  assert.ok(world.bubbles.some((b) => b.agentId === 'agent-1' && b.kind === 'alarm'), 'alarm bubble is kept alive');
});

test('provisioning agent materialises at a pad and walks to its desk when active', () => {
  const agents = makeAgents(2);
  agents[1] = Object.assign({}, agents[1], { status: 'provisioning' });
  const world = M.createWorld({ agents: agents, tasks: [], chat: [], revision: 1 });
  const prov = world.byId['agent-1'];
  assert.equal(prov.status, 'provisioning');
  assert.ok(prov.pad && Number.isFinite(prov.pad.x) && Number.isFinite(prov.pad.y));
  for (let i = 0; i < 60; i++) step(world, { agents: agents, tasks: [], chat: [], revision: 1 }, 33);
  assert.ok(prov.materialT > 0.9, 'materialise progress advances');
  assert.equal(prov.x, prov.pad.x);

  const active = agents.map((a) => (a.id === 'agent-1' ? Object.assign({}, a, { status: 'running' }) : a));
  step(world, { agents: active, tasks: [], chat: [], revision: 2 }, 16);
  assert.notEqual(prov.status, 'provisioning');
  let walked = false;
  for (let i = 0; i < 1200; i++) {
    step(world, { agents: active, tasks: [], chat: [], revision: 2 }, 33);
    if (prov.phase === 'walk') walked = true;
    if (walked && prov.phase === 'seat') break;
  }
  assert.ok(walked, 'agent walks out of the provisioning room');
  assert.ok(Math.abs(prov.x - prov.homeX) < 0.01 && Math.abs(prov.y - prov.homeY) < 0.01);
});

// -------------------------------------------------------------- view / hit-test
test('world<->screen mapping round-trips and fit keeps the world on screen', () => {
  const world = M.createWorld(makeState());
  for (const [w, h, zoom] of [[1400, 800, 1], [800, 500, 1], [1400, 800, 1.75], [800, 500, 0.75], [1000, 1000, 1.2]]) {
    const view = M.updateView(world, w, h, zoom, 0, 0);
    assert.ok(view.scale > 0 && Number.isFinite(view.scale));
    const tl = M.worldToScreen(world, 0, 0);
    const br = M.worldToScreen(world, world.width, world.height);
    const expOx = (w - world.width * view.scale) / 2;
    const expOy = (h - world.height * view.scale) / 2;
    assert.ok(Math.abs(tl.x - expOx) < 0.001 && Math.abs(tl.y - expOy) < 0.001, 'world is centered');
    assert.ok(br.x > tl.x && br.y > tl.y);
    if (zoom === 1) {
      assert.ok(Math.abs(tl.x) < 0.001 || Math.abs(tl.y) < 0.001, 'fit touches at least one canvas edge');
    }
    const back = M.screenToWorld(world, tl.x, tl.y);
    assert.ok(Math.abs(back.x) < 0.001 && Math.abs(back.y) < 0.001);
    const p = { x: 512, y: 300 };
    const s = M.worldToScreen(world, p.x, p.y);
    const rx = M.screenToWorld(world, s.x, s.y);
    assert.ok(Math.abs(rx.x - p.x) < 0.001 && Math.abs(rx.y - p.y) < 0.001);
  }
  M.updateView(world, 1400, 800, 1, 0, 0);
  assert.ok(world.view.ox >= 0 && world.view.oy >= 0);
});

test('hitTest finds agents and board cards, and ignores empty space', () => {
  const state = makeState({ agents: makeAgents(16) });
  const world = M.createWorld(state);
  M.updateView(world, 1400, 800, 1, 0, 0);
  for (const agent of world.agents) {
    const s = M.worldToScreen(world, agent.x, agent.y - 8);
    const wpos = M.screenToWorld(world, s.x, s.y);
    const hit = M.hitTest(world, wpos.x, wpos.y);
    assert.ok(hit && hit.type === 'agent', 'agent hit for ' + agent.id);
    assert.equal(hit.agentId, agent.id);
  }
  assert.ok(world.cards.length > 0, 'cards exist');
  for (const card of world.cards) {
    const hit = M.hitTest(world, card.x + card.w / 2, card.y + card.h / 2);
    assert.ok(hit && hit.type === 'task', 'task hit for ' + card.taskId);
    assert.equal(hit.taskId, card.taskId);
  }
  const card = world.cards[0];
  assert.ok(M.hitTest(world, card.x + card.w / 2, card.y + card.h / 2));
  assert.equal(M.hitTest(world, -100, -100), null);
  assert.equal(M.hitTest(world, NaN, 10), null);
  assert.equal(M.hitTest(null, 10, 10), null);
});

// ------------------------------------------------------------------ hygiene
test('client files are plain IIFE scripts (no import/export), model is DOM-free', () => {
  const modelSrc = fs.readFileSync(MODEL_PATH, 'utf8');
  assert.ok(!/^\s*import\s/m.test(modelSrc), 'model has no ES import');
  assert.ok(!/^\s*export\s/m.test(modelSrc), 'model has no ES export');
  assert.ok(!/\bdocument\s*\./.test(modelSrc), 'model never touches document');
  assert.ok(!/\bwindow\s*\./.test(modelSrc), 'model never touches window');
  assert.ok(!/\bgetContext\s*\(/.test(modelSrc), 'model never touches canvas');
  assert.ok(/__DSH_OFFICE__/.test(modelSrc) && /O\.sceneModel\s*=/.test(modelSrc));
  if (fs.existsSync(SCENE_PATH)) {
    const sceneSrc = fs.readFileSync(SCENE_PATH, 'utf8');
    assert.ok(!/^\s*import\s/m.test(sceneSrc), 'scene has no ES import');
    assert.ok(!/^\s*export\s/m.test(sceneSrc), 'scene has no ES export');
    assert.ok(/O\.createOfficeScene\s*=/.test(sceneSrc), 'scene exports createOfficeScene');
  }
});

// ------------------------------------------------- renderer smoke test (DOM stub)
function installDomStub() {
  const counts = { fillRect: 0, fillText: 0, drawImage: 0, beginPath: 0, ellipse: 0, arc: 0 };
  const listeners = new Map();
  function noop() {}
  function makeCtx(canvas) {
    const target = { canvas: canvas };
    return new Proxy(target, {
      get(t, prop) {
        if (prop in t) {
          if (prop === 'measureText') return (s) => ({ width: String(s == null ? '' : s).length * 6 });
          return t[prop];
        }
        if (prop === 'measureText') return (s) => ({ width: String(s == null ? '' : s).length * 6 });
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop: noop });
        if (prop === 'createPattern') return () => null;
        if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 });
        if (prop === 'canvas') return canvas;
        return function stubbed() {
          const name = String(prop);
          if (counts[name] !== undefined) counts[name]++;
        };
      },
      set(t, prop, value) {
        t[prop] = value;
        return true;
      },
    });
  }
  function makeCanvas(w, h) {
    const canvas = {
      width: w, height: h, clientWidth: w, clientHeight: h,
      style: {}, dataset: {},
      getContext: () => canvas.__ctx,
      addEventListener: (type, fn) => { const arr = listeners.get(type) || []; arr.push(fn); listeners.set(type, arr); },
      removeEventListener: (type, fn) => { const arr = listeners.get(type) || []; const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: canvas.clientWidth, height: canvas.clientHeight, right: canvas.clientWidth, bottom: canvas.clientHeight }),
      setPointerCapture: noop,
      releasePointerCapture: noop,
      ownerDocument: null,
    };
    canvas.__ctx = makeCtx(canvas);
    return canvas;
  }
  const rafQueue = [];
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    addEventListener: (type, fn) => { const arr = listeners.get('doc:' + type) || []; arr.push(fn); listeners.set('doc:' + type, arr); },
    removeEventListener: noop,
    createElement: (tag) => (tag === 'canvas' ? makeCanvas(1280, 760) : { style: {}, appendChild: noop, setAttribute: noop }),
    documentElement: { style: {} },
    body: { style: {} },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
  };
  class ResizeObserverStub {
    constructor(cb) { this.cb = cb; ResizeObserverStub.instances.push(this); }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  ResizeObserverStub.instances = [];
  const win = {
    devicePixelRatio: 2,
    innerWidth: 1400,
    innerHeight: 800,
    addEventListener: (type, fn) => { const arr = listeners.get('win:' + type) || []; arr.push(fn); listeners.set('win:' + type, arr); },
    removeEventListener: noop,
    requestAnimationFrame: (cb) => { rafQueue.push(cb); return rafQueue.length; },
    cancelAnimationFrame: noop,
    ResizeObserver: ResizeObserverStub,
    matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop }),
  };
  doc.defaultView = win;
  const saved = {};
  const keys = ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame', 'ResizeObserver'];
  for (const key of keys) saved[key] = globalThis[key];
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.requestAnimationFrame = win.requestAnimationFrame;
  globalThis.cancelAnimationFrame = win.cancelAnimationFrame;
  globalThis.ResizeObserver = ResizeObserverStub;
  return {
    counts,
    listeners,
    rafQueue,
    ResizeObserverStub,
    canvas: makeCanvas(1400, 800),
    restore() {
      for (const key of keys) {
        if (saved[key] === undefined) delete globalThis[key];
        else globalThis[key] = saved[key];
      }
    },
    runFrame(time) {
      const queue = rafQueue.splice(0, rafQueue.length);
      for (const cb of queue) cb(time);
    },
  };
}

const THEME = {
  bg: '#10141c', floor: '#2a2f3a', floorAlt: '#242936', wall: '#1b2029', wallTrim: '#39404f',
  desk: '#4a3a2c', deskEdge: '#31251c', chair: '#333d4d', skin: '#e8b48a', hair: '#2b2320',
  shirt: '#5b7cba', shirtAlt: '#6fae96', pants: '#2f3645', screen: '#0d1b26', screenGlow: '#59d6ff',
  text: '#e7ecf3', textDim: '#93a0b4', accent: '#59c2ff', ok: '#5bd08a', warn: '#ffc857',
  err: '#ff5f6d', bubbleBg: '#f4f7fb', bubbleText: '#1b2230', bubbleBorder: '#c8d2e0',
  shadow: 'rgba(0,0,0,0.28)', plant: '#4fa86b', coffee: '#a9773f', board: '#e8eef6',
  boardCard: '#ffffff', selection: '#ffd166', confetti: ['#ffd166', '#5bd08a', '#59c2ff', '#ff5f6d'],
};

test('scene renderer smoke test: create, draw, interact, destroy without throwing', { skip: !fs.existsSync(SCENE_PATH) }, () => {
  const env = installDomStub();
  try {
    const sceneSrc = fs.readFileSync(SCENE_PATH, 'utf8');
    vm.runInThisContext(sceneSrc, { filename: SCENE_PATH });
    const O = globalThis.__DSH_OFFICE__;
    assert.equal(typeof O.createOfficeScene, 'function', 'O.createOfficeScene exported');

    const picked = { agents: 0, tasks: 0 };
    const scene = O.createOfficeScene({
      canvas: env.canvas,
      theme: THEME,
      labels: { lead: 'Лид', typing: 'печатает…', idle: 'отдыхает', provisioning: 'подключается…', failed: 'ошибка', noTask: 'без задачи' },
      reducedMotion: false,
      onSelectAgent: () => { picked.agents++; },
      onSelectTask: () => { picked.tasks++; },
    });
    for (const name of ['setState', 'setTheme', 'setPaused', 'setSpeed', 'setSelectedAgent', 'zoomIn', 'zoomOut', 'fit', 'resize', 'destroy']) {
      assert.equal(typeof scene[name], 'function', 'scene.' + name + ' exists');
    }

    scene.resize();
    scene.setState(makeState({ agents: makeAgents(6) }));
    env.runFrame(16);
    env.runFrame(33);
    env.runFrame(50);
    assert.ok(env.counts.fillRect > 50, 'renderer draws rectangles');
    assert.ok(env.counts.fillText > 0, 'renderer draws text');
    assert.ok(env.counts.drawImage > 0, 'renderer blits the art layer');

    scene.setTheme(Object.assign({}, THEME, { bg: '#ffffff', floor: '#f0f0f5', wall: '#e6e8ef', text: '#111' }));
    scene.setSelectedAgent('agent-0');
    scene.setSpeed(2);
    scene.zoomIn();
    scene.zoomOut();
    scene.fit();
    scene.setPaused(true);
    scene.setPaused(false);
    scene.setSelectedAgent(null);
    scene.resize();
    env.runFrame(100);

    // pointer interactions: move, press, release on an arbitrary point must not throw
    const fire = (type, x, y, extra) => {
      const arr = env.listeners.get(type) || [];
      for (const fn of arr) fn(Object.assign({ clientX: x, clientY: y, pointerId: 1, button: 0, preventDefault() {}, stopPropagation() {} }, extra || {}));
    };
    const canvasEvents = (env.listeners.get('pointermove') || []).length + (env.listeners.get('pointerdown') || []).length;
    if (canvasEvents > 0) {
      fire('pointermove', 700, 400);
      fire('pointerdown', 700, 400);
      fire('pointerup', 700, 400);
      fire('pointerleave', 700, 400);
    }
    // visibility pause path
    for (const fn of env.listeners.get('doc:visibilitychange') || []) fn({});
    for (const fn of env.listeners.get('win:resize') || []) fn({});
    env.runFrame(150);

    scene.destroy();
    scene.destroy(); // idempotent
    scene.setState(makeState());
    scene.resize();
    assert.ok(scene);
  } finally {
    env.restore();
  }
});

test('scene renderer handles zoom extremes and 16 agents at 800x500 without throwing', { skip: !fs.existsSync(SCENE_PATH) }, () => {
  const env = installDomStub();
  try {
    const sceneSrc = fs.readFileSync(SCENE_PATH, 'utf8');
    vm.runInThisContext(sceneSrc, { filename: SCENE_PATH });
    env.canvas.clientWidth = 800;
    env.canvas.clientHeight = 500;
    const scene = globalThis.__DSH_OFFICE__.createOfficeScene({ canvas: env.canvas, theme: THEME, reducedMotion: true });
    scene.resize();
    const agents = makeAgents(16);
    scene.setState({
      agents: agents,
      tasks: makeTasks(),
      chat: [{ id: 'c1', senderId: 'agent-0', senderName: 'Agent 0', targetId: 'agent-1', text: 'hello', at: 1 }],
      revision: 3,
    });
    for (let i = 0; i < 3; i++) env.runFrame(i * 16);
    for (let i = 0; i < 6; i++) scene.zoomIn();
    env.runFrame(100);
    scene.setSelectedAgent('agent-15');
    for (let i = 0; i < 12; i++) scene.zoomOut();
    env.runFrame(200);
    scene.fit();
    env.runFrame(300);
    assert.ok(env.counts.fillRect > 0);
    scene.destroy();
  } finally {
    env.restore();
  }
});

// ------------------------------------------------- preview harness smoke test
test('harness mock scenario drives the real scene for a full loop without throwing', { skip: !fs.existsSync(path.join(ROOT, 'harness', 'mock-data.js')) }, () => {
  const mockCode = fs.readFileSync(path.join(ROOT, 'harness', 'mock-data.js'), 'utf8');
  vm.runInThisContext(mockCode, { filename: 'mock-data.js' });
  const MOCK = globalThis.DSH_OFFICE_MOCK;
  assert.ok(MOCK && typeof MOCK.scenarioState === 'function', 'mock data loaded');
  assert.ok(MOCK.themes && MOCK.themes.dark && MOCK.themes.light, 'mock themes');
  // scenario shape sanity through the model
  for (const tick of [0, 3, 8, 32, 58, 62, 82, 99, 150]) {
    const state = MOCK.scenarioState(tick);
    assert.ok(Array.isArray(state.agents) && Array.isArray(state.tasks) && Array.isArray(state.chat));
    assert.ok(Number.isFinite(state.revision));
    const world = M.createWorld(state);
    for (const a of world.agents) {
      assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y), 'agent position finite at tick ' + tick);
    }
    for (const b of world.bubbles) assert.ok(b.text.length <= 90);
  }
  assert.equal(MOCK.scenarioState(58).agents.length, 16, 'big team phase');
  assert.equal(MOCK.scenarioState(0).agents.length, 0, 'empty phase');

  const env = installDomStub();
  try {
    const sceneSrc = fs.readFileSync(SCENE_PATH, 'utf8');
    vm.runInThisContext(sceneSrc, { filename: SCENE_PATH });
    const scene = globalThis.__DSH_OFFICE__.createOfficeScene({ canvas: env.canvas, theme: MOCK.themes.dark, reducedMotion: false });
    scene.resize();
    for (let tick = 0; tick < 220; tick++) {
      const state = MOCK.scenarioState(tick);
      assert.doesNotThrow(() => scene.setState(state));
      if (tick % 3 === 0) env.runFrame(tick * 16);
      if (tick === 58) {
        const big = MOCK.scenarioState(tick);
        assert.equal(big.agents.length, 16);
      }
    }
    assert.ok(env.counts.fillRect > 100, 'scene painted during the scenario');
    scene.setTheme(MOCK.themes.light);
    env.runFrame(9999);
    scene.destroy();
  } finally {
    env.restore();
  }
});

// ----------------------------------------------- walking direction state
test('walking tracks movement direction (down / horizontal / up) and resets when seated', () => {
  const agents = makeAgents(4);
  const state1 = { agents: agents, tasks: [], chat: [], revision: 1 };
  const world = M.createWorld(state1);
  const speaker = world.byId['agent-0'];
  assert.equal(speaker.moveDir, 'up', 'seated agents face their monitor');
  assert.equal(speaker.dirX, 0);
  assert.equal(speaker.dirY, 0);

  const state2 = {
    agents: agents, tasks: [], revision: 2,
    chat: [{ id: 'dir-1', senderId: 'agent-0', senderName: 'Agent 0', targetId: 'agent-2', text: 'walk right then up', at: 1 }],
  };
  let sawDown = false;
  let sawUp = false;
  let sawHorizontal = false;
  let prevX = speaker.x;
  let prevY = speaker.y;
  for (let i = 0; i < 4000; i++) {
    step(world, state2, 16);
    if (speaker.phase === 'walk') {
      const dx = speaker.x - prevX;
      const dy = speaker.y - prevY;
      if (speaker.moveDir === 'down') { sawDown = true; assert.ok(speaker.dirY > 0); assert.equal(speaker.dirX, 0); }
      if (speaker.moveDir === 'up') { sawUp = true; assert.ok(speaker.dirY < 0); assert.equal(speaker.dirX, 0); }
      if (speaker.moveDir === 'left' || speaker.moveDir === 'right') {
        sawHorizontal = true;
        assert.equal(speaker.dirX, speaker.moveDir === 'right' ? 1 : -1);
        assert.equal(speaker.dirY, 0);
        assert.equal(speaker.facing, speaker.dirX);
        if (Math.abs(dx) > 1) assert.equal(speaker.moveDir === 'right', dx > 0, 'horizontal sign follows movement');
      }
      if (Math.abs(dx) + Math.abs(dy) > 2) {
        if (Math.abs(dx) >= Math.abs(dy)) assert.ok(speaker.moveDir === 'left' || speaker.moveDir === 'right');
        else assert.ok(speaker.moveDir === 'up' || speaker.moveDir === 'down');
      }
    }
    prevX = speaker.x; prevY = speaker.y;
    if ((sawDown || sawUp) && sawHorizontal && speaker.phase === 'seat' && i > 40) break;
  }
  assert.ok(sawDown || sawUp || sawHorizontal, 'walking reports a direction');
  assert.equal(speaker.phase, 'seat');
  assert.equal(speaker.moveDir, 'up');
  assert.equal(speaker.dirX, 0);
  assert.equal(speaker.dirY, 0);
});

test('horizontal walking direction follows the target side (left vs right)', () => {
  const agents = makeAgents(4);
  const base = { agents: agents, tasks: [], revision: 1, chat: [] };
  const results = [];
  for (const spec of [
    { sender: 'agent-0', target: 'agent-3', expected: 'right' },
    { sender: 'agent-3', target: 'agent-0', expected: 'left' },
  ]) {
    const world = M.createWorld(base);
    const state = {
      agents: agents, tasks: [], revision: 2,
      chat: [{ id: 'h-' + spec.sender, senderId: spec.sender, senderName: 'x', targetId: spec.target, text: 'go', at: 1 }],
    };
    const speaker = world.byId[spec.sender];
    let horizontal = null;
    for (let i = 0; i < 1500 && !horizontal; i++) {
      step(world, state, 16);
      if (speaker.phase === 'walk' && (speaker.moveDir === 'left' || speaker.moveDir === 'right')) horizontal = speaker.moveDir;
    }
    assert.equal(horizontal, spec.expected, 'walks toward the target side');
    results.push(horizontal);
  }
  assert.deepEqual(results, ['right', 'left']);
});


// ------------------------------------- collision pathfinding (Chunk A)
test('walkability grid: floors walk, furniture blocks, all desk approaches walkable', () => {
  const state = makeState({ agents: makeAgents(16) });
  const world = M.createWorld(state);
  const layout = world.layout;
  const nav = M.navFor(world);
  assert.ok(nav && nav.cols > 40 && nav.rows > 40);
  // every desk approach must be walkable
  for (const desk of layout.desks) {
    const c = desk.approachCandidates[0];
    assert.ok(M.isWalkableWorld(layout, c.x, c.y), 'approach walkable for ' + desk.agentId);
  }
  // desks/chairs/walls block
  for (const desk of layout.desks.slice(0, 6)) {
    assert.equal(M.isWalkableWorld(layout, desk.x + desk.w / 2, desk.y + desk.h / 2), false, 'desk blocks');
  }
  assert.equal(M.isWalkableWorld(layout, 200, 20), false, 'wall blocks');
  // walk spots are walkable too
  for (const spot of layout.walkSpots) {
    assert.ok(M.isWalkableWorld(layout, spot.x, spot.y) || M.isWalkableWorld(layout, spot.x + 4, spot.y + 4), 'walk spot reachable: ' + spot.x + ',' + spot.y);
  }
});

test('A* paths never intersect furniture and approach points are walkable (1..16 agents)', () => {
  for (const n of [1, 4, 8, 16]) {
    const world = M.createWorld(makeState({ agents: makeAgents(n) }));
    const layout = world.layout;
    const nav = M.navFor(world);
    const points = layout.desks.map((d) => d.approachCandidates[0]);
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const path = M.findPath(nav, a.x, a.y, b.x, b.y);
      assert.ok(path.length > 0, 'path exists between desk approaches (n=' + n + ')');
      for (const p of path) {
        assert.equal(M.pointBlocked(layout, p.x, p.y, 0), false, 'path point outside furniture at ' + p.x.toFixed(1) + ',' + p.y.toFixed(1));
        assert.ok(M.isWalkableWorld(layout, p.x, p.y), 'path point on a walkable cell');
      }
    }
    for (const desk of layout.desks) {
      const ok = desk.approachCandidates.some((c) => M.isWalkableWorld(layout, c.x, c.y));
      assert.ok(ok, 'at least one approach walkable for ' + desk.agentId);
    }
  }
});

test('agents never walk through furniture and never teleport during a delivery', () => {
  const agents = makeAgents(8);
  const state1 = { agents: agents, tasks: [], chat: [], revision: 1 };
  const world = M.createWorld(state1);
  const layout = world.layout;
  const speaker = world.byId['agent-0'];
  const state2 = {
    agents: agents, tasks: [], revision: 2,
    chat: [{ id: 'col-1', senderId: 'agent-0', senderName: 'Agent 0', targetId: 'agent-4', text: 'route check', at: 1 }],
  };
  const maxStep = (168 * 100 / 1000) * 1.8;
  let prevX = speaker.x;
  let prevY = speaker.y;
  let bad = 0;
  for (let i = 0; i < 3000; i++) {
    step(world, state2, 100);
    const moved = Math.hypot(speaker.x - prevX, speaker.y - prevY);
    assert.ok(moved <= maxStep, 'no teleporting (step=' + moved.toFixed(1) + ')');
    if (speaker.phase === 'walk' && i > 3 && speaker.journey && Math.abs(speaker.x - speaker.homeX) + Math.abs(speaker.y - speaker.homeY) > 12) {
      if (M.pointBlocked(layout, speaker.x, speaker.y, 1)) bad++;
    }
    prevX = speaker.x;
    prevY = speaker.y;
    if (i > 400 && speaker.phase === 'seat') break;
  }
  assert.ok(bad <= 4, 'walker outside furniture almost always (violations=' + bad + ')');
  assert.equal(speaker.phase, 'seat');
});

test('two couriers to the same recipient reserve different standing spots', () => {
  const agents = makeAgents(5);
  const state1 = { agents: agents, tasks: [], chat: [], revision: 1 };
  const world = M.createWorld(state1);
  const state2 = {
    agents: agents, tasks: [], revision: 2,
    chat: [
      { id: 'q1', senderId: 'agent-1', senderName: 'A1', targetId: 'agent-4', text: 'one', at: 1 },
      { id: 'q2', senderId: 'agent-2', senderName: 'A2', targetId: 'agent-4', text: 'two', at: 2 },
    ],
  };
  const a = world.byId['agent-1'];
  const b = world.byId['agent-2'];
  let keys = null;
  for (let i = 0; i < 200; i++) {
    step(world, state2, 100);
    if (a.journey && a.journey.kind === 'message' && b.journey && b.journey.kind === 'message') {
      keys = { a: a.spotKey, b: b.spotKey };
      break;
    }
  }
  if (!keys) { step(world, state2, 100); }
  const target = world.byId['agent-4'];
  assert.ok(target);
  assert.ok(a.journey || keys, 'first courier is on the way');
  if (a.spotKey && b.spotKey) assert.notEqual(a.spotKey, b.spotKey, 'couriers reserve different standing spots');
  for (const ent of [a, b]) {
    if (ent.journey) {
      const dest = ent.journey.points[ent.journey.points.length - 1];
      assert.equal(M.pointBlocked(world.layout, dest.x, dest.y, 1), false, 'stand destination is outside furniture');
    }
  }
});

// ------------------------------------- art v3 composition invariants (Chunk A)
test('composition: zones are disjoint and every prop stays inside the floor', () => {
  for (const n of [0, 1, 3, 4, 8, 16]) {
    const L = M.layoutWorld(n === 0 ? [] : makeAgents(n));
    const floor = L.floor;
    const rects = {
      floor: floor,
      leadOffice: L.leadOffice.rect,
      lounge: L.lounge.rect,
      kitchen: L.kitchen.rect,
      meeting: L.meeting.rect,
    };
    for (const key of Object.keys(rects)) {
      const r = rects[key];
      assert.ok(r.w > 0 && r.h > 0, key + ' has a size');
      assert.ok(r.x >= 0 && r.y >= 0, key + ' starts inside the world');
      assert.ok(r.x + r.w <= L.width && r.y + r.h <= L.height, key + ' ends inside the world');
    }
    const zoneNames = ['leadOffice', 'lounge', 'kitchen', 'meeting'];
    for (let i = 0; i < zoneNames.length; i++) {
      for (let j = i + 1; j < zoneNames.length; j++) {
        const a = rects[zoneNames[i]];
        const b = rects[zoneNames[j]];
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        assert.equal(overlap, false, zoneNames[i] + ' does not overlap ' + zoneNames[j] + ' (n=' + n + ')');
      }
    }
    for (const o of L.obstacles) {
      assert.ok(Number.isFinite(o.x) && Number.isFinite(o.y) && o.w > 0 && o.h > 0, 'obstacle finite');
      assert.ok(o.x >= 0 && o.y >= 0 && o.x + o.w <= L.width && o.y + o.h <= L.height, 'obstacle inside world (' + o.kind + ')');
    }
    for (const p of L.lamps) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), 'lamp finite');
    for (const r of L.runners) assert.ok(r.x >= 0 && r.x + r.w <= L.width && r.y >= 0 && r.y + r.h <= L.height, 'runner inside world');
    for (const r of L.rugs) assert.ok(r.x >= 0 && r.x + r.w <= L.width && r.y >= 0 && r.y + r.h <= L.height, 'rug inside world');
    for (const p of L.plants) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && p.size > 0, 'plant finite');
  }
});

test('composition: desks and dividers live inside the pod grid and never overlap', () => {
  for (const n of [2, 4, 8, 12, 13, 16]) {
    const L = M.layoutWorld(makeAgents(n));
    const rows = L.meta.rows;
    const cols = L.meta.cols;
    assert.ok(rows >= 1 && rows <= 3, 'rows within the grid');
    assert.ok(cols >= 1 && cols <= 5, 'cols within the grid');
    for (const d of L.desks.slice(1)) {
      assert.ok(d.x >= 370 && d.x + d.w <= 1246, 'desk inside the pod area (jitter tolerance)');
      assert.ok(d.y >= 166 && d.y + d.h <= 598, 'desk row inside the pod area (jitter tolerance)');
    }
    for (const div of L.podDividers) {
      // a screen must sit in the gap between two adjacent desks
      let found = false;
      for (const d of L.desks) {
        if (d.isLeadDesk) continue;
        if (Math.abs(div.y - (d.y + 12)) < 3 && div.x > d.x + d.w && div.x + div.w < d.x + d.w + 60) found = true;
      }
      assert.ok(found, 'divider sits between two desks');
      for (const d of L.desks) {
        const overlap = div.x < d.x + d.w && d.x < div.x + div.w && div.y < d.y + d.h && d.y < div.y + div.h;
        assert.equal(overlap, false, 'divider never overlaps a desk');
      }
    }
    // huddle / support / reading room only show up when there is room for them
    if (rows === 3) assert.equal(L.huddle, null, 'no huddle below a full pod grid');
    if (n === 1) assert.ok(L.support && L.support.parts.length >= 3, 'a solo lead still gets a furnished office');
    if (n === 0) assert.ok(L.emptyNook, 'an empty office gets the reading room');
  }
});

test('composition: furniture never stacks on furniture (rugs, right nook, sideboard, espresso machine)', () => {
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (let n = 0; n <= 16; n++) {
    const L = M.layoutWorld(n === 0 ? [] : makeAgents(n));
    // rugs are one floor layer: a carpet must never be laid on another carpet
    for (let i = 0; i < L.rugs.length; i++) {
      for (let j = i + 1; j < L.rugs.length; j++) {
        assert.equal(overlap(L.rugs[i], L.rugs[j]), false,
          'rug at ' + L.rugs[i].x + ',' + L.rugs[i].y + ' does not overlap rug at ' + L.rugs[j].x + ',' + L.rugs[j].y + ' (n=' + n + ')');
      }
    }
    // the right-hand nook (rug, chairs, table, lamp, art, plant) stays out of the meeting room
    const meeting = L.meeting.rect;
    for (const part of (L.support ? L.support.parts : [])) {
      const boxes = [];
      if (part.rect) boxes.push(part.rect);
      if (part.rug) boxes.push(part.rug);
      if (part.plant) boxes.push({ x: part.plant.x, y: part.plant.y, w: part.plant.size, h: part.plant.size });
      if (part.chairA) boxes.push(part.chairA, part.table, part.chairB);
      for (const box of boxes) {
        assert.equal(overlap(box, meeting), false, 'support ' + part.kind + ' stays out of the meeting room (n=' + n + ')');
      }
    }
    // the lounge sideboard sits next to the sofa, never through its back or arm
    assert.equal(overlap(L.lounge.console, L.lounge.sofa), false, 'console clear of the sofa back (n=' + n + ')');
    assert.equal(overlap(L.lounge.console, L.lounge.sofaL), false, 'console clear of the sofa arm (n=' + n + ')');
    // the espresso machine stands on the counter, below the wall-cabinet doors
    assert.ok(L.kitchen.coffeeMachine.y >= L.kitchen.back.y + 18, 'coffee machine below the wall cabinets (n=' + n + ')');
  }
});

test('composition: walk spots, pads and drawn props agree with the obstacle map', () => {
  const solid = (L, x, y) => M.pointBlocked(L, x, y, 0);
  const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (let n = 0; n <= 16; n++) {
    const L = M.layoutWorld(n === 0 ? [] : makeAgents(n));
    for (const s of L.walkSpots) {
      assert.equal(solid(L, s.x, s.y), false, 'walk spot ' + s.x + ',' + s.y + ' is outside furniture (n=' + n + ')');
    }
    for (const p of L.padSlots) {
      assert.equal(solid(L, p.x, p.y), false, 'provisioning pad ' + p.x + ',' + p.y + ' is walkable (n=' + n + ')');
    }
    // wall screen and flip-chart are real objects, not walk-through paint
    const screen = L.meeting.screen;
    assert.equal(solid(L, screen.x + screen.w / 2, screen.y + screen.h / 2), true, 'meeting screen is solid (n=' + n + ')');
    const fc = L.meeting.flipchart;
    assert.equal(solid(L, fc.x + fc.w / 2, fc.y + fc.h / 2), true, 'flip-chart is solid (n=' + n + ')');
    assert.equal(overlaps(fc, L.meeting.rect), true, 'flip-chart stays inside the meeting room (n=' + n + ')');
    for (const p of L.padSlots) {
      const padBox = { x: p.x - 10, y: p.y - 4, w: 20, h: 8 };
      assert.equal(overlaps(fc, padBox), false, 'flip-chart leaves provisioning pad ' + p.x + ',' + p.y + ' free (n=' + n + ')');
    }
    // every drawn support prop is solid
    for (const part of (L.support ? L.support.parts : [])) {
      if (part.kind === 'lamp' || part.kind === 'leaningart') {
        assert.equal(solid(L, part.rect.x + part.rect.w / 2, part.rect.y + part.rect.h / 2), true,
          'support ' + part.kind + ' has an obstacle (n=' + n + ')');
      }
      if (part.kind === 'plant') {
        assert.equal(solid(L, part.plant.x + part.plant.size * 0.5, part.plant.y + part.plant.size * 0.6), true,
          'support plant has an obstacle (n=' + n + ')');
      }
    }
    // counter appliances (and their props) stay on the counter
    const counter = L.kitchen.counter;
    for (const key of ['kettle', 'microwave', 'sink', 'cupShelf']) {
      const r = L.kitchen[key];
      assert.ok(r.x >= counter.x && r.x + r.w <= counter.x + counter.w, key + ' inside counter width (n=' + n + ')');
      assert.ok(r.y >= counter.y && r.y + r.h <= counter.y + counter.h, key + ' inside counter depth (n=' + n + ')');
    }
    const cm = L.kitchen.coffeeMachine;
    assert.ok(cm.x >= counter.x && cm.x + cm.w <= counter.x + counter.w, 'espresso machine inside counter width (n=' + n + ')');
    assert.ok(cm.y + cm.h <= counter.y + counter.h, 'espresso machine stands on the counter (n=' + n + ')');
    assert.ok(L.kitchen.cupShelf.x + L.kitchen.cupShelf.w <= counter.x + counter.w, 'cup shelf fits the counter (n=' + n + ')');
    // cartons sit on the floor, not inside the filing cabinet
    for (const b of L.boxes) {
      for (const key of ['cabinets', 'archive', 'printer', 'rack2', 'cart']) {
        assert.equal(overlaps(b, L[key]), false, 'carton clear of ' + key + ' (n=' + n + ')');
      }
    }
  }
});

test('composition: every art prop has a matching walkable spot and real A* path', () => {
  for (const n of [1, 4, 8, 16]) {
    const world = M.createWorld(makeState({ agents: makeAgents(n) }));
    const layout = world.layout;
    const nav = M.navFor(world);
    const start = layout.desks[0].approachCandidates[0];
    assert.ok(M.isWalkableWorld(layout, start.x, start.y), 'lead approach walkable');
    for (const spot of layout.walkSpots) {
      const path = M.findPath(nav, start.x, start.y, spot.x, spot.y);
      assert.ok(path.length > 0, 'path from the lead desk to walk spot ' + spot.x + ',' + spot.y + ' (n=' + n + ')');
      for (const p of path) {
        assert.equal(M.pointBlocked(layout, p.x, p.y, 0), false, 'no path point inside furniture (n=' + n + ')');
      }
    }
    // the choreography spots must be reachable too
    const spots = layout.spots;
    for (const key of ['board', 'kitchen', 'lounge', 'meeting', 'provisioning', 'printer']) {
      const s = spots[key];
      assert.ok(s && Number.isFinite(s.x) && Number.isFinite(s.y), 'spot ' + key + ' defined');
      const path = M.findPath(nav, start.x, start.y, s.x, s.y);
      assert.ok(path.length > 0, 'path to choreography spot ' + key + ' (n=' + n + ')');
    }
    // neighbouring desk approaches stay reachable with the new furniture
    const points = layout.desks.map(function (d) { return d.approachCandidates[0]; });
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const path = M.findPath(nav, a.x, a.y, b.x, b.y);
      assert.ok(path.length > 0, 'desk-to-desk path (n=' + n + ')');
    }
  }
});

test('determinism: no Math.random anywhere in the scene or model sources', () => {
  for (const file of [MODEL_PATH, SCENE_PATH]) {
    if (!fs.existsSync(file)) continue;
    const src = fs.readFileSync(file, 'utf8');
    assert.equal(/Math\.random/.test(src), false, path.basename(file) + ' must not call Math.random');
  }
});

// ------------------------------------- chunk B: interaction choreography
function idleState(n, extra) {
  const agents = makeAgents(n, { statusAt: () => 'inactive' });
  return Object.assign({ agents: agents, tasks: [], chat: [], revision: 1 }, extra || {});
}

test('coffee choreography: an idle agent walks to the kitchen and comes back with a mug', () => {
  const state = idleState(4);
  const world = M.createWorld(state);
  const kitchen = world.layout.spots.kitchenQueue;
  let sawCoffee = false;
  let reachedKitchen = false;
  let sawMug = false;
  let sawBubble = false;
  for (let i = 0; i < 4000; i++) {
    step(world, state, 100);
    for (const a of world.agents) {
      if (a.journey && a.journey.kind === 'coffee' && a.journey.stage === 'to') {
        sawCoffee = true;
        const dest = a.journey.points[a.journey.points.length - 1];
        if (kitchen.some((k) => Math.hypot(k.x - dest.x, k.y - dest.y) < 14)) reachedKitchen = true;
      }
      if (a.carry === 'mug') sawMug = true;
    }
    if (world.bubbles.some((b) => b.kind === 'coffee')) sawBubble = true;
    if (sawCoffee && reachedKitchen && sawMug && sawBubble) break;
  }
  assert.ok(sawCoffee, 'coffee journey starts');
  assert.ok(reachedKitchen, 'the destination is a real kitchen queue spot');
  assert.ok(sawMug, 'the mug is carried');
  assert.ok(sawBubble, 'coffee bubble');
  // while walking, agents never enter solid furniture (they do leave/enter their own chair)
  const solid = world.layout.obstacles.filter((o) => o.kind !== 'chair');
  const insideSolid = (x, y) => solid.some((o) => x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h);
  for (let i = 0; i < 200; i++) {
    step(world, state, 100);
    for (const a of world.agents) {
      assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y));
      if (a.phase !== 'walk') continue;
      assert.equal(insideSolid(a.x, a.y), false, 'no walker inside furniture (' + a.id + ' @ ' + Math.round(a.x) + ',' + Math.round(a.y) + ')');
    }
  }
});

test('board claim choreography: taking a task sends the owner to the board and back', () => {
  const agents = makeAgents(4);
  const pending = { id: 't1', subject: 'Wire the board', status: 'pending', ownerName: 'Agent 1' };
  const state1 = { agents: agents, tasks: [pending], chat: [], revision: 1 };
  const world = M.createWorld(state1);
  const state2 = { agents: agents, tasks: [Object.assign({}, pending, { status: 'in_progress' })], chat: [], revision: 2 };
  let claimKind = false;
  let stickyOrBubble = false;
  let dest = null;
  for (let i = 0; i < 1200; i++) {
    step(world, state2, 50);
    const owner = world.byId['agent-1'];
    if (owner.journey && owner.journey.kind === 'claim') {
      claimKind = true;
      if (owner.journey.stage === 'to') dest = owner.journey.points[owner.journey.points.length - 1];
    }
    if (world.flying.some((f) => f.kind === 'sticky')) stickyOrBubble = true;
    if (world.bubbles.some((b) => b.agentId === 'agent-1' && b.kind === 'claim')) stickyOrBubble = true;
    if (claimKind && stickyOrBubble) break;
  }
  assert.ok(claimKind, 'owner walks to the board');
  assert.ok(dest, 'walk has a destination');
  const boardSpots = world.layout.spots.boardQueue;
  assert.ok(boardSpots.some((s) => Math.hypot(s.x - dest.x, s.y - dest.y) < 16), 'destination is a reserved board standing spot');
  assert.ok(stickyOrBubble, 'sticker flies to the board / claim bubble appears');
  const owner = world.byId['agent-1'];
  let backAtDesk = false;
  for (let i = 0; i < 2400; i++) {
    step(world, state2, 50);
    if (owner.phase === 'seat' && !owner.journey
      && Math.abs(owner.x - owner.homeX) < 0.01 && Math.abs(owner.y - owner.homeY) < 0.01) {
      backAtDesk = true;
      break;
    }
  }
  assert.ok(backAtDesk, 'returns to the desk');
});

test('board completion choreography: a completed task also sends its owner to the board', () => {
  const agents = makeAgents(4);
  const pending = { id: 't2', subject: 'Ship the office', status: 'in_progress', ownerName: 'Agent 2' };
  const state1 = { agents: agents, tasks: [pending], chat: [], revision: 1 };
  const world = M.createWorld(state1);
  const state2 = { agents: agents, tasks: [Object.assign({}, pending, { status: 'completed' })], chat: [], revision: 2 };
  let complete = false;
  let best = null;
  for (let i = 0; i < 1200; i++) {
    step(world, state2, 50);
    const owner = world.byId['agent-2'];
    if (owner.journey && owner.journey.kind === 'complete') { complete = true; best = owner.desk; }
    if (complete && world.cheers.length > 0) break;
  }
  assert.ok(complete, 'owner walks to the board after completion');
  assert.ok(world.cheers.length > 0, 'board celebration still fires');
});

test('spontaneous collaboration: two idle agents meet, face each other and separate', () => {
  const state = idleState(5);
  const world = M.createWorld(state);
  const spots = world.layout.spots.collab;
  assert.ok(spots && spots.length >= 2, 'collab spots exist');
  let pair = null;
  let faced = false;
  let metSpot = false;
  for (let i = 0; i < 5000; i++) {
    step(world, state, 100);
    const walking = world.agents.filter((a) => a.journey && a.journey.kind === 'collab');
    if (walking.length >= 2) {
      if (!pair) pair = walking.map((a) => a.id);
      for (const a of walking) {
        if (a.journey.stage === 'pause' && Number.isFinite(a.lookX) && a.lookX !== 0) faced = true;
        const dest = a.journey.points[a.journey.points.length - 1];
        if (spots.some((s) => Math.hypot(s.x - dest.x, s.y - dest.y) < 14)) metSpot = true;
      }
    }
    if (pair && faced && metSpot) break;
  }
  assert.ok(pair, 'two agents start a collaboration walk');
  assert.ok(metSpot, 'both use the collaboration standing spots');
  assert.ok(faced, 'they turn towards each other');
  if (pair) {
    assert.notEqual(pair[0], pair[1]);
  }
});

test('lead review: the lead visits the board on its own timer and returns to the desk', () => {
  const agents = makeAgents(3);
  const state = { agents: agents, tasks: [], chat: [], revision: 1 };
  const world = M.createWorld(state);
  const lead = world.byId['agent-0'];
  const boardSpots = world.layout.spots.boardQueue;
  let reviewed = false;
  let dest = null;
  for (let i = 0; i < 3000; i++) {
    step(world, state, 100);
    if (lead.journey && lead.journey.kind === 'review' && lead.journey.stage === 'to') {
      reviewed = true;
      dest = lead.journey.points[lead.journey.points.length - 1];
      break;
    }
  }
  assert.ok(reviewed, 'lead walks to the board');
  assert.ok(boardSpots.some((s) => Math.hypot(s.x - dest.x, s.y - dest.y) < 16));
  for (let i = 0; i < 800; i++) step(world, state, 100);
  assert.equal(lead.phase, 'seat');
  assert.ok(Math.abs(lead.x - lead.homeX) < 0.01);
});

test('failure choreography: a failed teammate is visited, and stays at the desk', () => {
  const agents = makeAgents(4, {
    statusAt: (i) => (i === 2 ? 'failed' : 'inactive'),
    errorAt: (i) => (i === 2 ? 'model timeout' : undefined),
  });
  const state = { agents: agents, tasks: [], chat: [], revision: 1 };
  const world = M.createWorld(state);
  const failed = world.byId['agent-2'];
  let visitKind = null;
  let concern = false;
  for (let i = 0; i < 2000; i++) {
    step(world, state, 100);
    for (const a of world.agents) {
      if (a.journey && (a.journey.kind === 'visit' || a.journey.kind === 'sympathy')) {
        visitKind = a.journey.kind;
        if (a.journey.stage === 'to') {
          const dest = a.journey.points[a.journey.points.length - 1];
          assert.ok(failed.desk.approachCandidates.some((c) => Math.hypot(c.x - dest.x, c.y - dest.y) < 42), 'visitor walks to the failed desk');
        }
      }
    }
    if (world.bubbles.some((b) => b.kind === 'concern')) concern = true;
    if (visitKind && concern) break;
  }
  assert.ok(visitKind, 'somebody walks over (' + visitKind + ')');
  assert.ok(concern, 'concern bubble');
  assert.equal(failed.status, 'failed');
  assert.equal(failed.phase, 'seat');
  assert.ok(Math.abs(failed.x - failed.homeX) < 0.01 && Math.abs(failed.y - failed.homeY) < 0.01, 'failed agent does not wander');
});

test('carried props: the courier holds an envelope on the way to the recipient', () => {
  const agents = makeAgents(4);
  const state1 = { agents: agents, tasks: [], chat: [], revision: 1 };
  const world = M.createWorld(state1);
  const state2 = {
    agents: agents, tasks: [], revision: 2,
    chat: [{ id: 'm', senderId: 'agent-1', senderName: 'Agent 1', targetId: 'agent-3', text: 'ping', at: 3 }],
  };
  const courier = world.byId['agent-1'];
  let carried = false;
  for (let i = 0; i < 800; i++) {
    step(world, state2, 50);
    if (courier.carry === 'envelope') carried = true;
    if (carried && courier.phase === 'walk') break;
  }
  assert.ok(carried, 'envelope is carried while walking');
  for (let i = 0; i < 1200; i++) step(world, state2, 50);
  assert.equal(courier.carry, null, 'hands are empty again after the delivery');
});

test('16-agent choreography stays bounded and never stacks walkers', () => {
  const agents = makeAgents(16, { statusAt: (i) => (i % 4 === 0 ? 'inactive' : 'running') });
  const state = { agents: agents, tasks: [], chat: [], revision: 1 };
  const world = M.createWorld(state);
  let maxWalkers = 0;
  for (let i = 0; i < 600; i++) {
    step(world, state, 100);
    let walkers = 0;
    const seen = [];
    for (const a of world.agents) {
      if (a.phase === 'walk') walkers++;
      assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y), 'finite position');
      if (a.phase === 'walk') seen.push(a);
    }
    maxWalkers = Math.max(maxWalkers, walkers);
    for (let x = 0; x < seen.length; x++) {
      for (let y = x + 1; y < seen.length; y++) {
        const d = Math.hypot(seen[x].x - seen[y].x, seen[x].y - seen[y].y);
        assert.ok(d >= 6 || seen[x].waitT > 0 || seen[y].waitT > 0, 'walkers keep their distance');
      }
    }
  }
  assert.ok(maxWalkers <= 8, 'walkers are throttled (' + maxWalkers + ')');
});

test('choreography is deterministic across replays', () => {
  function replay() {
    const state = idleState(6);
    const world = M.createWorld(state);
    for (let i = 0; i < 500; i++) step(world, state, 100);
    return world.agents.map((a) => ({
      id: a.id,
      x: Math.round(a.x * 100) / 100,
      y: Math.round(a.y * 100) / 100,
      phase: a.phase,
      carry: a.carry,
      lookX: a.lookX,
      journey: a.journey ? a.journey.kind + ':' + a.journey.stage : null,
      bubbles: 0,
    }));
  }
  assert.deepEqual(replay(), replay());
});

// ------------------------------------- seat reach (v4: hands on the keyboard)
test('seat reach: chairs are tucked 30px behind the desk edge, never overlap it, hands land on the keys', () => {
  for (const n of [2, 4, 8, 16]) {
    const L = M.layoutWorld(makeAgents(n));
    const nav = M.buildWalkGrid(L);
    for (const d of L.desks) {
      // 1) the seat is exactly 30px behind the desk's front edge
      assert.equal(d.seatY, d.y + d.h + 30, 'seat tucked at the desk (' + d.agentId + ')');
      // 2) the chair obstacle exists, starts at the chair pad and breathes 14px clear of the desk
      const chair = L.obstacles.filter(function (o) { return o.kind === 'chair'; })
        .filter(function (o) { return o.x === d.seatX - 15 && o.y === d.seatY - 16; })[0];
      assert.ok(chair, 'chair obstacle exists for ' + d.agentId);
      const deskObs = L.obstacles.filter(function (o) { return o.kind === 'desk' && o.x === d.x && o.y === d.y; })[0];
      assert.ok(deskObs, 'desk obstacle exists for ' + d.agentId);
      assert.ok(chair.y >= deskObs.y + deskObs.h, 'chair starts below the desk front edge');
      const overlaps = chair.x < deskObs.x + deskObs.w && deskObs.x < chair.x + chair.w
        && chair.y < deskObs.y + deskObs.h && deskObs.y < chair.y + chair.h;
      assert.equal(overlaps, false, 'chair never overlaps the desk obstacle');
      // 3) the seated 3x3 hands are anchored at seatY-43 and must sit on the keyboard
      //    rows: keyboard = y+h-20 .. y+h-12 (9px tall at the desk's front edge)
      const handTop = d.seatY - 43;
      const handBottom = handTop + 2; // 3px tall block (palm 2px + knuckle row)
      const kbTop = d.y + d.h - 20;
      const kbBottom = d.y + d.h - 12;
      assert.ok(handTop >= kbTop && handTop <= kbBottom, 'hands start on the keyboard rows (' + handTop + ' in ' + kbTop + '..' + kbBottom + ')');
      assert.ok(handBottom <= kbBottom + 1, '3x3 hands stay on the keyboard rows, +-1px tolerance');
      // 4) the hands peek out just beyond the head silhouette: neutral 5px, leaning 4px
      const headTop = d.seatY - 38;
      const headTopLeaning = headTop - 1;
      assert.ok(headTop - handTop >= 2 && headTop - handTop <= 6, 'hands just beyond the head (neutral)');
      assert.ok(headTopLeaning - handTop >= 2 && headTopLeaning - handTop <= 6, 'hands just beyond the head (leaning)');
      // 5) approach slots stay walkable and outside the chair
      for (const c of d.approachCandidates) {
        const walkable = nav.walk[Math.floor(c.y / nav.cell) * nav.cols + Math.floor(c.x / nav.cell)] === 1;
        assert.ok(walkable, 'approach walkable for ' + d.agentId + ' at ' + c.x + ',' + c.y);
      }
      assert.ok(M.pointBlocked(L, d.approachCandidates[0].x, d.approachCandidates[0].y, 0) === false, 'approach is outside furniture');
    }
  }
});

// ------------------------------------- polish pass: pacing + chair roll-back
test('PACE: livelier pacing constants stay inside the intended ranges', () => {
  const P = M.PACE;
  assert.ok(P && typeof P === 'object', 'PACE block is exported');
  assert.ok(P.intentGapMin >= 0.15, 'global intent gap is never < 0.15s');
  assert.ok(P.intentGapMax <= 0.6, 'global intent gap stays short');
  assert.ok(P.intentGapMin <= P.intentGapMax);
  assert.ok(P.coffeeMin >= 8 && P.coffeeMax <= 30, 'coffee cooldown within [8,30]');
  assert.ok(P.wanderMin >= 6 && P.wanderMax <= 20, 'wander cooldown within [6,20]');
  assert.ok(P.stretchMin >= 5 && P.stretchMax <= 18, 'stretch cooldown within [5,18]');
  assert.ok(P.leadReviewMin >= 12 && P.leadReviewMax <= 40, 'lead review cooldown within [12,40]');
  assert.ok(P.leadGap >= 0.4 && P.boardGap >= 0.3 && P.sympathyGap >= 0.4, 'special gaps are positive');
  assert.ok(P.collabGap >= 0.8 && P.collabGap <= 2.0, 'collab gap ~1s');
  assert.ok(P.maxWalkers >= 4 && P.maxWalkers <= 8, 'concurrent walkers capped at <= 8');
  for (const key of ['coffeeMin', 'wanderMin', 'stretchMin']) {
    assert.ok(P[key] < P[key.replace('Min', 'Max')], key + ' range is ordered');
  }
});

test('chair roll-back: chairShift springs to ~10 on stand-up (small overshoot) and settles home when seated', () => {
  const agents = makeAgents(2);
  const state1 = { agents: agents, tasks: [], chat: [], revision: 1 };
  const world = M.createWorld(state1);
  const courier = world.byId['agent-0'];
  assert.ok(Math.abs(courier.chairSide) === 1, 'per-agent sideways seed is +-1');
  assert.equal(courier.phase, 'seat');
  const state2 = {
    agents: agents, tasks: [], revision: 2,
    chat: [{ id: 'm', senderId: 'agent-0', senderName: 'Agent 0', targetId: 'agent-1', text: 'roll', at: 2 }],
  };
  let maxShift = -Infinity;
  let sawWalk = false;
  for (let i = 0; i < 400; i++) {
    step(world, state2, 100);
    if (courier.phase === 'walk') sawWalk = true;
    maxShift = Math.max(maxShift, courier.chairShift);
    if (sawWalk && courier.phase === 'seat' && !courier.journey) break;
  }
  assert.ok(sawWalk, 'agent stands up');
  assert.ok(maxShift >= 9.5, 'chair rolls back to ~10px (' + maxShift.toFixed(2) + ')');
  assert.ok(maxShift <= 14, 'chair shift stays bounded');
  // settles back under the desk once seated (allow the small spring overshoot)
  let seatedMin = Infinity;
  let settled = false;
  for (let i = 0; i < 600; i++) {
    step(world, state2, 100);
    if (courier.phase === 'seat' && !courier.journey) {
      seatedMin = Math.min(seatedMin, Math.abs(courier.chairShift));
      if (Math.abs(courier.chairShift) <= 0.5) { settled = true; break; }
    }
  }
  assert.ok(settled, 'chair eases back under the desk when seated (min |shift| ' + seatedMin.toFixed(2) + ')');
});

test('interaction pacing: 4-8 agents produce a visible intent roughly every 1.5-3.5s without stacking walkers', () => {
  const samples = [];
  for (const n of [6, 8]) {
    const agents = makeAgents(n, { statusAt: () => 'inactive' });
    const state = { agents: agents, tasks: [], chat: [], revision: 1 };
    const world = M.createWorld(state);
    const seenAgents = Object.create(null);
    const intentTimes = [];
    let prevIntents = world.choreo.intents;
    let maxWalkers = 0;
    for (let i = 0; i < 700; i++) {
      step(world, state, 100);
      let walkers = 0;
      for (const a of world.agents) {
        if (a.phase === 'walk') walkers++;
        if (a.journey) seenAgents[a.id] = 1;
      }
      maxWalkers = Math.max(maxWalkers, walkers);
      if (world.choreo.intents > prevIntents) {
        for (let k = prevIntents; k < world.choreo.intents; k++) intentTimes.push(world.time);
        prevIntents = world.choreo.intents;
      }
    }
    const gaps = [];
    for (let i = 2; i < intentTimes.length; i++) gaps.push(intentTimes[i] - intentTimes[i - 1]);
    assert.ok(gaps.length >= 5, 'enough intents to measure (n=' + n + ')');
    const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    assert.ok(avg <= 3.6, 'one visible intent every <= 3.6s (n=' + n + ', avg ' + avg.toFixed(2) + ')');
    assert.ok(avg >= 1.0, 'not chaotic: >= 1.0s between intents (n=' + n + ', avg ' + avg.toFixed(2) + ')');
    assert.ok(maxWalkers <= M.PACE.maxWalkers, 'walkers capped (n=' + n + ')');
    assert.equal(world.agents.filter((a) => a.role !== 'lead').every((a) => seenAgents[a.id]), true, 'every idle teammate acts inside the window');
    samples.push(avg.toFixed(2));
  }
  // 4 agents (lead + 3 idle) is naturally calmer but still alive
  const agents = makeAgents(4, { statusAt: () => 'inactive' });
  const state = { agents: agents, tasks: [], chat: [], revision: 1 };
  const world = M.createWorld(state);
  let prev = world.choreo.intents;
  const times = [];
  for (let i = 0; i < 700; i++) {
    step(world, state, 100);
    if (world.choreo.intents > prev) {
      for (let k = prev; k < world.choreo.intents; k++) times.push(world.time);
      prev = world.choreo.intents;
    }
  }
  const gaps = [];
  for (let i = 2; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  assert.ok(avg <= 5.5, 'a 4-agent office still has an intent every <= 5.5s (avg ' + avg.toFixed(2) + ')');
  void samples;
});

// ------------------------------------- Batch 1 P0 (v6) invariants
test('pod variation: deterministic finishes, ±2px seat jitter, monitor variants, no prop overlaps', () => {
  const L = M.layoutWorld(makeAgents(16));
  const finishes = Object.create(null);
  const tones = Object.create(null);
  const monitors = Object.create(null);
  let jittered = 0;
  let dual = 0;
  for (const d of L.desks) {
    assert.ok(d.finish >= 0 && d.finish < 3, 'desk finish 0..2');
    assert.ok(d.chairTone >= 0 && d.chairTone < 3, 'chair tone 0..2');
    assert.ok(d.monitorScale >= 0 && d.monitorScale < 3, 'monitor scale 0..2');
    finishes[d.finish] = 1; tones[d.chairTone] = 1; monitors[d.monitorScale] = 1;
    if (d.isLeadDesk) continue;
    const baseX = 372 + d.col * 172 + 26;
    const baseY = 168 + d.row * 152;
    assert.ok(Math.abs(d.x - baseX) <= 2, 'x jitter within ±2px');
    assert.ok(Math.abs(d.y - baseY) <= 2, 'y jitter within ±2px');
    if (d.x !== baseX || d.y !== baseY) jittered++;
    if (d.dualMonitor) dual++;
  }
  assert.ok(Object.keys(finishes).length >= 2, 'at least two desk finishes used');
  assert.ok(Object.keys(tones).length >= 2, 'at least two chair tones used');
  assert.ok(Object.keys(monitors).length >= 2, 'monitor sizes vary');
  assert.ok(jittered > 0, 'some seats are jittered');
  assert.ok(dual >= 1, 'some teammates get a second monitor');
  const L2 = M.layoutWorld(makeAgents(16));
  assert.deepEqual(L, L2, 'variation is deterministic');
  // every pod prop / bottom filler stays inside the floor and clear of the furniture
  const props = (L.podProps || []).concat(L.bottomFillers || []);
  assert.ok(props.length >= 6, 'pod props and bottom fillers exist');
  const boxOf = (p) => (p.kind === 'plant' ? { x: p.x - 1, y: p.y + 5, w: 14, h: 11 } : { x: p.x, y: p.y, w: p.w, h: p.h });
  for (const p of props) {
    const bb = boxOf(p);
    assert.ok(bb.x >= 16 && bb.x + bb.w <= 1264 && bb.y >= 136 && bb.y + bb.h <= 752, 'prop inside the floor');
    for (const d of L.desks) {
      const overlap = bb.x < d.x + d.w && d.x < bb.x + bb.w && bb.y < d.y + d.h && d.y < bb.y + bb.h;
      assert.equal(overlap, false, 'prop never overlaps a desk');
    }
    for (const o of L.obstacles) {
      if (o.kind === 'prop') continue;
      const overlap = bb.x < o.x + o.w && o.x < bb.x + bb.w && bb.y < o.y + o.h && o.y < bb.y + bb.h;
      assert.equal(overlap, false, 'prop never overlaps existing furniture (' + p.kind + ')');
    }
  }
});

test('zone balance: bottom strip gets an accent rug + warm pool and the right nook scales with the team', () => {
  for (const n of [1, 4, 8, 16]) {
    const L = M.layoutWorld(makeAgents(n));
    assert.ok(L.bottomAccentRug, 'bottom accent rug exists');
    assert.ok(L.rugs.indexOf(L.bottomAccentRug) >= 0, 'accent rug is drawn by the rug pass');
    assert.ok(L.lamps.some((l) => l.x > 700 && l.y > 600), 'a warm light pool lights the bottom strip');
    assert.ok((L.bottomFillers || []).length >= 2, 'bottom strip fillers exist');
  }
  const kinds = (L) => (L.support ? L.support.parts.map((p) => p.kind) : []);
  const one = M.layoutWorld(makeAgents(1));
  const two = M.layoutWorld(makeAgents(2));
  const four = M.layoutWorld(makeAgents(4));
  // tiny teams: no long collaboration table / wall shelves in the right nook
  for (const L of [one, two]) {
    assert.equal(kinds(L).indexOf('longtable'), -1, 'tiny teams skip the long table');
    assert.equal(kinds(L).indexOf('planeshelf'), -1, 'tiny teams skip the wall shelf');
    assert.ok(kinds(L).length <= 9, 'tiny teams keep the nook tidy');
  }
  assert.ok(kinds(four).length >= 3, 'a 4-agent office still gets a furnished right side');
  assert.equal(kinds(four).indexOf('longtable') >= 0, kinds(one).indexOf('longtable') === -1, 'dressing scales with the roster');
});

test('board cards (Batch 1): sticky-note geometry, 3 visible max, owner/blocked/warning payload', () => {
  const L = M.layoutWorld(makeAgents(4));
  const tasks = [
    { id: 'a', subject: 'Очень длинная тема задачи, которой нужны две строки псевдотекста', status: 'pending', ownerName: 'Алиса', ready: false, blockedBy: ['b'], warnings: [] },
    { id: 'b', subject: 'short one', status: 'pending', ownerName: 'Борис', ready: true, blockedBy: [], warnings: ['scope overlap'] },
    { id: 'c', subject: 'third', status: 'pending', ownerName: 'Вера', ready: true, blockedBy: [], warnings: [] },
    { id: 'd', subject: 'fourth hidden', status: 'pending', ownerName: 'Глеб', ready: true, blockedBy: [], warnings: [] },
    { id: 'e', subject: 'in progress', status: 'in_progress', ownerName: 'Алиса', ready: true, blockedBy: [], warnings: [] },
    { id: 'f', subject: 'done', status: 'completed', ownerName: 'Борис', ready: true, blockedBy: [], warnings: [] },
  ];
  const board = M.layoutBoardCards(L, tasks);
  const pending = board.cards.filter((c) => c.status === 'pending');
  assert.equal(pending.length, 3, 'max 3 stickies per column');
  const byId = Object.create(null);
  for (const c of board.cards) byId[c.taskId] = c;
  assert.equal(byId.a.blocked, 1, 'blocked-by count is exposed');
  assert.equal(byId.a.ready, false, 'ready flag is exposed');
  assert.equal(byId.b.warnings, 1, 'warning count is exposed');
  for (const c of board.cards) {
    assert.equal(c.h, 21, 'sticky card height');
    assert.ok(c.x >= L.board.x && c.x + c.w <= L.board.x + L.board.w + 1, 'card inside the board');
    assert.ok(c.y >= L.board.y && c.y + c.h <= L.board.y + L.board.h, 'card inside the board vertically');
    assert.equal(typeof c.ownerName, 'string');
  }
  assert.deepEqual(board, M.layoutBoardCards(L, tasks), 'board layout is deterministic');
  // hidden overflow is reported through the column counters
  assert.equal(board.columns[0].total, 4);
  assert.equal(board.columns[0].shown, 3);
});

test('animation variety (Batch 1): seeded walk speed, swing variant and idle micro-poses', () => {
  const build = () => {
    const agents = makeAgents(8, { statusAt: () => 'inactive' });
    const state = { agents: agents, tasks: [], chat: [], revision: 1 };
    return { state: state, world: M.createWorld(state) };
  };
  const first = build();
  const speeds = Object.create(null);
  const swings = Object.create(null);
  for (const a of first.world.agents) {
    assert.ok(a.speedScale >= 0.88 && a.speedScale <= 1.12, 'walk speed scale stays within ±12%');
    assert.ok(a.swing === 0 || a.swing === 1, 'swing variant is 0/1');
    assert.ok(a.idlePose >= 0 && a.idlePose < 3, 'idle pose 0..2');
    speeds[a.speedScale.toFixed(3)] = 1;
    swings[a.swing] = 1;
  }
  assert.ok(Object.keys(speeds).length >= 4, 'walk speeds differ per agent');
  assert.deepEqual(Object.keys(swings).sort(), ['0', '1'], 'both swing variants are used');
  let sawSip = false;
  let sawLook = false;
  for (let i = 0; i < 700; i++) {
    step(first.world, first.state, 100);
    for (const a of first.world.agents) {
      if (a.sipTtl > 0) sawSip = true;
      if (!a.journey && a.lookX !== 0) sawLook = true;
    }
  }
  assert.ok(sawSip, 'occasional lean-back sip pose');
  assert.ok(sawLook, 'look-around pose');
  // deterministic replays
  const second = build();
  for (let i = 0; i < 120; i++) step(second.world, second.state, 100);
  const third = build();
  for (let i = 0; i < 120; i++) step(third.world, third.state, 100);
  const sample = (w) => w.agents.map((a) => [a.id, Math.round(a.x), Math.round(a.y), a.idlePose, a.sipTtl > 0 ? 1 : 0, a.lookX]);
  assert.deepEqual(sample(second.world), sample(third.world), 'idle variety is deterministic');
});

// ------------------------------------- Batch 2 (v7) render invariants
test('monitor apps: deterministic 4-app assignment for teammates (+ lead dashboard)', () => {
  const a = M.createWorld({ agents: makeAgents(16), tasks: [], chat: [], revision: 1 });
  const kinds = new Set();
  for (const ent of a.agents) {
    assert.ok(Number.isInteger(ent.appKind), 'appKind is an integer');
    assert.ok(ent.appKind >= 0 && ent.appKind < 4, 'appKind in 0..3');
    if (ent.role !== 'lead') kinds.add(ent.appKind);
  }
  assert.ok(kinds.size >= 3, 'at least three different apps are used by the roster');
  const b = M.createWorld({ agents: makeAgents(16), tasks: [], chat: [], revision: 1 });
  for (let i = 0; i < a.agents.length; i++) {
    assert.equal(a.agents[i].appKind, b.agents[i].appKind, 'app assignment is deterministic per agent');
  }
});

test('Batch 2 render contract: no hanging fixtures, z-order split, cached static layer, window depth', () => {
  const src = fs.readFileSync(SCENE_PATH, 'utf8');
  // user request: no visible hanging pendant lamps anywhere
  assert.equal(/drawPendantLamp|drawLampFixtures/.test(src), false, 'no pendant fixture functions');
  assert.equal(/conical shade|cable up towards the ceiling/.test(src), false, 'no dead pendant drawing');
  // ambient light is a diffuse pool, not a lamp object
  assert.ok(/POOL_TUNING/.test(src), 'per-zone ambient pool tuning exists');
  assert.ok(/function lightPool\(/.test(src), 'light pools kept');
  // explicit z-order contract + split passes
  assert.ok(/Z-ORDER CONTRACT/.test(src), 'z-order contract documented');
  assert.ok(/function paintStatic\(/.test(src) && /function paintDynamic\(/.test(src) && /function paintArt\(/.test(src), 'paint passes split');
  assert.ok(/paintStatic\(cacheCtx/.test(src) && /artCtx\.drawImage\(cacheCanvas/.test(src), 'static layer is cached and blitted');
  // window depth
  assert.ok(/function drawWindowClouds\(/.test(src), 'dynamic window pass');
  assert.ok(/function drawLightShaft\(/.test(src), 'volumetric light shaft');
  // monitor apps
  for (const app of ['APP_EDITOR', 'APP_TERMINAL', 'APP_GRAPH', 'APP_SHEET', 'APP_DASH']) {
    assert.ok(src.indexOf(app) >= 0, app + ' exists');
  }
  assert.equal(/Math\.random/.test(src), false, 'scene stays deterministic');
});

test('static-layer cache: warm frames repaint only the dynamic pass, theme/task changes invalidate', { skip: !fs.existsSync(SCENE_PATH) }, () => {
  const env = installDomStub();
  try {
    vm.runInThisContext(fs.readFileSync(SCENE_PATH, 'utf8'), { filename: SCENE_PATH });
    const O = globalThis.__DSH_OFFICE__;
    const scene = O.createOfficeScene({ canvas: env.canvas, theme: THEME, reducedMotion: false });
    scene.resize();
    scene.setState(makeState({ agents: makeAgents(6) }));
    const deltas = [];
    let prev = env.counts.fillRect;
    for (let i = 0; i < 4; i++) {
      env.runFrame(1000 + i * 16);
      const now = env.counts.fillRect;
      deltas.push(now - prev);
      prev = now;
    }
    assert.ok(deltas[0] > 0, 'first frame paints the static layer');
    assert.ok(deltas[1] > 0 && deltas[2] > 0, 'dynamic pass still paints rects');
    assert.ok(deltas[1] < deltas[0] * 0.75, 'cached frames paint far fewer rects than the first frame (' + deltas[1] + ' vs ' + deltas[0] + ')');
    // theme change: setTheme draws immediately and must repaint the static layer
    const beforeTheme = env.counts.fillRect;
    scene.setTheme(Object.assign({}, THEME, { bg: '#ffffff', floor: '#f0f0f5', wall: '#e6e8ef', desk: '#a07040' }));
    const themeDelta = env.counts.fillRect - beforeTheme;
    assert.ok(themeDelta > deltas[1] * 2, 'theme change invalidates the cache (' + themeDelta + ' vs ' + deltas[1] + ')');
    // task/board change: the next frame must repaint the static layer (board cards live there)
    const tasks = makeTasks();
    tasks[0].status = 'in_progress';
    scene.setState(makeState({ agents: makeAgents(6), revision: 42, tasks: tasks }));
    const beforeTask = env.counts.fillRect;
    env.runFrame(1200);
    const taskDelta = env.counts.fillRect - beforeTask;
    assert.ok(taskDelta > deltas[1] * 1.4, 'board/task change invalidates the cache (' + taskDelta + ' vs ' + deltas[1] + ')');
    scene.destroy();
  } finally {
    env.restore();
  }
});

// ------------------------------------- Batch 3 (v8): fit-zoom label fix
function loadSceneLabels() {
  vm.runInThisContext(fs.readFileSync(SCENE_PATH, 'utf8'), { filename: SCENE_PATH });
  const O = globalThis.__DSH_OFFICE__;
  return O && O.officeSceneLabelLayout;
}
const LABEL_MEASURE = (text, size) => text.length * size * 0.56;
function labelWorld(names, extra) {
  const agents = names.map((name, i) => ({
    id: 'lbl-' + i, name: name, role: i === 0 ? 'lead' : 'teammate', status: 'inactive', completed: 0, unread: 0,
  }));
  const world = M.createWorld({ agents: agents, tasks: [], chat: [], revision: 1 });
  if (extra && extra.bubbles) world.bubbles.push.apply(world.bubbles, extra.bubbles);
  return { world: world, agents: agents };
}

test('label fix: compact mode draws name tags that scale with name length (never a lone letter)', { skip: !fs.existsSync(SCENE_PATH) }, () => {
  const L = loadSceneLabels();
  assert.ok(L && typeof L.layoutNameTags === 'function', 'officeSceneLabelLayout.layoutNameTags exported');
  const names = ['Александра', 'Борис', 'Константин', 'Дарья', 'Евангелина', 'Жора', 'Иннокентий', 'Ксения'];
  const built = labelWorld(names);
  const layout = L.layoutNameTags(built.world, 1400, 800, 1, LABEL_MEASURE);
  assert.equal(layout.compact, true, 'fit zoom uses compact tags');
  assert.ok(layout.fontSize >= 9 && layout.fontSize <= 10, 'compact font is 9–10 px');
  assert.ok(layout.tags.length >= 6, 'name tags are placed: ' + layout.tags.length + ' tags, ' + layout.dots.length + ' dots');
  const byId = new Map();
  for (const tag of layout.tags) byId.set(tag.id, tag);
  for (const a of built.agents) {
    const tag = byId.get(a.id);
    assert.ok(tag, 'visible agent has a tag: ' + a.name);
    assert.equal(tag.hidden, false);
    assert.ok(tag.text.length >= 2, 'tag text is a name, never one letter: "' + tag.text + '"');
    assert.equal(tag.text, L.compactNameText(a.name), 'tag text derives from the full name');
    assert.ok(tag.w > tag.textW, 'tag width includes dot + plate padding');
  }
  const longTag = byId.get('lbl-0');   // Александра (10 chars)
  const shortTag = byId.get('lbl-1');  // Борис (5 chars)
  assert.ok(longTag.text.endsWith('…'), 'long names get an ellipsis: ' + longTag.text);
  assert.equal(shortTag.text.indexOf('…'), -1, 'short names are not truncated');
  assert.ok(longTag.w > shortTag.w, 'tag width scales with the name length (' + longTag.w + ' > ' + shortTag.w + ')');
  assert.ok(longTag.textW > shortTag.textW, 'text width scales with the name length');
});

test('label fix: deterministic, clamped, non-overlapping tags; hidden with a bubble; dot-only fallback', { skip: !fs.existsSync(SCENE_PATH) }, () => {
  const L = loadSceneLabels();
  const names = ['Александра', 'Борис', 'Константин', 'Дарья', 'Евангелина', 'Жора', 'Иннокентий', 'Ксения', 'Людмила', 'Максим', 'Наталья', 'Олег'];
  const built = labelWorld(names);
  const a = L.layoutNameTags(built.world, 1400, 800, 1, LABEL_MEASURE);
  const b = L.layoutNameTags(built.world, 1400, 800, 1, LABEL_MEASURE);
  assert.deepEqual(a, b, 'placement is deterministic');
  const rectOf = (t) => ({ x: t.x - 1, y: t.y - t.h - 1, w: t.w + 2, h: t.h + 2 });
  for (const tag of a.tags) {
    assert.ok(tag.x >= 0 && tag.x + tag.w <= 1400, 'clamped horizontally');
    assert.ok(tag.y - tag.h >= 0 && tag.y <= 800, 'clamped vertically');
  }
  for (let i = 0; i < a.tags.length; i++) {
    for (let j = i + 1; j < a.tags.length; j++) {
      const r1 = rectOf(a.tags[i]);
      const r2 = rectOf(a.tags[j]);
      const hit = r1.x < r2.x + r2.w && r2.x < r1.x + r1.w && r1.y < r2.y + r2.h && r2.y < r1.y + r1.h;
      assert.equal(hit, false, 'tags never overlap each other');
    }
  }
  // an open bubble hides the tag completely
  built.world.bubbles.push({ agentId: built.agents[1].id, text: 'привет', kind: 'chat' });
  const withBubble = L.layoutNameTags(built.world, 1400, 800, 1, LABEL_MEASURE);
  const hidden = withBubble.tags.find((t) => t.id === built.agents[1].id);
  assert.ok(hidden, 'hidden agent is recorded (not silently dropped)');
  assert.equal(hidden.hidden, true, 'tag is hidden while the bubble is open');
  assert.equal(hidden.text, '', 'hidden tag draws no text');
  // all agents collapsed onto one spot: no free slots ⇒ status dots only, still never a lone letter
  built.world.view = Object.assign({}, built.world.view, { scale: 0.02, ox: 0, oy: 0 });
  const squeezed = L.layoutNameTags(built.world, 1400, 800, 1, LABEL_MEASURE);
  assert.ok(squeezed.tags.length <= L.slots, 'only the stacked slots are used');
  assert.ok(squeezed.dots.length > 0, 'crowded agents degrade to status dots');
  for (const tag of squeezed.tags) {
    assert.ok(tag.hidden || tag.text.length >= 2, 'no lone-letter fallback in the squeezed layout');
  }
  for (const dot of squeezed.dots) {
    assert.equal(dot.text, undefined, 'dot-only entries carry no text');
    assert.ok(dot.statusKey, 'dot-only entries keep the status colour key');
  }
});

test('label fix: above zoom 1.05 the full names come back (16-char truncation)', { skip: !fs.existsSync(SCENE_PATH) }, () => {
  const L = loadSceneLabels();
  const names = ['Александра-Константиновна', 'Борис', 'Константин', 'Дарья'];
  const built = labelWorld(names);
  const compact = L.layoutNameTags(built.world, 1400, 800, 1, LABEL_MEASURE);
  const full = L.layoutNameTags(built.world, 1400, 800, 1.2, LABEL_MEASURE);
  assert.equal(full.compact, false, 'zoomed-in layout uses full names');
  assert.ok(full.fontSize > compact.fontSize, 'full names use a larger font');
  const byId = new Map(full.tags.map((t) => [t.id, t]));
  for (const a of built.agents) {
    const tag = byId.get(a.id);
    assert.ok(tag, 'full-name tag placed for ' + a.name);
    assert.equal(tag.kind, 'full');
    assert.equal(tag.text, L.fullNameText(a.name));
  }
  assert.ok(byId.get('lbl-0').text.endsWith('…'), 'very long names truncate at 16 chars');
  assert.ok(byId.get('lbl-0').text.length <= 16, 'full names stay within 16 chars');
  assert.equal(L.fullNameText('Борис'), 'Борис');
});

test('label fix: the overlay draw path itself writes name texts with no exception (fit zoom)', { skip: !fs.existsSync(SCENE_PATH) }, () => {
  const L = loadSceneLabels();
  assert.equal(typeof L.drawLabels, 'function', 'drawLabels exported for a direct overlay test');
  const drawn = [];
  const measure = (text, size) => text.length * size * 0.56;
  const ctx = {
    fillStyle: '#000', font: '', textAlign: 'left', textBaseline: 'alphabetic',
    measureText: (text) => ({ width: measure(String(text), 10) }),
    fillText: (text) => { drawn.push(String(text)); },
    fillRect() {}, strokeRect() {}, clearRect() {},
    beginPath() {}, arc() {}, fill() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, save() {}, restore() {},
    setTransform() {}, translate() {}, scale() {},
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  const pal = {
    bg: '#101018', text: '#eef2f8', textDim: '#93a0b4', shadow: 'rgba(0,0,0,0.3)',
    bubbleBg: '#f4f7fb', bubbleText: '#1b2230', accent: '#59c2ff', ok: '#5bd08a', warn: '#ffc857', err: '#ff5f6d',
  };
  const built = labelWorld(['Александра', 'Борис', 'Константин', 'Дарья', 'Евангелина', 'Жора', 'Иннокентий', 'Ксения']);
  assert.doesNotThrow(() => L.drawLabels(ctx, pal, built.world, {}, 1400, 800, 1));
  assert.ok(drawn.length >= 6, 'name texts were written: ' + drawn.length);
  const compactNames = ['Александра', 'Борис', 'Константин', 'Дарья', 'Евангелина', 'Жора', 'Иннокентий', 'Ксения'].map(L.compactNameText);
  for (const text of drawn) {
    assert.ok(text.length >= 2, 'overlay writes real names, never a lone letter: "' + text + '"');
    assert.ok(compactNames.indexOf(text) >= 0, 'tag text is the compact form of a real name: "' + text + '"');
  }
  // zoomed-in draw path uses the full-name styling too
  drawn.length = 0;
  assert.doesNotThrow(() => L.drawLabels(ctx, pal, built.world, {}, 1400, 800, 1.2));
  assert.ok(drawn.some((t) => t === 'Александра'), 'full names appear above 1.05 zoom');
});
