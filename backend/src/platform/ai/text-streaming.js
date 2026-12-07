function openAiPayload(provider, systemPrompt, userQuery, requireJson) {
  const deepSeekThinking = provider.config.provider === 'deepseek'
    && provider.config.thinkingMode !== 'disabled';
  const reasoning = /^(o1|o3|o4|gpt-5-nano)/.test(provider.config.modelName) || deepSeekThinking;
  return {
    model: provider.config.modelName,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userQuery },
    ],
    stream: true,
    ...(['openai', 'deepseek'].includes(provider.config.provider)
      ? { stream_options: { include_usage: true } }
      : {}),
    ...(provider.config.provider === 'deepseek' && provider.config.thinkingMode
      ? { thinking: { type: provider.config.thinkingMode } }
      : {}),
    ...(requireJson && !reasoning ? { response_format: { type: 'json_object' } } : {}),
    ...(!reasoning ? { temperature: 0.2 } : {}),
  };
}

async function streamOpenAi(provider, systemPrompt, userQuery, requireJson, emit) {
  const stream = await provider.client.chat.completions.create(
    openAiPayload(provider, systemPrompt, userQuery, requireJson),
  );
  let output = '';
  for await (const chunk of stream) {
    const delta = String(chunk?.choices?.[0]?.delta?.content || '');
    if (!delta) continue;
    output += delta;
    await emit(delta);
  }
  return output;
}

async function streamAnthropic(provider, systemPrompt, userQuery, requireJson, emit) {
  const system = requireJson
    ? `${systemPrompt}\n\nВЕРНИ ТОЛЬКО JSON-ОБЪЕКТ. Никакого markdown.`
    : systemPrompt;
  const stream = provider.client.messages.stream({
    model: provider.config.modelName,
    system,
    messages: [{ role: 'user', content: userQuery }],
    max_tokens: 8192,
    temperature: 0.2,
  });
  let output = '';
  for await (const event of stream) {
    const delta = event?.type === 'content_block_delta' && event?.delta?.type === 'text_delta'
      ? String(event.delta.text || '') : '';
    if (!delta) continue;
    output += delta;
    await emit(delta);
  }
  return output;
}

async function streamGemini(provider, systemPrompt, userQuery, requireJson, emit) {
  const prompt = `${systemPrompt}\n\nЗАПРОС ПОЛЬЗОВАТЕЛЯ:\n${userQuery}`;
  const streamed = await provider.client.generateContentStream({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: requireJson ? { responseMimeType: 'application/json' } : {},
  });
  let output = '';
  for await (const chunk of streamed.stream) {
    const delta = String(chunk.text?.() || '');
    if (!delta) continue;
    output += delta;
    await emit(delta);
  }
  return output;
}

async function generateTextStream(provider, systemPrompt, userQuery, requireJson = false, onDelta = null) {
  const emit = typeof onDelta === 'function' ? onDelta : async () => {};
  if (['openai', 'deepseek', 'qwen', 'mistral'].includes(provider.config.provider)) {
    return streamOpenAi(provider, systemPrompt, userQuery, requireJson, emit);
  }
  if (provider.config.provider === 'anthropic') {
    return streamAnthropic(provider, systemPrompt, userQuery, requireJson, emit);
  }
  if (provider.config.provider === 'gemini') {
    return streamGemini(provider, systemPrompt, userQuery, requireJson, emit);
  }
  throw new Error(`Streaming is not implemented for provider: ${provider.config.provider}`);
}

module.exports = { generateTextStream, openAiPayload };
