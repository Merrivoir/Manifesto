const test = require('node:test');
const assert = require('node:assert/strict');
const UniversalAiProvider = require('./universal.provider');

const neutralTool = {
  name: 'get_order',
  description: 'Get an order',
  strict: true,
  parameters: {
    type: 'object',
    properties: {
      orderNumber: { type: 'string' },
      note: { type: ['string', 'null'] }
    },
    required: ['orderNumber', 'note'],
    additionalProperties: false
  }
};

function makeProvider(provider, client) {
  const instance = Object.create(UniversalAiProvider.prototype);
  instance.config = { provider, modelName: `${provider}-test` };
  instance.client = client;
  return instance;
}

test('adapts neutral tools to OpenAI-compatible chat completions', async () => {
  const requests = [];
  const client = { chat: { completions: { async create(payload) {
    requests.push(payload);
    if (requests.length === 1) {
      return { choices: [{ message: {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'get_order', arguments: '{"orderNumber":"CN-1","note":null}' } }]
      } }] };
    }
    return { choices: [{ message: { role: 'assistant', content: 'Order found' } }] };
  } } } };
  const provider = makeProvider('openai', client);
  const calls = [];

  const result = await provider.runToolConversation({
    systemPrompt: 'system',
    messages: [{ role: 'user', content: 'find it' }],
    tools: [neutralTool],
    forcedToolName: 'get_order',
    executeTool: async (call) => { calls.push(call); return { ok: true }; }
  });

  assert.equal(result.text, 'Order found');
  assert.equal(requests[0].tools[0].function.name, 'get_order');
  assert.equal(requests[0].tools[0].function.strict, true);
  assert.deepEqual(requests[0].tool_choice, { type: 'function', function: { name: 'get_order' } });
  assert.equal(requests[1].tool_choice, 'auto');
  assert.equal(requests[1].messages.at(-1).role, 'tool');
  assert.equal(calls[0].arguments.orderNumber, 'CN-1');
});

test('adapts neutral tools to Anthropic tool_use/tool_result blocks', async () => {
  const requests = [];
  const client = { messages: { async create(payload) {
    requests.push(payload);
    if (requests.length === 1) {
      return { content: [{ type: 'tool_use', id: 'tool-1', name: 'get_order', input: { orderNumber: 'CN-1', note: null } }] };
    }
    return { content: [{ type: 'text', text: 'Order found' }] };
  } } };
  const provider = makeProvider('anthropic', client);

  const result = await provider.runToolConversation({
    systemPrompt: 'system',
    messages: [{ role: 'user', content: 'find it' }],
    tools: [neutralTool],
    forcedToolName: 'get_order',
    executeTool: async () => ({ ok: true })
  });

  assert.equal(result.text, 'Order found');
  assert.equal(requests[0].tools[0].input_schema.type, 'object');
  assert.deepEqual(requests[0].tool_choice, { type: 'tool', name: 'get_order' });
  assert.equal(requests[1].tool_choice, undefined);
  assert.equal(requests[1].messages.at(-1).content[0].type, 'tool_result');
});

test('adapts nullable neutral schemas and calls to Gemini format', async () => {
  const requests = [];
  const client = { async generateContent(payload) {
    requests.push(payload);
    if (requests.length === 1) {
      return { response: {
        candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'get_order', args: { orderNumber: 'CN-1' } } }] } }],
        text: () => ''
      } };
    }
    return { response: {
      candidates: [{ content: { role: 'model', parts: [{ text: 'Order found' }] } }],
      text: () => 'Order found'
    } };
  } };
  const provider = makeProvider('gemini', client);

  const result = await provider.runToolConversation({
    systemPrompt: 'system',
    messages: [{ role: 'user', content: 'find it' }],
    tools: [neutralTool],
    forcedToolName: 'get_order',
    executeTool: async () => ({ ok: true })
  });

  const declaration = requests[0].tools[0].functionDeclarations[0];
  assert.equal(result.text, 'Order found');
  assert.deepEqual(declaration.parameters.required, ['orderNumber']);
  assert.equal(declaration.parameters.properties.note.type, 'string');
  assert.deepEqual(requests[0].toolConfig, {
    functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['get_order'] }
  });
  assert.equal(requests[1].toolConfig, undefined);
  assert.equal(requests[1].contents.at(-1).role, 'function');
});

test('Gemini forced-tool fallback executes when ANY returns no function call', async () => {
  const requests = [];
  const executed = [];
  const client = { async generateContent(payload) {
    requests.push(payload);
    if (requests.length === 1) return { response: {
      candidates: [{ content: { role: 'model', parts: [{ text: 'I cannot call it' }] } }],
      text: () => 'I cannot call it'
    } };
    return { response: {
      candidates: [{ content: { role: 'model', parts: [{ text: 'Image results ready' }] } }],
      text: () => 'Image results ready'
    } };
  } };
  const provider = makeProvider('gemini', client);

  const result = await provider.runToolConversation({
    systemPrompt: 'system', messages: [{ role: 'user', content: 'image' }],
    tools: [neutralTool], forcedToolName: 'get_order',
    forcedToolArguments: { orderNumber: 'IMAGE-1' },
    executeTool: async (call) => { executed.push(call); return { ok: true }; }
  });

  assert.equal(result.text, 'Image results ready');
  assert.equal(executed.length, 1);
  assert.equal(executed[0].name, 'get_order');
  assert.deepEqual(executed[0].arguments, { orderNumber: 'IMAGE-1' });
  assert.equal(requests[1].contents.at(-1).role, 'function');
});
