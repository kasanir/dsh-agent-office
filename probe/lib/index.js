// Probe host half — mirrors the shape Lead will use for dsh-agent-office:
//   inject: ['sessionProjections']
//   apply(ctx) -> ctx.effect(() => ctx.sessionProjections.register(definition))
//
// The definition is intentionally minimal but obeys the real unit contract
// (see research/api-notes.md Q9): key + stateVersion + stateSchema + init +
// apply + wire{viewSchema, view}.
//
// NOTE: this file is a PROBE. The real plugin keeps its projection definition
// in src/host-projection.js; only the registration shape matters here.

/** Projection key; must match the client-side read `values.agentOffice`. */
const OFFICE_KEY = 'agentOffice';

/** Keep the newest N messages in the projection state. */
const MAX_MESSAGES = 100;

/** Persisted/whole-value state of the office projection. Plain JSON only. */
function emptyOfficeState() {
  return { messages: [], dropped: 0 };
}

/** Extract the plain text of one agent-team content-block array (text blocks only). */
function textOfContentBlocks(content) {
  if (!Array.isArray(content)) return '';
  let text = '';
  for (const block of content) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      text += block.text;
    }
  }
  return text;
}

/**
 * Pure fold over committed Session events. Receives EVERY committed event of the
 * session; must return the SAME state reference for events it does not consume
 * (the registry's Object.is gate then skips all downstream view work).
 */
function applyOfficeEvent(state, event) {
  if (event === null || typeof event !== 'object' || event.type !== 'team/message/queued') return state;
  const message = event.data === null || typeof event.data !== 'object' ? undefined : event.data.message;
  if (message === null || typeof message !== 'object' || typeof message.id !== 'string') return state;
  const record = {
    id: message.id,
    senderId: String(message.senderId ?? ''),
    senderName: String(message.senderName ?? ''),
    targetId: String(message.targetId ?? ''),
    text: textOfContentBlocks(message.content).slice(0, 1500),
    at: typeof event.seq === 'number' ? event.seq : 0,
  };
  const kept = state.messages.length >= MAX_MESSAGES
    ? state.messages.slice(state.messages.length - MAX_MESSAGES + 1)
    : state.messages;
  return { messages: [...kept, record], dropped: state.dropped + (state.messages.length - kept.length) };
}

/** Build the ProjectionDefinition registered on the host. */
function createOfficeProjectionDefinition() {
  // Whole-value JSON schemas: the registry only ever calls `.parse(value)`
  // (stateSchema when restoring persisted checkpoints, viewSchema on every
  // published view). See research/api-notes.md Q9(c).
  const identitySchema = { parse: (value) => value };
  return {
    key: OFFICE_KEY,
    stateVersion: 1,
    stateSchema: identitySchema,
    init: () => emptyOfficeState(),
    apply: applyOfficeEvent,
    wire: {
      viewSchema: identitySchema,
      view: (state) => ({ messages: state.messages, dropped: state.dropped }),
    },
  };
}

/** Services the host half requires; `sessionProjections` is the projection registry. */
const inject = ['sessionProjections'];

/**
 * Host plugin body. `ctx.effect` owns the registration for the plugin's lifetime,
 * and `register()` itself returns a disposer, so teardown unloads the unit.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
function apply(ctx) {
  ctx.effect(
    () => ctx.sessionProjections.register(createOfficeProjectionDefinition()),
    'dsh-agent-office: register agentOffice projection',
  );
  // Deliberate probe breadcrumb: proves during the headless boot proof that the
  // host half actually activated (visible in the `dsh web` stderr/stdout log).
  console.log('[dsh-agent-office/probe] host half active: agentOffice projection registered');
}

export { apply, inject, OFFICE_KEY, createOfficeProjectionDefinition };
