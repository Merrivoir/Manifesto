const prisma = require('../../../platform/database/prisma');
const AiFactory = require('../../../platform/ai/ai.factory');
const { getAiConfig } = require('./user-ai-config.service');

function jsonSafe(value) {
  return JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item));
}

function parseJson(value) {
  if (value && typeof value === 'object') return value;
  const cleaned = String(value || '').replace(/```json|```/gi, '').trim();
  if (!cleaned) throw new Error('TNVED research returned an empty response.');
  return JSON.parse(cleaned);
}

function normalizeConclusion(raw) {
  const primary = raw?.primaryCandidate || raw?.primary || null;
  const alternatives = Array.isArray(raw?.alternatives) ? raw.alternatives.slice(0, 3) : [];
  return {
    decision: 'RESEARCH_REVIEW',
    primaryCandidate: primary?.code ? {
      code: String(primary.code),
      supportLevel: ['STRONG', 'MEDIUM', 'WEAK'].includes(primary.supportLevel) ? primary.supportLevel : 'WEAK',
      reasoning: Array.isArray(primary.reasoning) ? primary.reasoning : [String(primary.reasoning || '')].filter(Boolean),
      supportingReferences: Array.isArray(primary.supportingReferences) ? primary.supportingReferences : [],
      assumptions: Array.isArray(primary.assumptions) ? primary.assumptions : []
    } : null,
    alternatives: alternatives
      .filter(item => item?.code)
      .map(item => ({
        code: String(item.code),
        reasoning: Array.isArray(item.reasoning) ? item.reasoning : [String(item.reasoning || '')].filter(Boolean)
      })),
    rejectedCandidates: Array.isArray(raw?.rejectedCandidates) ? raw.rejectedCandidates.slice(0, 5) : [],
    summary: raw?.summary ? String(raw.summary) : null
  };
}

class TnvedResearchTools {
  constructor({ db = prisma, embeddings = null } = {}) {
    this.db = db;
    this.embeddings = embeddings;
  }

  definitions() {
    return [
      {
        name: 'search_official_candidates',
        description: 'Search the local official TNVED index for plausible codes. Use several short customs-language hypotheses rather than one long query.',
        strict: true,
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string' },
            limit: { type: 'integer', minimum: 1, maximum: 20 }
          },
          required: ['query', 'limit'],
          additionalProperties: false
        }
      },
      {
        name: 'get_tnved_branch',
        description: 'Return official tree rows whose codes start with the supplied 2, 4, 6, or 10 digit prefix.',
        strict: true,
        parameters: {
          type: 'object',
          properties: {
            codePrefix: { type: 'string', pattern: '^[0-9]{2,10}$' },
            limit: { type: 'integer', minimum: 1, maximum: 50 }
          },
          required: ['codePrefix', 'limit'],
          additionalProperties: false
        }
      },
      {
        name: 'get_verified_examples',
        description: 'Return verified ProductReference description variants for an exact 10 digit TNVED code.',
        strict: true,
        parameters: {
          type: 'object',
          properties: {
            code: { type: 'string', pattern: '^[0-9]{10}$' },
            limit: { type: 'integer', minimum: 1, maximum: 20 }
          },
          required: ['code', 'limit'],
          additionalProperties: false
        }
      }
    ];
  }

  async execute(name, args = {}) {
    if (name === 'search_official_candidates') {
      const embeddings = this.embeddings || require('./vector.service');
      const vector = await embeddings.getEmbedding(String(args.query || '').trim());
      if (!vector) return [];
      const limit = Math.min(20, Math.max(1, Number(args.limit) || 10));
      const rows = await this.db.$queryRaw`
        SELECT code, description, (1 - (embedding <=> ${vector}::vector)) AS similarity
        FROM "tnved_embeddings"
        WHERE source = 'OFFICIAL'
        ORDER BY embedding <=> ${vector}::vector ASC
        LIMIT ${limit};
      `;
      return jsonSafe(rows);
    }

    if (name === 'get_tnved_branch') {
      const prefix = String(args.codePrefix || '').replace(/\D/g, '').slice(0, 10);
      if (prefix.length < 2) throw new Error('codePrefix must contain at least two digits.');
      return this.db.tnvedRaw.findMany({
        where: { code: { startsWith: prefix } },
        select: { code: true, fullDescription: true, cleanDescription: true },
        orderBy: { code: 'asc' },
        take: Math.min(50, Math.max(1, Number(args.limit) || 30))
      });
    }

    if (name === 'get_verified_examples') {
      const code = String(args.code || '').replace(/\D/g, '').slice(0, 10);
      return this.db.productReference.findMany({
        where: { tnvedCode: code },
        select: { id: true, name: true, chineseName: true, description31: true, article: true, model: true },
        orderBy: { updatedAt: 'desc' },
        take: Math.min(20, Math.max(1, Number(args.limit) || 10))
      });
    }

    throw new Error(`Unknown TNVED research tool: ${name}`);
  }
}

class TnvedResearchService {
  constructor(options = {}) {
    this.aiFactory = options.aiFactory || AiFactory;
    this.resolveAiConfig = options.resolveAiConfig || getAiConfig;
    this.tools = options.tools || new TnvedResearchTools(options);
    this.maxToolRounds = Number(options.maxToolRounds || process.env.TNVED_RESEARCH_MAX_TOOL_ROUNDS || 5);
  }

  async research(input, userId) {
    const config = await this.resolveAiConfig(userId, 'TNVED_RESEARCH');
    const provider = this.aiFactory.createFromConfig(config);
    const evidence = {
      chineseName: input.chineseName || null,
      invoiceName: input.invoiceName || null,
      visualDescriptions: (input.visualDescriptions || []).slice(0, 10),
      weakBaseCandidates: (input.baseCandidates || []).slice(0, 10).map(item => ({
        code: item.code,
        score: item.score ?? item.similarity,
        description: item.description || item.description31 || null
      }))
    };

    const response = await provider.runToolConversation({
      systemPrompt: config.prompt,
      messages: [{
        role: 'user',
        content: `Исследуй товар и верни итоговый JSON. Доступные доказательства:\n${JSON.stringify(evidence, null, 2)}`
      }],
      tools: this.tools.definitions(),
      maxToolRounds: this.maxToolRounds,
      executeTool: async call => {
        try {
          return { ok: true, data: await this.tools.execute(call.name, call.arguments || {}) };
        } catch (error) {
          return { ok: false, error: { message: error.message } };
        }
      }
    });

    return {
      ...normalizeConclusion(parseJson(response.text)),
      provider: response.provider || config.provider,
      model: response.model || config.model
    };
  }
}

module.exports = new TnvedResearchService();
module.exports.TnvedResearchService = TnvedResearchService;
module.exports.TnvedResearchTools = TnvedResearchTools;
module.exports.normalizeConclusion = normalizeConclusion;
