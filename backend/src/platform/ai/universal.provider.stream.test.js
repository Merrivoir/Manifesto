const test = require('node:test');
const assert = require('node:assert/strict');
const UniversalAiProvider = require('./universal.provider');

test('OpenAI-compatible streaming forwards native provider deltas without manufacturing chunks', async () => {
  const provider = new UniversalAiProvider({ provider: 'openai', apiKey: 'test', modelName: 'test' });
  provider.client = {
    chat: {
      completions: {
        create: async () => (async function* nativeStream() {
          yield { choices: [{ delta: { content: 'native ' } }] };
          yield { choices: [{ delta: { content: 'stream' } }] };
        })()
      }
    }
  };
  const deltas = [];
  const result = await provider.runToolConversationStream({
    executeTool: async () => ({}),
    onEvent: async (type, data) => { if (type === 'assistant.delta') deltas.push(data.delta); }
  });
  assert.deepEqual(deltas, ['native ', 'stream']);
  assert.equal(result.text, 'native stream');
  assert.equal(result.model, 'test');
});

test('Anthropic streaming forwards text_delta events and preserves the final usage', async () => {
  const provider = Object.create(UniversalAiProvider.prototype);
  provider.config = { provider: 'anthropic', modelName: 'claude-test' };
  provider.client = { messages: { stream: () => {
    const events = (async function* () {
      yield { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } };
      yield { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'real ' } };
      yield { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Claude' } };
    })();
    events.finalMessage = async () => ({ usage: { input_tokens: 3, output_tokens: 2 } });
    return events;
  } } };
  const deltas = [];
  const result = await provider.runToolConversationStream({
    executeTool: async () => ({}),
    onEvent: async (type, data) => { if (type === 'assistant.delta') deltas.push(data.delta); }
  });
  assert.deepEqual(deltas, ['real ', 'Claude']);
  assert.equal(result.text, 'real Claude');
  assert.equal(result.usage.output_tokens, 2);
});

test('Gemini streaming forwards generateContentStream chunks', async () => {
  const provider = Object.create(UniversalAiProvider.prototype);
  provider.config = { provider: 'gemini', modelName: 'gemini-test' };
  provider.client = { generateContentStream: async () => ({
    stream: (async function* () {
      yield { text: () => 'real ' };
      yield { text: () => 'Gemini' };
    })(),
    response: Promise.resolve({
      candidates: [{ content: { role: 'model', parts: [{ text: 'real Gemini' }] } }],
      usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 2, totalTokenCount: 5 }
    })
  }) };
  const deltas = [];
  const result = await provider.runToolConversationStream({
    executeTool: async () => ({}),
    onEvent: async (type, data) => { if (type === 'assistant.delta') deltas.push(data.delta); }
  });
  assert.deepEqual(deltas, ['real ', 'Gemini']);
  assert.equal(result.text, 'real Gemini');
  assert.equal(result.usage.totalTokenCount, 5);
});

test('DeepSeek Seller Assistant streaming explicitly disables thinking', async () => {
  const provider = Object.create(UniversalAiProvider.prototype);
  provider.config = { provider: 'deepseek', modelName: 'deepseek-flash', thinkingMode: 'disabled' };
  let request;
  provider.client = { chat: { completions: { create: async (payload) => {
    request = payload;
    return (async function* () { yield { choices: [{ delta: { content: 'OK' } }] }; })();
  } } } };
  await provider.runToolConversationStream({ executeTool: async () => ({}) });
  assert.deepEqual(request.thinking, { type: 'disabled' });
  assert.equal(request.stream, true);
});
