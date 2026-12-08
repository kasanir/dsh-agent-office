import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MAX_OFFICE_MESSAGES,
  MAX_MESSAGE_TEXT,
  applyOfficeEvent,
  createOfficeProjectionDefinition,
  officeMessageFromEvent,
  officeStateView,
  textFromContentBlocks,
} from '../src/host-projection.js';

function teamMessageEvent(overrides = {}, messageOverrides = {}) {
  return {
    type: 'team/message/queued',
    seq: 7,
    time: 1000,
    data: {
      version: 2,
      teamId: 'lead-session',
      message: {
        id: 'msg-1',
        senderId: 'sess-a',
        senderName: 'alpha',
        targetId: 'lead-session',
        content: [{ type: 'text', text: 'Deploy is green' }],
        ...messageOverrides,
      },
      ...overrides,
    },
  };
}

const emptyState = () => ({ messages: [], dropped: 0 });

test('extracts text blocks and ignores reasoning/image blocks', () => {
  assert.equal(textFromContentBlocks([
    { type: 'text', text: '  first  ' },
    { type: 'reasoning', text: 'hidden' },
    { type: 'image', attachment: {} },
    { type: 'text', text: 'second' },
  ]), 'first\n\nsecond');
  assert.equal(textFromContentBlocks(undefined), '');
  assert.equal(textFromContentBlocks([{ type: 'text', text: '   ' }]), '');
});

test('clamps very long message text', () => {
  const long = 'x'.repeat(MAX_MESSAGE_TEXT + 200);
  const clamped = textFromContentBlocks([{ type: 'text', text: long }]);
  assert.equal(clamped.length, MAX_MESSAGE_TEXT);
  assert.ok(clamped.endsWith('…'));
});

test('normalizes one queued event', () => {
  const message = officeMessageFromEvent(teamMessageEvent());
  assert.deepEqual(message, {
    id: 'msg-1',
    senderId: 'sess-a',
    senderName: 'alpha',
    targetId: 'lead-session',
    text: 'Deploy is green',
    at: 7,
  });
});

test('ignores unrelated, malformed, and foreign-version events', () => {
  assert.equal(officeMessageFromEvent({ type: 'team/task', seq: 1, data: {} }), undefined);
  assert.equal(officeMessageFromEvent({ type: 'team/message/queued', seq: 1, data: { version: 3, message: {} } }), undefined);
  assert.equal(officeMessageFromEvent({ type: 'team/message/queued', seq: 1, data: { version: 2, message: { id: '' } } }), undefined);
  assert.equal(officeMessageFromEvent(teamMessageEvent({}, { content: [] })), undefined);
  assert.equal(officeMessageFromEvent(null), undefined);
});

test('apply folds messages and preserves the reference for unrelated events', () => {
  const state = emptyState();
  assert.equal(applyOfficeEvent(state, { type: 'team/task', seq: 2, data: {} }), state);
  const next = applyOfficeEvent(state, teamMessageEvent());
  assert.notEqual(next, state);
  assert.equal(next.messages.length, 1);
  assert.deepEqual(state.messages, []);
});

test('retains only the trailing max and counts dropped messages', () => {
  const definition = createOfficeProjectionDefinition({ maxMessages: 3 });
  let state = definition.init();
  for (let index = 0; index < 5; index += 1) {
    state = definition.apply(state, teamMessageEvent({}, { id: `msg-${index}` }));
  }
  assert.deepEqual(state.messages.map((row) => row.id), ['msg-2', 'msg-3', 'msg-4']);
  assert.equal(state.dropped, 2);
});

test('default cap is MAX_OFFICE_MESSAGES', () => {
  const definition = createOfficeProjectionDefinition();
  let state = definition.init();
  for (let index = 0; index < MAX_OFFICE_MESSAGES + 4; index += 1) {
    state = definition.apply(state, teamMessageEvent({}, { id: `msg-${index}` }));
  }
  assert.equal(state.messages.length, MAX_OFFICE_MESSAGES);
  assert.equal(state.dropped, 4);
});

test('wire view exposes the trailing chat and survives a JSON round-trip', () => {
  const definition = createOfficeProjectionDefinition();
  let state = definition.init();
  state = definition.apply(state, teamMessageEvent());
  const view = officeStateView(state);
  assert.deepEqual(view, { messages: state.messages, dropped: 0 });
  assert.deepEqual(JSON.parse(JSON.stringify(view)), view);
  assert.equal(definition.key, 'agentOffice');
  assert.equal(definition.stateVersion, 1);
  assert.equal(typeof definition.wire.viewSchema.parse, 'function');
});

test('state and view schemas tolerate checkpoints and restored values', () => {
  const definition = createOfficeProjectionDefinition();
  const checkpoint = JSON.parse(JSON.stringify(definition.init()));
  assert.deepEqual(definition.stateSchema.parse(checkpoint), { messages: [], dropped: 0 });
  assert.equal(definition.wire.viewSchema.parse({ messages: [], dropped: 0 }).dropped, 0);
});
