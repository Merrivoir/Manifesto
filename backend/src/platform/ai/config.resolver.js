function getProviderByModel(modelName) {
  const model = String(modelName || '').toLowerCase();
  if (model.includes('gemini')) return 'gemini';
  if (model.includes('claude')) return 'anthropic';
  if (model.includes('deepseek')) return 'deepseek';
  if (model.includes('qwen')) return 'qwen';
  if (model.includes('mistral')) return 'mistral';
  return 'openai';
}

const SYSTEM_STEPS = {
  MARKET_SEARCH_AGENT: {
    model: 'MARKET_SEARCH_AGENT_MODEL',
    prompt: 'MARKET_SEARCH_AGENT_SYSTEM_PROMPT',
  },
  MARKET_SEARCH_TRANSLATION: {
    model: 'MARKET_SEARCH_TRANSLATION_MODEL',
    prompt: 'MARKET_SEARCH_TRANSLATION_PROMPT',
    defaultModel: 'deepseek-flash',
    thinkingMode: 'disabled',
  },
  MARKET_PRODUCT_TRANSLATION: {
    model: 'MARKET_PRODUCT_TRANSLATION_MODEL',
    prompt: 'MARKET_PRODUCT_TRANSLATION_PROMPT',
    thinkingMode: 'disabled',
  },
  MARKET_INCIDENT_SUMMARY: {
    model: 'MARKET_INCIDENT_SUMMARY_MODEL',
    prompt: 'MARKET_INCIDENT_SUMMARY_PROMPT',
  },
  LANDED_COST_GUIDANCE: {
    model: 'LANDED_COST_GUIDANCE_MODEL',
    prompt: 'LANDED_COST_GUIDANCE_PROMPT',
  },
  SELLER_AGENT: {
    model: 'SELLER_AGENT_MODEL',
    prompt: 'SELLER_AGENT_SYSTEM_PROMPT',
    thinkingMode: 'disabled',
  },
  SUPPLIER_KEYWORD_NORMALIZATION: {
    model: 'SUPPLIER_KEYWORD_NORMALIZATION_MODEL',
    prompt: 'SUPPLIER_KEYWORD_NORMALIZATION_PROMPT',
    defaultModel: 'deepseek-flash',
    thinkingMode: 'disabled',
  },
  SINGLE_SUPERVISOR: {
    model: 'SINGLE_SUPERVISOR_MODEL',
    prompt: 'SINGLE_SUPERVISOR_SYSTEM_PROMPT',
    defaultModel: 'deepseek-flash',
    thinkingMode: 'disabled',
    thinkingModeEnv: 'SINGLE_SUPERVISOR_THINKING_MODE',
  },
  OPPORTUNITY_BRIEF_EXTRACTION: {
    model: 'OPPORTUNITY_BRIEF_EXTRACTION_MODEL',
    prompt: 'OPPORTUNITY_BRIEF_EXTRACTION_PROMPT',
    thinkingMode: 'disabled',
  },
  EPP_CHAT_ORCHESTRATOR: {
    model: 'EPP_CHAT_AI_MODEL',
    prompt: 'EPP_CHAT_AI_SYSTEM_PROMPT',
  },
  TNVED_RESEARCH: {
    model: 'TNVED_RESEARCH_MODEL',
    prompt: 'TNVED_RESEARCH_SYSTEM_PROMPT',
  },
};

async function getSystemAiConfig(step) {
  const definition = SYSTEM_STEPS[step] || {};
  const model = process.env[definition.model]
    || definition.defaultModel
    || process.env.DEFAULT_AI_MODEL
    || 'gemini-2.5-flash';
  const prompt = process.env[definition.prompt] || '';
  const provider = getProviderByModel(model);
  const apiKey = process.env[`${provider.toUpperCase()}_API_KEY`];

  if (!apiKey) {
    throw Object.assign(new Error(`API key for provider ${provider} is not configured.`), {
      code: 'AI_PROVIDER_NOT_CONFIGURED',
      provider,
      model,
    });
  }
  return {
    provider,
    apiKey,
    model,
    prompt,
    thinkingMode: definition.thinkingModeEnv
      ? process.env[definition.thinkingModeEnv] || definition.thinkingMode
      : definition.thinkingMode,
    gatewayUrl: process.env.AI_GATEWAY_URL,
  };
}

// Compatibility signature for CRM services; userId is intentionally ignored.
async function getAiConfig(userId, step) {
  return getSystemAiConfig(step);
}

module.exports = { getAiConfig, getSystemAiConfig, getProviderByModel };
