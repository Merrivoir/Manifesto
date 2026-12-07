const test = require('node:test');
const assert = require('node:assert/strict');
const { TnvedResearchService, TnvedResearchTools } = require('./tnved-research.service');

test('research agent always produces manager review conclusion', async () => {
  const calls = [];
  const tools = {
    definitions: () => [{ name: 'search_official_candidates', description: 'search', parameters: { type: 'object' } }],
    execute: async (name, args) => { calls.push({ name, args }); return [{ code: '3926909709' }]; }
  };
  const service = new TnvedResearchService({
    tools,
    resolveAiConfig: async () => ({ provider: 'openai', model: 'test', prompt: 'research' }),
    aiFactory: {
      createFromConfig: () => ({
        runToolConversation: async ({ executeTool }) => {
          await executeTool({ name: 'search_official_candidates', arguments: { query: 'изделие из пластмассы', limit: 10 } });
          return {
            text: JSON.stringify({
              primaryCandidate: { code: '3926909709', supportLevel: 'MEDIUM', reasoning: ['Наиболее близкая позиция'] },
              alternatives: [{ code: '4202929800', reasoning: ['Если это футляр'] }]
            }),
            provider: 'openai',
            model: 'test'
          };
        }
      })
    }
  });

  const result = await service.research({ chineseName: '汽车收纳盒' }, 1);
  assert.equal(result.decision, 'RESEARCH_REVIEW');
  assert.equal(result.primaryCandidate.code, '3926909709');
  assert.equal(result.alternatives[0].code, '4202929800');
  assert.equal(calls.length, 1);
});

test('official branch tool traverses code prefixes', async () => {
  let query;
  const tools = new TnvedResearchTools({
    db: {
      tnvedRaw: { findMany: async input => { query = input; return []; } }
    },
    embeddings: {}
  });

  await tools.execute('get_tnved_branch', { codePrefix: '3926', limit: 25 });
  assert.equal(query.where.code.startsWith, '3926');
  assert.equal(query.take, 25);
});
