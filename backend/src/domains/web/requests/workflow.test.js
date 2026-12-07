const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ITEM_STATUS,
  AI_RETRYABLE_ITEM_STATUSES
} = require('./workflow.constants');
const { distributeTotal, distributeIntegerTotal } = require('./distribute-total');
const { createItemUpdatedPayload } = require('./item-events');
const { canAccessRequest } = require('./request-access.service');

test('only NEW and AI_ERROR items are retryable by the AI batch', () => {
  assert.deepEqual(AI_RETRYABLE_ITEM_STATUSES, [ITEM_STATUS.NEW, ITEM_STATUS.AI_ERROR]);
  assert.equal(AI_RETRYABLE_ITEM_STATUSES.includes(ITEM_STATUS.AI_PROCESSED), false);
  assert.equal(AI_RETRYABLE_ITEM_STATUSES.includes(ITEM_STATUS.AI_LINKED), false);
  assert.equal(AI_RETRYABLE_ITEM_STATUSES.includes(ITEM_STATUS.REVIEWED), false);
  assert.equal(AI_RETRYABLE_ITEM_STATUSES.includes(ITEM_STATUS.VERIFIED), false);
});

test('AI split distribution is deterministic and preserves totals', () => {
  const weights = distributeTotal(10, 3, 3);
  const quantities = distributeTotal(7, 3, 3);
  const seats = distributeIntegerTotal(5, 3);

  assert.deepEqual(weights, [3.333, 3.333, 3.334]);
  assert.deepEqual(quantities, [2.333, 2.333, 2.334]);
  assert.deepEqual(seats, [2, 2, 1]);
  assert.equal(weights.reduce((sum, value) => sum + value, 0), 10);
  assert.equal(quantities.reduce((sum, value) => sum + value, 0), 7);
  assert.equal(seats.reduce((sum, value) => sum + value, 0), 5);
});

test('item update event has one canonical payload shape', () => {
  const historyEntry = { id: 5, type: 'AI_ANALYSIS' };
  assert.deepEqual(createItemUpdatedPayload({
    itemId: 10,
    updatedFields: { status: ITEM_STATUS.AI_PROCESSED },
    historyEntries: [historyEntry],
    progress: { current: 1, total: 2 }
  }), {
    itemId: 10,
    updatedFields: { status: ITEM_STATUS.AI_PROCESSED },
    historyEntries: [historyEntry],
    progress: { current: 1, total: 2 }
  });
});

test('AI operations respect request ownership and assignment', () => {
  const request = { authorId: 1, clientId: 2, workerId: 3 };
  assert.equal(canAccessRequest({ id: 99, role: 'MANAGER' }, request), true);
  assert.equal(canAccessRequest({ id: 3, role: 'WORKER' }, request), true);
  assert.equal(canAccessRequest({ id: 4, role: 'WORKER' }, request), false);
  assert.equal(canAccessRequest({ id: 2, role: 'CLIENT' }, request), true);
  assert.equal(canAccessRequest({ id: 5, role: 'CLIENT' }, request), false);
});
