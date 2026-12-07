const { GoogleGenerativeAI } = require("@google/generative-ai");
const OpenAI = require('openai');
const Anthropic = require('@anthropic-ai/sdk'); // 🔥 Обязательно добавь импорт
const fs = require('fs');
const path = require('path');
const BaseAiProvider = require('./base.provider');
const { generateTextStream } = require('./text-streaming');

const PROVIDER_LABELS = {
  openai: 'OpenAI',
  deepseek: 'DeepSeek',
  qwen: 'Qwen',
  mistral: 'Mistral'
};

function providerTextError(config, error) {
  const provider = String(config?.provider || 'openai').toLowerCase();
  const label = PROVIDER_LABELS[provider] || provider;
  const wrapped = new Error(`${label} Text Error: ${error?.message || 'Unknown provider error'}`);
  wrapped.code = error?.code || `AI_${provider.toUpperCase()}_TEXT_ERROR`;
  wrapped.status = Number(error?.status || error?.statusCode) || undefined;
  wrapped.provider = provider;
  wrapped.model = config?.modelName || null;
  wrapped.cause = error;
  return wrapped;
}

function mergeUsage(total = {}, next = {}) {
  const merged = { ...total };
  for (const [key, value] of Object.entries(next || {})) {
    if (Number.isFinite(Number(value))) merged[key] = Number(merged[key] || 0) + Number(value);
  }
  return merged;
}

class UniversalAiProvider extends BaseAiProvider {
  constructor(config) {
    super(config);
    this.config = config;

    if (!config.apiKey) {
      throw new Error(`API Key missing for provider: ${config.provider}`);
    }

    // --- ИНИЦИАЛИЗАЦИЯ КЛИЕНТОВ ---
    switch (this.config.provider) {
      case 'gemini':
        const genAI = new GoogleGenerativeAI(config.apiKey);
        const requestOptions = {};
        if (config.baseURL) requestOptions.baseUrl = config.baseURL;

        this.client = genAI.getGenerativeModel({ 
            model: config.modelName,
            safetySettings: config.safetySettings
        }, requestOptions);
        break;

      case 'anthropic':
        // Инициализация Claude
        this.client = new Anthropic({
          apiKey: config.apiKey,
          baseURL: config.baseURL, // Anthropic SDK поддерживает подмену baseURL из коробки
        });
        break;

      case 'openai':
      case 'deepseek':
      case 'qwen':
      case 'mistral':
        // Все эти ребята отлично работают через стандартный клиент OpenAI
        this.client = new OpenAI({
          apiKey: config.apiKey,
          baseURL: config.baseURL, 
          defaultHeaders: this.config.extraHeaders || {}
        });
        break;

      default:
        throw new Error(`Неизвестный AI провайдер: ${this.config.provider}`);
    }
  }

  // Per-call override конфигурации без мутации исходного инстанса: создаёт клон
  // с заменённым config (например, thinkingMode для отдельного синтез-прохода),
  // сохраняя общий клиент и методы. Оригинал остаётся нетронутым.
  withConfig(patch = {}) {
    const override = { ...this.config, ...patch };
    const clone = Object.create(Object.getPrototypeOf(this));
    Object.assign(clone, this);
    clone.config = override;
    return clone;
  }

  // ============================================================
  // МЕТОД 1: Просто текст (ОБНОВЛЕН: поддержка JSON и Anthropic)
  // ============================================================
  async generateText(systemPrompt, userQuery, requireJson = false) {
    // --- GEMINI ---
    if (this.config.provider === 'gemini') {
      try {
        const prompt = `${systemPrompt}\n\nЗАПРОС ПОЛЬЗОВАТЕЛЯ:\n${userQuery}`;
        const reqConfig = requireJson ? { responseMimeType: "application/json" } : {};
        
        const result = await this.client.generateContent({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: reqConfig
        });
        return result.response.text();
      } catch (e) {
        throw new Error(`Gemini Text Error: ${e.message}`);
      }
    }

    // --- ANTHROPIC ---
    if (this.config.provider === 'anthropic') {
      try {
        const finalSystemPrompt = requireJson 
          ? `${systemPrompt}\n\nВЕРНИ ТОЛЬКО JSON-ОБЪЕКТ ИЛИ МАССИВ. Никакого маркдауна.` 
          : systemPrompt;

        const response = await this.client.messages.create({
          model: this.config.modelName,
          system: finalSystemPrompt, // У Anthropic система отдельно!
          messages: [{ role: "user", content: userQuery }],
          max_tokens: 8192, // Обязательный параметр для Claude
          temperature: 0.2
        });
        
        return response.content[0].text;
      } catch (e) {
        throw new Error(`Anthropic Text Error: ${e.message}`);
      }
    }
    
    // --- OPENAI И СОВМЕСТИМЫЕ (DeepSeek, Qwen) ---
    try {
      const payload = {
        model: this.config.modelName,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userQuery }
        ]
      };

      // Если просим JSON, и это не o1/o3
      const deepSeekThinking = this.config.provider === 'deepseek'
        && this.config.thinkingMode !== 'disabled';
      const isReasoningModel = /^(o1|o3|o4|gpt-5-nano)/.test(this.config.modelName)
        || deepSeekThinking;
      if (this.config.provider === 'deepseek' && this.config.thinkingMode) {
        payload.thinking = { type: this.config.thinkingMode };
      }
      if (requireJson && !isReasoningModel) {
        payload.response_format = { type: "json_object" };
      }

      if (!isReasoningModel) {
        payload.temperature = 0.2;
      }

      const response = await this.client.chat.completions.create(payload);
      return response.choices[0].message.content;
    } catch (e) {
      throw providerTextError(this.config, e);
    }
  }

  async generateTextStream(systemPrompt, userQuery, requireJson = false, onDelta = null) {
    return generateTextStream(this, systemPrompt, userQuery, requireJson, onDelta);
  }

  // ============================================================
  // Provider-neutral multi-turn dialogue with application tools
  // ============================================================
  async runToolConversation(options = {}) {
    const payload = {
      systemPrompt: options.systemPrompt || '',
      messages: Array.isArray(options.messages) ? options.messages : [],
      tools: Array.isArray(options.tools) ? options.tools : [],
      executeTool: options.executeTool,
      maxToolRounds: Number(options.maxToolRounds || 6),
      forcedToolName: String(options.forcedToolName || '').trim() || null,
      forcedToolArguments: options.forcedToolArguments && typeof options.forcedToolArguments === 'object'
        ? options.forcedToolArguments : {}
    };

    if (typeof payload.executeTool !== 'function') {
      throw new Error('runToolConversation requires executeTool callback');
    }

    if (this.config.provider === 'gemini') return this._runGeminiToolConversation(payload);
    if (this.config.provider === 'anthropic') return this._runAnthropicToolConversation(payload);
    return this._runOpenAiToolConversation(payload);
  }

  async runToolConversationStream(options = {}) {
    const emit = typeof options.onEvent === 'function' ? options.onEvent : async () => {};
    const payload = {
      systemPrompt: options.systemPrompt || '',
      messages: Array.isArray(options.messages) ? options.messages : [],
      tools: Array.isArray(options.tools) ? options.tools : [],
      executeTool: options.executeTool,
      maxToolRounds: Number(options.maxToolRounds || 6),
      forcedToolName: String(options.forcedToolName || '').trim() || null,
      forcedToolArguments: options.forcedToolArguments && typeof options.forcedToolArguments === 'object'
        ? options.forcedToolArguments : {},
      signal: options.signal,
      emit
    };
    if (typeof payload.executeTool !== 'function') throw new Error('runToolConversationStream requires executeTool callback');
    if (['openai', 'deepseek', 'qwen', 'mistral'].includes(this.config.provider)) {
      return this._runOpenAiToolConversationStream(payload);
    }
    if (this.config.provider === 'anthropic') return this._runAnthropicToolConversationStream(payload);
    if (this.config.provider === 'gemini') return this._runGeminiToolConversationStream(payload);
    throw new Error(`Streaming is not implemented for provider: ${this.config.provider}`);
  }

  async _runOpenAiToolConversationStream({ systemPrompt, messages, tools, executeTool, maxToolRounds, forcedToolName, emit, signal }) {
    const conversation = [
      { role: 'system', content: systemPrompt },
      ...messages.map((item) => ({ role: item.role, content: item.content }))
    ];
    const providerTools = tools.map((item) => ({
      type: 'function',
      function: {
        name: item.name,
        description: item.description,
        parameters: item.parameters,
        ...(this.config.provider === 'openai' ? { strict: item.strict !== false } : {})
      }
    }));
    let totalUsage = {};
    for (let round = 0; round <= maxToolRounds; round += 1) {
      const stream = await this.client.chat.completions.create({
        model: this.config.modelName,
        messages: conversation,
        tools: providerTools,
        tool_choice: round === 0 && forcedToolName
          ? { type: 'function', function: { name: forcedToolName } }
          : 'auto',
        ...(this.config.provider === 'deepseek' && this.config.thinkingMode
          ? { thinking: { type: this.config.thinkingMode } }
          : {}),
        stream: true,
        ...(['openai', 'deepseek'].includes(this.config.provider)
          ? { stream_options: { include_usage: true } }
          : {})
      }, signal ? { signal } : undefined);
      let content = '';
      let usage = null;
      const callsByIndex = new Map();
      for await (const chunk of stream) {
        if (chunk.usage) usage = chunk.usage;
        const delta = chunk.choices?.[0]?.delta || {};
        if (delta.content) {
          content += delta.content;
          await emit('assistant.delta', { delta: delta.content });
        }
        for (const callDelta of delta.tool_calls || []) {
          const index = Number(callDelta.index || 0);
          const call = callsByIndex.get(index) || { id: '', type: 'function', function: { name: '', arguments: '' } };
          if (callDelta.id) call.id = callDelta.id;
          if (callDelta.function?.name) call.function.name += callDelta.function.name;
          if (callDelta.function?.arguments) call.function.arguments += callDelta.function.arguments;
          callsByIndex.set(index, call);
        }
      }
      totalUsage = mergeUsage(totalUsage, usage);
      const calls = [...callsByIndex.values()];
      if (!calls.length) return {
        text: content.trim(), provider: this.config.provider, model: this.config.modelName,
        usage: totalUsage, rounds: round + 1
      };
      if (round === maxToolRounds) throw new Error('AI provider exceeded the tool-call round limit.');
      conversation.push({ role: 'assistant', content: content || null, tool_calls: calls });
      const results = await Promise.all(calls.map(async (call) => {
        let args = {};
        try { args = JSON.parse(call.function?.arguments || '{}'); } catch (_) {}
        const result = await executeTool({ name: call.function?.name, arguments: args, callId: call.id });
        return { role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) };
      }));
      conversation.push(...results);
    }
    throw new Error('AI provider did not produce a final answer.');
  }

  async _runOpenAiToolConversation({ systemPrompt, messages, tools, executeTool, maxToolRounds, forcedToolName }) {
    const conversation = [
      { role: 'system', content: systemPrompt },
      ...messages.map((item) => ({ role: item.role, content: item.content }))
    ];
    const providerTools = tools.map((item) => ({
      type: 'function',
      function: {
        name: item.name,
        description: item.description,
        parameters: item.parameters,
        ...(this.config.provider === 'openai' ? { strict: item.strict !== false } : {})
      }
    }));

    for (let round = 0; round <= maxToolRounds; round += 1) {
      const response = await this.client.chat.completions.create({
        model: this.config.modelName,
        messages: conversation,
        tools: providerTools,
        tool_choice: round === 0 && forcedToolName
          ? { type: 'function', function: { name: forcedToolName } }
          : 'auto',
        ...(this.config.provider === 'deepseek' && this.config.thinkingMode
          ? { thinking: { type: this.config.thinkingMode } }
          : {})
      });
      const assistant = response.choices?.[0]?.message || {};
      const calls = assistant.tool_calls || [];
      if (!calls.length) {
        return { text: String(assistant.content || '').trim(), provider: this.config.provider, model: this.config.modelName };
      }
      if (round === maxToolRounds) throw new Error('AI provider exceeded the tool-call round limit.');

      conversation.push(assistant);
      const results = await Promise.all(calls.map(async (call) => {
        let args = {};
        try { args = JSON.parse(call.function?.arguments || '{}'); } catch (_) {}
        const result = await executeTool({ name: call.function?.name, arguments: args, callId: call.id });
        return {
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(result)
        };
      }));
      conversation.push(...results);
    }

    throw new Error('AI provider did not produce a final answer.');
  }

  async _runAnthropicToolConversationStream({ systemPrompt, messages, tools, executeTool, maxToolRounds, forcedToolName, emit, signal }) {
    const conversation = messages.map((item) => ({ role: item.role, content: item.content }));
    const providerTools = tools.map((item) => ({
      name: item.name, description: item.description, input_schema: item.parameters
    }));
    let totalUsage = {};
    for (let round = 0; round <= maxToolRounds; round += 1) {
      const stream = this.client.messages.stream({
        model: this.config.modelName,
        system: systemPrompt,
        messages: conversation,
        tools: providerTools,
        ...(round === 0 && forcedToolName ? { tool_choice: { type: 'tool', name: forcedToolName } } : {}),
        max_tokens: Number(process.env.AI_MAX_TOKENS || 4096)
      }, signal ? { signal } : undefined);
      const blocks = new Map();
      for await (const event of stream) {
        if (event.type === 'content_block_start') {
          const block = event.content_block || {};
          blocks.set(event.index, block.type === 'tool_use'
            ? { type: 'tool_use', id: block.id, name: block.name, inputJson: '' }
            : { type: 'text', text: block.text || '' });
          if (block.type === 'text' && block.text) await emit('assistant.delta', { delta: block.text });
        } else if (event.type === 'content_block_delta') {
          const block = blocks.get(event.index);
          if (!block) continue;
          if (event.delta?.type === 'text_delta' && event.delta.text) {
            block.text += event.delta.text;
            await emit('assistant.delta', { delta: event.delta.text });
          } else if (event.delta?.type === 'input_json_delta') {
            block.inputJson += event.delta.partial_json || '';
          }
        }
      }
      const finalMessage = typeof stream.finalMessage === 'function' ? await stream.finalMessage() : null;
      totalUsage = mergeUsage(totalUsage, finalMessage?.usage);
      const content = [...blocks.entries()].sort(([a], [b]) => a - b).map(([, block]) => {
        if (block.type === 'text') return block;
        let input = {};
        try { input = JSON.parse(block.inputJson || '{}'); } catch (_) {}
        return { type: 'tool_use', id: block.id, name: block.name, input };
      });
      const calls = content.filter((block) => block.type === 'tool_use');
      if (!calls.length) {
        return {
          text: content.filter((block) => block.type === 'text').map((block) => block.text).join('\n').trim(),
          provider: this.config.provider, model: this.config.modelName,
          usage: totalUsage, rounds: round + 1
        };
      }
      if (round === maxToolRounds) throw new Error('AI provider exceeded the tool-call round limit.');
      conversation.push({ role: 'assistant', content });
      conversation.push({ role: 'user', content: await Promise.all(calls.map(async (call) => ({
        type: 'tool_result', tool_use_id: call.id,
        content: JSON.stringify(await executeTool({ name: call.name, arguments: call.input, callId: call.id }))
      }))) });
    }
    throw new Error('AI provider did not produce a final answer.');
  }

  async _runGeminiToolConversationStream({ systemPrompt, messages, tools, executeTool, maxToolRounds, forcedToolName, forcedToolArguments, emit, signal }) {
    const contents = messages.map((item) => ({
      role: item.role === 'assistant' ? 'model' : 'user', parts: [{ text: item.content }]
    }));
    const providerTools = [{ functionDeclarations: tools.map((item) => ({
      name: item.name, description: item.description, parameters: this._toGeminiSchema(item.parameters)
    })) }];
    let totalUsage = {};
    for (let round = 0; round <= maxToolRounds; round += 1) {
      const streamed = await this.client.generateContentStream({
        systemInstruction: systemPrompt,
        contents,
        tools: providerTools,
        ...(round === 0 && forcedToolName ? { toolConfig: { functionCallingConfig: {
          mode: 'ANY', allowedFunctionNames: [forcedToolName]
        } } } : {})
      }, signal ? { signal } : undefined);
      let text = '';
      for await (const chunk of streamed.stream) {
        const delta = String(chunk.text?.() || '');
        if (delta) {
          text += delta;
          await emit('assistant.delta', { delta });
        }
      }
      const finalResponse = await streamed.response;
      totalUsage = mergeUsage(totalUsage, finalResponse?.usageMetadata);
      const modelContent = finalResponse?.candidates?.[0]?.content || { role: 'model', parts: [] };
      const calls = (modelContent.parts || []).filter((part) => part.functionCall).map((part) => part.functionCall);
      if (!calls.length) {
        if (round === 0 && forcedToolName) {
          contents.push({ role: 'model', parts: [{ functionCall: {
            name: forcedToolName, args: forcedToolArguments || {}
          } }] });
          contents.push({ role: 'function', parts: [{ functionResponse: {
            name: forcedToolName,
            response: await executeTool({
              name: forcedToolName,
              arguments: forcedToolArguments || {},
              callId: `${forcedToolName}:forced-fallback`
            })
          } }] });
          continue;
        }
        return {
          text: text.trim(), provider: this.config.provider, model: this.config.modelName,
          usage: totalUsage, rounds: round + 1
        };
      }
      if (round === maxToolRounds) throw new Error('AI provider exceeded the tool-call round limit.');
      contents.push(modelContent);
      contents.push({ role: 'function', parts: await Promise.all(calls.map(async (call, index) => ({
        functionResponse: {
          name: call.name,
          response: await executeTool({
            name: call.name,
            arguments: call.args || (round === 0 && call.name === forcedToolName ? forcedToolArguments : {}) || {},
            callId: `${call.name}:${round}:${index}`
          })
        }
      }))) });
    }
    throw new Error('AI provider did not produce a final answer.');
  }

  async _runAnthropicToolConversation({ systemPrompt, messages, tools, executeTool, maxToolRounds, forcedToolName }) {
    const conversation = messages.map((item) => ({ role: item.role, content: item.content }));
    const providerTools = tools.map((item) => ({
      name: item.name,
      description: item.description,
      input_schema: item.parameters
    }));

    for (let round = 0; round <= maxToolRounds; round += 1) {
      const response = await this.client.messages.create({
        model: this.config.modelName,
        system: systemPrompt,
        messages: conversation,
        tools: providerTools,
        ...(round === 0 && forcedToolName
          ? { tool_choice: { type: 'tool', name: forcedToolName } }
          : {}),
        max_tokens: Number(process.env.AI_MAX_TOKENS || 4096)
      });
      const calls = (response.content || []).filter((block) => block.type === 'tool_use');
      if (!calls.length) {
        const text = (response.content || [])
          .filter((block) => block.type === 'text')
          .map((block) => block.text)
          .join('\n')
          .trim();
        return { text, provider: this.config.provider, model: this.config.modelName };
      }
      if (round === maxToolRounds) throw new Error('AI provider exceeded the tool-call round limit.');

      conversation.push({ role: 'assistant', content: response.content });
      const toolResults = await Promise.all(calls.map(async (call) => ({
        type: 'tool_result',
        tool_use_id: call.id,
        content: JSON.stringify(await executeTool({ name: call.name, arguments: call.input || {}, callId: call.id }))
      })));
      conversation.push({ role: 'user', content: toolResults });
    }

    throw new Error('AI provider did not produce a final answer.');
  }

  async _runGeminiToolConversation({ systemPrompt, messages, tools, executeTool, maxToolRounds, forcedToolName, forcedToolArguments }) {
    const contents = messages.map((item) => ({
      role: item.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: item.content }]
    }));
    const providerTools = [{
      functionDeclarations: tools.map((item) => ({
        name: item.name,
        description: item.description,
        parameters: this._toGeminiSchema(item.parameters)
      }))
    }];

    for (let round = 0; round <= maxToolRounds; round += 1) {
      const response = await this.client.generateContent({
        systemInstruction: systemPrompt,
        contents,
        tools: providerTools,
        ...(round === 0 && forcedToolName ? {
          toolConfig: {
            functionCallingConfig: {
              mode: 'ANY',
              allowedFunctionNames: [forcedToolName]
            }
          }
        } : {})
      });
      const candidate = response.response?.candidates?.[0];
      const modelContent = candidate?.content || { role: 'model', parts: [] };
      const calls = modelContent.parts
        .filter((part) => part.functionCall)
        .map((part) => part.functionCall);
      if (!calls.length) {
        if (round === 0 && forcedToolName) {
          const syntheticId = `${forcedToolName}:forced-fallback`;
          contents.push({
            role: 'model',
            parts: [{ functionCall: { name: forcedToolName, args: forcedToolArguments || {} } }]
          });
          contents.push({
            role: 'function',
            parts: [{ functionResponse: {
              name: forcedToolName,
              response: await executeTool({
                name: forcedToolName,
                arguments: forcedToolArguments || {},
                callId: syntheticId
              })
            } }]
          });
          continue;
        }
        return {
          text: String(response.response?.text?.() || '').trim(),
          provider: this.config.provider,
          model: this.config.modelName
        };
      }
      if (round === maxToolRounds) throw new Error('AI provider exceeded the tool-call round limit.');

      contents.push(modelContent);
      const functionParts = await Promise.all(calls.map(async (call, index) => ({
        functionResponse: {
          name: call.name,
          response: await executeTool({
            name: call.name,
            arguments: call.args || {},
            callId: `${call.name}:${round}:${index}`
          })
        }
      })));
      contents.push({ role: 'function', parts: functionParts });
    }

    throw new Error('AI provider did not produce a final answer.');
  }

  _toGeminiSchema(schema = {}) {
    const rawTypes = Array.isArray(schema.type) ? schema.type : [schema.type || 'object'];
    const type = rawTypes.find((item) => item !== 'null') || 'string';
    const result = { type };
    if (schema.description) result.description = schema.description;
    if (schema.enum) result.enum = schema.enum.filter((item) => item !== null);
    if (type === 'array' && schema.items) result.items = this._toGeminiSchema(schema.items);
    if (type === 'object') {
      result.properties = Object.fromEntries(
        Object.entries(schema.properties || {}).map(([key, value]) => [key, this._toGeminiSchema(value)])
      );
      result.required = (schema.required || []).filter((key) => {
        const propertyType = schema.properties?.[key]?.type;
        return !(Array.isArray(propertyType) && propertyType.includes('null'));
      });
    }
    return result;
  }

  // ============================================================
  // МЕТОД 2: RAG - Анализ (Vision)
  // ============================================================
  async analyzeImage(systemPrompt, textContext, imagePaths) {
    const finalPrompt = systemPrompt.replace('{{TEXT_CONTEXT}}', textContext);
    return this._sendMultimodalRequest(finalPrompt, "", imagePaths, 0.2); 
  }

  // ============================================================
  // МЕТОД 3: RAG - Выбор (Reasoning)
  // ============================================================
  async selectBestCode(systemPrompt, textContext, imagePaths, candidates) {
    const candidatesText = candidates.map((c, index) => {
      const sourceTag = c.source === 'OFFICIAL' ? '[OFFICIAL]' : '[HISTORY]';
      const idTag = c.productReferenceId ? `(ID: ${c.productReferenceId})` : '';
      
      return `
      ВАРИАНТ ${index + 1}: ${sourceTag} ${idTag}
      Код: ${c.code}
      Описание: ${c.description}
      Совпадение: ${(c.similarity * 100).toFixed(1)}%
      `;
    }).join('\n----------------------------------\n');

    const finalPrompt = systemPrompt
      .replace('{{TEXT_CONTEXT}}', textContext)
      .replace('{{CANDIDATES}}', candidatesText);

    return this._sendMultimodalRequest(finalPrompt, "", imagePaths, 0.1);
  }

  // ============================================================
  // МЕТОД 4: Нормализация описания товара
  // ============================================================
  async normalizeDescriptions(systemPrompt, itemsBatch) {
    const payloadData = itemsBatch.map(item => ({
      id: item.id,
      raw_text: `${item.name || ''} ${item.description31 || ''}`.slice(0, 800).trim()
    }));

    const userQuery = JSON.stringify(payloadData, null, 2);
    const finalPrompt = systemPrompt.replace('{{BATCH_DATA}}', userQuery);
    
    const aiText = await this.generateText(finalPrompt, "Верни ТОЛЬКО валидный JSON-объект с ключом 'items', содержащим массив результатов.", true);

    const parsedData = this._parseJson(aiText);
    const responseMap = new Map();
    const resultsArray = Array.isArray(parsedData) ? parsedData : (parsedData.items || []);

    if (resultsArray.length > 0) {
      resultsArray.forEach(obj => {
        if (obj.id) responseMap.set(Number(obj.id), obj.clean_description || null);
      });
    } else {
      console.warn("⚠️ NORMALIZATION: ИИ вернул пустой массив или неверный формат:", aiText);
    }

    return responseMap;
  }

  // ============================================================
  // МЕТОД 5: Очеловечивание ОФИЦИАЛЬНОГО справочника
  // ============================================================
  async humanizeOfficialBatch(systemPrompt, itemsBatch) {
    const payloadData = itemsBatch.map(item => ({
      code: item.code,
      hierarchical_description: item.fullDescription
    }));

    const userQuery = JSON.stringify(payloadData, null, 2);
    const finalPrompt = systemPrompt.replace('{{BATCH_DATA}}', userQuery);
    
    const aiText = await this.generateText(finalPrompt, "Верни ТОЛЬКО валидный JSON-объект с ключом 'items', содержащим массив результатов.", true);

    const parsedData = this._parseJson(aiText);
    const resultMap = new Map();
    const resultsArray = Array.isArray(parsedData) ? parsedData : (parsedData.items || []);

    if (resultsArray.length > 0) {
      resultsArray.forEach(obj => {
        if (obj.code) resultMap.set(String(obj.code), obj.official_description || null);
      });
    } else {
      console.warn("⚠️ HUMANIZATION: ИИ вернул пустой массив или неверный формат:", aiText);
    }

    return resultMap;
  }

  // ============================================================
  // МЕТОД 6: Векторизация текстового запроса
  // ============================================================
  async getEmbedding(text) {
    if (!text) return null;

    try {
      const cleanText = text.replace(/\n/g, ' ');
      const response = await this.client.embeddings.create({
        model: this.config.modelName,
        input: cleanText,
        dimensions: 1536
      });
      return response.data[0].embedding;
    } catch (e) {
      console.error("OpenAI Embedding Error:", e.message);
      throw e; 
    }
  }

  // ============================================================
  // МЕТОД 7: Интеллектуальное разделение сборных позиций
  // ============================================================
  async splitConsolidatedItem(systemPrompt, rawText) {
    const userQuery = `Разбей эту позицию:\n${rawText}`;
    const aiText = await this.generateText(systemPrompt, userQuery, true);
    const parsedData = this._parseJson(aiText);
    const itemsArray = Array.isArray(parsedData) ? parsedData : (parsedData.items || []);
    
    if (itemsArray.length === 0) {
      console.warn("⚠️ SPLIT: ИИ не смог разбить позицию или вернул пустой массив.");
    }

    return itemsArray;
  }

  // ============================================================
  // ВНУТРЕННЯЯ МАГИЯ (Маршрутизация Мультимодальности)
  // ============================================================
  async _sendMultimodalRequest(systemPrompt, textContext, imagePaths, temperature) {
    if (this.config.provider === 'gemini') {
      return this._processGemini(systemPrompt, textContext, imagePaths, temperature);
    }
    if (this.config.provider === 'anthropic') {
      return this._processAnthropic(systemPrompt, textContext, imagePaths, temperature);
    }
    return this._processOpenAI(systemPrompt, textContext, imagePaths, temperature);
  }

  // ============================================================
  // НОВЫЙ ПОМОЩНИК (ВМЕСТО _resolvePath)
  // ============================================================
  // Возвращает { buffer, mimeType } напрямую из MinIO или диска
  async _getImageData(rawPath) {
    if (!rawPath) return null;

    const bucketName = process.env.MINIO_BUCKET_NAME || 'czh-uploads';
    const isMinio = process.env.STORAGE_PROVIDER === 'minio' && rawPath.includes(`/${bucketName}/`);
    const mimeType = rawPath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';

    if (isMinio) {
      const { minioClient } = require('../storage/minio.client'); // Проверьте путь!
      const objectName = rawPath.split(`/${bucketName}/`)[1];
      
      try {
        const stream = await minioClient.getObject(bucketName, objectName);
        const buffer = await new Promise((resolve, reject) => {
          const chunks = [];
          stream.on('data', chunk => chunks.push(chunk));
          stream.on('end', () => resolve(Buffer.concat(chunks)));
          stream.on('error', reject);
        });
        return { buffer, mimeType };
      } catch (e) {
        console.warn(`⚠️ [AiProvider] Ошибка загрузки из MinIO ${rawPath}:`, e.message);
        return null;
      }
    } else {
      // Старый добрый локальный диск
      const projectRoot = process.cwd();
      const cleanPath = String(rawPath).replace(/^\/?/, ''); 
      
      let fullPath = path.resolve(projectRoot, cleanPath);
      if (!fs.existsSync(fullPath)) {
        fullPath = path.resolve(projectRoot, 'uploads', path.basename(cleanPath));
      }
      
      if (fs.existsSync(fullPath)) {
        return { buffer: fs.readFileSync(fullPath), mimeType };
      }
      return null;
    }
  }

  // ============================================================
  // ОБНОВЛЕННЫЕ МЕТОДЫ ПРОВАЙДЕРОВ
  // ============================================================

  // --- ЛОГИКА ANTHROPIC (CLAUDE) ---
  async _processAnthropic(systemPrompt, textContext, imagePaths, temperature) {
    try {
      const finalSystemPrompt = `${systemPrompt}\n\nВЕРНИ ТОЛЬКО JSON. Без маркдауна.`;
      const userContent = [];

      if (imagePaths && imagePaths.length > 0) {
        for (const p of imagePaths) {
          // 🔥 ТЕПЕРЬ МЫ ЖДЕМ ДАННЫЕ АСИНХРОННО
          const imgData = await this._getImageData(p);
          if (!imgData) continue;

          userContent.push({
            type: "image",
            source: { 
              type: "base64", 
              media_type: imgData.mimeType, 
              data: imgData.buffer.toString('base64') 
            }
          });
          console.log(`✅ [Anthropic Vision] Картинка успешно загружена: ${p}`);
        }
      }

      userContent.push({ type: "text", text: `ОПИСАНИЕ:\n${textContext}` });

      const response = await this.client.messages.create({
        model: this.config.modelName,
        system: finalSystemPrompt,
        messages: [{ role: "user", content: userContent }],
        max_tokens: 8192,
        temperature: temperature
      });

      return this._parseJson(response.content[0].text);
    } catch(e) {
      console.error("Anthropic Process Error:", e);
      throw e;
    }
  }

  // --- ЛОГИКА GEMINI ---
  async _processGemini(systemPrompt, textContext, imagePaths, temperature) {
    try {
      const parts = [
        { text: `${systemPrompt}\n\nОПИСАНИЕ:\n${textContext}\n\nВЕРНИ ТОЛЬКО JSON.` }
      ];

      for (const filePath of imagePaths) {
        // 🔥 ТЕПЕРЬ МЫ ЖДЕМ ДАННЫЕ АСИНХРОННО
        const imgData = await this._getImageData(filePath);
        if (!imgData) {
          console.warn(`⚠️ [Vision] ФАЙЛ НЕ НАЙДЕН: ${filePath}`);
          continue; 
        }

        parts.push({
          inlineData: {
            data: imgData.buffer.toString('base64'),
            mimeType: imgData.mimeType
          }
        });
        console.log(`✅ [Vision] Картинка успешно загружена (${Math.round(imgData.buffer.length / 1024)} KB)`);
      }

      const result = await this.client.generateContent({
        contents: [{ role: "user", parts: parts }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: temperature
        }
      });

      return this._parseJson(result.response.text());
    } catch(e) {
      console.error("Gemini Process Error:", e);
      throw e; 
    }
  }

  // --- ЛОГИКА OPENAI И СОВМЕСТИМЫХ ---
  async _processOpenAI(systemPrompt, textContext, imagePaths, temperature) {
    const messages = [{ role: "system", content: systemPrompt }];
    const userContent = [{ type: "text", text: `ОПИСАНИЕ:\n${textContext}` }];
    
    const isReasoningModel = /^(o1|o3|o4|gpt-5-nano)/.test(this.config.modelName);
    
    if (!isReasoningModel && imagePaths.length) {
      for (const p of imagePaths) {
        // 🔥 ТЕПЕРЬ МЫ ЖДЕМ ДАННЫЕ АСИНХРОННО
        const imgData = await this._getImageData(p);
        if (!imgData) {
          console.warn(`⚠️ [OpenAI Vision] Файл не найден: ${p}`);
          continue;
        }

        const b64 = imgData.buffer.toString('base64');
        
        userContent.push({
          type: "image_url",
          image_url: { url: `data:${imgData.mimeType};base64,${b64}` }
        });

        console.log(`✅ [OpenAI Vision] Картинка успешно прикреплена: ${p}`);
      }
    }
      
    messages.push({ role: "user", content: userContent });
    
    const payload = { model: this.config.modelName, messages: messages };

    if (!isReasoningModel) {
      payload.temperature = temperature; 
      payload.response_format = { type: "json_object" };
    }

    const res = await this.client.chat.completions.create(payload);
    return this._parseJson(res.choices[0].message.content);
  }

  // Безопасный парсер JSON
  _parseJson(text) {
    const clean = text.replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim();
    try {
      return JSON.parse(clean);
    } catch (e) {
      console.error("JSON Parse Error. Raw text:", text);
      return { success: false, error: "Invalid JSON" };
    }
  }
}

module.exports = UniversalAiProvider;
module.exports.providerTextError = providerTextError;
