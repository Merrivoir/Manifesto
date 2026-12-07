const prisma = require('../../../platform/database/prisma');
const defaultPrompts = require('./default.prompts');
const { getSystemAiConfig, getProviderByModel } = require('../../../platform/ai/config.resolver');

const USER_STEP_FIELDS = {
  VISION: ['modelVision', 'promptVision'],
  NORMALIZATION: ['modelNormalization', 'promptNormalization'],
  CLASSIFICATION: ['modelClassification', 'promptClassification'],
  UNIFIED_VISION_SPLIT: ['modelVision', 'promptUnifiedVision'],
  HUMANIZATION: ['modelNormalization', 'promptHumanizer'],
  TNVED_RESEARCH: ['modelClassification', null],
};

async function getAiConfig(userId, step) {
  const settings = userId
    ? await prisma.userSettings.findUnique({ where: { userId: Number(userId) } })
    : null;
  const system = await getSystemAiConfig(step);
  const [modelField, promptField] = USER_STEP_FIELDS[step] || [];
  if (!modelField && !promptField) return system;

  const model = settings?.[modelField] || system.model;
  const prompt = settings?.[promptField]?.trim() || system.prompt || defaultPrompts[step] || '';
  const provider = getProviderByModel(model);
  const apiKeys = settings?.apiKeys && typeof settings.apiKeys === 'object' ? settings.apiKeys : {};
  const apiKey = apiKeys[provider] || process.env[`${provider.toUpperCase()}_API_KEY`];
  if (!apiKey) throw new Error(`API key for provider ${provider} is not configured.`);

  return {
    provider,
    apiKey,
    model,
    prompt,
    thinkingMode: system.thinkingMode,
    gatewayUrl: settings?.gatewayURL?.trim() || process.env.AI_GATEWAY_URL,
  };
}

module.exports = { getAiConfig };
