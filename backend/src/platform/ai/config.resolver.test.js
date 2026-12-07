const test = require('node:test');
const assert = require('node:assert/strict');
const { getSystemAiConfig } = require('./config.resolver');
const AiFactory = require('./ai.factory');

test('market query translation defaults to non-thinking DeepSeek', async () => {
  const previous = {
    model: process.env.MARKET_SEARCH_TRANSLATION_MODEL,
    key: process.env.DEEPSEEK_API_KEY,
    defaultModel: process.env.DEFAULT_AI_MODEL,
  };
  delete process.env.MARKET_SEARCH_TRANSLATION_MODEL;
  delete process.env.DEFAULT_AI_MODEL;
  process.env.DEEPSEEK_API_KEY = 'test-key';
  try {
    const config = await getSystemAiConfig('MARKET_SEARCH_TRANSLATION');
    assert.equal(config.provider, 'deepseek');
    assert.equal(config.model, 'deepseek-flash');
    assert.equal(config.thinkingMode, 'disabled');
  } finally {
    if (previous.model === undefined) delete process.env.MARKET_SEARCH_TRANSLATION_MODEL;
    else process.env.MARKET_SEARCH_TRANSLATION_MODEL = previous.model;
    if (previous.key === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previous.key;
    if (previous.defaultModel === undefined) delete process.env.DEFAULT_AI_MODEL;
    else process.env.DEFAULT_AI_MODEL = previous.defaultModel;
  }
});

test('missing model credential retains safe provider and model diagnostics', async () => {
  const previous = {
    model: process.env.MARKET_SEARCH_TRANSLATION_MODEL,
    key: process.env.DEEPSEEK_API_KEY,
  };
  process.env.MARKET_SEARCH_TRANSLATION_MODEL = 'deepseek-flash';
  delete process.env.DEEPSEEK_API_KEY;
  try {
    await assert.rejects(
      () => getSystemAiConfig('MARKET_SEARCH_TRANSLATION'),
      (error) => error.code === 'AI_PROVIDER_NOT_CONFIGURED'
        && error.provider === 'deepseek'
        && error.model === 'deepseek-flash',
    );
  } finally {
    if (previous.model === undefined) delete process.env.MARKET_SEARCH_TRANSLATION_MODEL;
    else process.env.MARKET_SEARCH_TRANSLATION_MODEL = previous.model;
    if (previous.key === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previous.key;
  }
});

test('product translation resolves DeepSeek V4 with thinking disabled', async () => {
  const previous = {
    model: process.env.MARKET_PRODUCT_TRANSLATION_MODEL,
    key: process.env.DEEPSEEK_API_KEY,
    defaultModel: process.env.DEFAULT_AI_MODEL,
    gatewayUrl: process.env.AI_GATEWAY_URL
  };
  process.env.MARKET_PRODUCT_TRANSLATION_MODEL = 'deepseek-flash';
  process.env.DEEPSEEK_API_KEY = 'test-key';
  delete process.env.DEFAULT_AI_MODEL;
  delete process.env.AI_GATEWAY_URL;
  try {
    const config = await getSystemAiConfig('MARKET_PRODUCT_TRANSLATION');
    assert.equal(config.provider, 'deepseek');
    assert.equal(config.model, 'deepseek-flash');
    assert.equal(config.apiKey, 'test-key');
    assert.equal(config.thinkingMode, 'disabled');
    const provider = AiFactory.createFromConfig(config);
    assert.equal(provider.config.baseURL, 'https://api.deepseek.com');
    assert.equal(provider.config.thinkingMode, 'disabled');
  } finally {
    if (previous.model === undefined) delete process.env.MARKET_PRODUCT_TRANSLATION_MODEL;
    else process.env.MARKET_PRODUCT_TRANSLATION_MODEL = previous.model;
    if (previous.key === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previous.key;
    if (previous.defaultModel === undefined) delete process.env.DEFAULT_AI_MODEL;
    else process.env.DEFAULT_AI_MODEL = previous.defaultModel;
    if (previous.gatewayUrl === undefined) delete process.env.AI_GATEWAY_URL;
    else process.env.AI_GATEWAY_URL = previous.gatewayUrl;
  }
});

test('single Supervisor defaults to DeepSeek and allows explicit internal thinking mode', async () => {
  const previous = {
    model: process.env.SINGLE_SUPERVISOR_MODEL,
    thinking: process.env.SINGLE_SUPERVISOR_THINKING_MODE,
    key: process.env.DEEPSEEK_API_KEY,
  };
  delete process.env.SINGLE_SUPERVISOR_MODEL;
  process.env.SINGLE_SUPERVISOR_THINKING_MODE = 'enabled';
  process.env.DEEPSEEK_API_KEY = 'test-key';
  try {
    const config = await getSystemAiConfig('SINGLE_SUPERVISOR');
    assert.equal(config.provider, 'deepseek');
    assert.equal(config.model, 'deepseek-flash');
    assert.equal(config.thinkingMode, 'enabled');
  } finally {
    if (previous.model === undefined) delete process.env.SINGLE_SUPERVISOR_MODEL;
    else process.env.SINGLE_SUPERVISOR_MODEL = previous.model;
    if (previous.thinking === undefined) delete process.env.SINGLE_SUPERVISOR_THINKING_MODE;
    else process.env.SINGLE_SUPERVISOR_THINKING_MODE = previous.thinking;
    if (previous.key === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previous.key;
  }
});

test('supplier keyword normalization has a dedicated non-thinking DeepSeek profile', async () => {
  const previous = {
    model: process.env.SUPPLIER_KEYWORD_NORMALIZATION_MODEL,
    key: process.env.DEEPSEEK_API_KEY,
  };
  delete process.env.SUPPLIER_KEYWORD_NORMALIZATION_MODEL;
  process.env.DEEPSEEK_API_KEY = 'test-key';
  try {
    const config = await getSystemAiConfig('SUPPLIER_KEYWORD_NORMALIZATION');
    assert.equal(config.provider, 'deepseek');
    assert.equal(config.model, 'deepseek-flash');
    assert.equal(config.thinkingMode, 'disabled');
  } finally {
    if (previous.model === undefined) delete process.env.SUPPLIER_KEYWORD_NORMALIZATION_MODEL;
    else process.env.SUPPLIER_KEYWORD_NORMALIZATION_MODEL = previous.model;
    if (previous.key === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = previous.key;
  }
});
