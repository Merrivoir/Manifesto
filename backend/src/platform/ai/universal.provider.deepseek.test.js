const test = require('node:test');
const assert = require('node:assert/strict');
const UniversalAiProvider = require('./universal.provider');

function deepSeekProvider(client, options = {}) {
  const provider = Object.create(UniversalAiProvider.prototype);
  provider.config = {
    provider: 'deepseek',
    modelName: 'deepseek-flash',
    thinkingMode: 'disabled',
    ...options
  };
  provider.client = client;
  return provider;
}

test('DeepSeek translation uses non-thinking JSON chat completion', async () => {
  let request;
  const provider = deepSeekProvider({ chat: { completions: {
    async create(payload) {
      request = payload;
      return { choices: [{ message: { content: '{"items":[]}' } }] };
    }
  } } });

  const result = await provider.generateText('Translate', '{"items":[]}', true);
  assert.equal(result, '{"items":[]}');
  assert.equal(request.model, 'deepseek-flash');
  assert.deepEqual(request.thinking, { type: 'disabled' });
  assert.deepEqual(request.response_format, { type: 'json_object' });
  assert.equal(request.temperature, 0.2);
});

test('DeepSeek errors preserve safe provider diagnostics and their own label', async () => {
  const upstream = Object.assign(new Error('Authentication failed'), {
    code: 'invalid_api_key',
    status: 401
  });
  const provider = deepSeekProvider({ chat: { completions: {
    async create() { throw upstream; }
  } } });

  await assert.rejects(
    () => provider.generateText('Translate', '{}', true),
    (error) => {
      assert.match(error.message, /^DeepSeek Text Error:/);
      assert.equal(error.provider, 'deepseek');
      assert.equal(error.model, 'deepseek-flash');
      assert.equal(error.status, 401);
      assert.equal(error.code, 'invalid_api_key');
      return true;
    }
  );
});

test('withConfig overrides thinkingMode for one call without mutating the source', async () => {
  const requests = [];
  const provider = deepSeekProvider({ chat: { completions: {
    async create(payload) {
      requests.push(payload);
      return { choices: [{ message: { content: 'synthesis text' } }] };
    }
  } } });

  // Обычный decision-вызов остаётся в надёжном JSON-режиме без thinking.
  const decision = await provider.generateText('System', '{}', true);
  assert.equal(decision, 'synthesis text');
  assert.deepEqual(requests[0].thinking, { type: 'disabled' });
  assert.deepEqual(requests[0].response_format, { type: 'json_object' });
  assert.equal(requests[0].temperature, 0.2);

  // Синтез-проход: per-call thinking enabled, свободный текст без response_format.
  const synthesis = provider.withConfig({ thinkingMode: 'enabled' });
  assert.notEqual(synthesis, provider);
  const text = await synthesis.generateText('System', 'question', false);
  assert.equal(text, 'synthesis text');
  assert.deepEqual(requests[1].thinking, { type: 'enabled' });
  assert.equal(requests[1].response_format, undefined);
  assert.equal(requests[1].temperature, undefined);

  // Исходный инстанс не изменился и продолжает использовать JSON-режим.
  assert.equal(provider.config.thinkingMode, 'disabled');
  await provider.generateText('System', '{}', true);
  assert.deepEqual(requests[2].response_format, { type: 'json_object' });
  assert.deepEqual(requests[2].thinking, { type: 'disabled' });
});
