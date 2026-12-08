/**
 * `agentOffice` — host-side session projection.
 *
 * Agent Teams keeps its chat in the Lead session log (`team/message/queued`
 * events: sender, target, content blocks). The stock `agentTeam` wire view
 * deliberately carries roster and task board only, so the browser cannot see
 * the conversation. This unit folds those events into a compact chat view that
 * the Web client receives with every other projection:
 *
 *   state.projectionsBySession[leadSessionId].values.agentOffice
 *
 * The unit is pure, synchronous, and allocation-light: unrelated events return
 * the same state reference so the projection registry performs no view work.
 */

/** Projection key exposed to the browser. */
export const OFFICE_PROJECTION_KEY = 'agentOffice';
/** How many trailing chat messages the wire view retains. */
export const MAX_OFFICE_MESSAGES = 100;
/** Hard cap for one flattened message text. */
export const MAX_MESSAGE_TEXT = 1500;
/** Agent Teams event payload version this unit understands. */
export const TEAM_PAYLOAD_VERSION = 2;

/**
 * Minimal `StandardSchemaV1`-shaped validator. The projection registry only
 * calls `parse`, so a pass-through keeps this host half dependency-free (the
 * package must not import zod from an arbitrary profile layout).
 */
const passthroughSchema = {
  parse(value) {
    return value;
  },
};

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clampText(text) {
  const normalized = typeof text === 'string' ? text.trim() : '';
  if (normalized.length <= MAX_MESSAGE_TEXT) return normalized;
  return `${normalized.slice(0, MAX_MESSAGE_TEXT - 1)}…`;
}

/**
 * Flatten the text-bearing content blocks of one team message.
 * Tool-call-only and image-only messages still produce a stable placeholder so
 * the office never displays an empty bubble.
 * @param content - message content blocks from the event payload.
 * @returns readable text, or an empty string when nothing can be rendered.
 */
export function textFromContentBlocks(content) {
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const block of content) {
    if (!isRecord(block)) continue;
    if (block.type === 'text' && typeof block.text === 'string') {
      const text = block.text.trim();
      if (text !== '') parts.push(text);
    }
  }
  return clampText(parts.join('\n\n'));
}

/**
 * Convert one committed session event into an office chat row.
 * @param event - committed session event `{ type, seq, time, data }`.
 * @returns the normalized message, or undefined for unrelated/malformed events.
 */
export function officeMessageFromEvent(event) {
  if (!isRecord(event) || event.type !== 'team/message/queued') return undefined;
  const data = event.data;
  if (!isRecord(data) || data.version !== TEAM_PAYLOAD_VERSION) return undefined;
  const message = data.message;
  if (!isRecord(message)) return undefined;
  if (typeof message.id !== 'string' || message.id === '') return undefined;
  if (typeof message.senderId !== 'string' || message.senderId === '') return undefined;
  if (typeof message.targetId !== 'string' || message.targetId === '') return undefined;
  const senderName = typeof message.senderName === 'string' && message.senderName !== ''
    ? message.senderName
    : message.senderId;
  const text = textFromContentBlocks(message.content);
  if (text === '') return undefined;
  const at = Number.isSafeInteger(event.seq) ? event.seq : (Number.isFinite(event.time) ? event.time : 0);
  return {
    id: message.id,
    senderId: message.senderId,
    senderName,
    targetId: message.targetId,
    text,
    at,
  };
}

/**
 * Fold one committed event into the office state.
 * @param state - current office state.
 * @param event - committed session event.
 * @returns the same state reference when the event is unrelated.
 */
export function applyOfficeEvent(state, event) {
  const message = officeMessageFromEvent(event);
  if (message === undefined) return state;
  const messages = state.messages.length >= MAX_OFFICE_MESSAGES
    ? [...state.messages.slice(state.messages.length - MAX_OFFICE_MESSAGES + 1), message]
    : [...state.messages, message];
  const dropped = state.dropped + (state.messages.length >= MAX_OFFICE_MESSAGES ? 1 : 0);
  return { ...state, messages, dropped };
}

/**
 * Build the client-visible chat view. Returning a fresh object on every state
 * change is what makes the registry publish; unrelated events never reach here
 * because `applyOfficeEvent` preserves the state reference.
 * @param state - current office state.
 * @returns wire view sent to the browser.
 */
export function officeStateView(state) {
  return {
    messages: state.messages,
    dropped: state.dropped,
  };
}

/**
 * Create the projection definition registered by the host plugin.
 * @param options - optional bounds overrides (tests use them).
 * @returns projection definition for `ctx.sessionProjections.register`.
 */
export function createOfficeProjectionDefinition(options = {}) {
  const maxMessages = Number.isSafeInteger(options.maxMessages) && options.maxMessages > 0
    ? options.maxMessages
    : MAX_OFFICE_MESSAGES;
  return {
    key: OFFICE_PROJECTION_KEY,
    stateVersion: 1,
    stateSchema: passthroughSchema,
    init: () => ({ messages: [], dropped: 0 }),
    apply: (state, event) => {
      const message = officeMessageFromEvent(event);
      if (message === undefined) return state;
      if (state.messages.length >= maxMessages) {
        return {
          ...state,
          messages: [...state.messages.slice(state.messages.length - maxMessages + 1), message],
          dropped: state.dropped + 1,
        };
      }
      return { ...state, messages: [...state.messages, message], dropped: state.dropped };
    },
    wire: {
      viewSchema: passthroughSchema,
      view: officeStateView,
    },
  };
}
