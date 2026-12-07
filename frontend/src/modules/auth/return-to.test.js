import test from 'node:test';
import assert from 'node:assert/strict';
import { safeReturnTo } from './return-to.js';

test('safeReturnTo accepts only local application paths', () => {
  assert.equal(safeReturnTo('/chat/'), '/chat/');
  assert.equal(safeReturnTo('/chat/?source=login'), '/chat/?source=login');
  assert.equal(safeReturnTo('https://evil.example/chat'), null);
  assert.equal(safeReturnTo('//evil.example/chat'), null);
  assert.equal(safeReturnTo('/\\evil.example/chat'), null);
});
