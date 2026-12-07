const test = require('node:test');
const assert = require('node:assert/strict');
const { DECISION, aggregateCodeCandidates, buildRecognition } = require('./precedent-ranking.service');

test('consensus groups references by TNVED code and preserves description variants', () => {
  const result = buildRecognition([
    { code: '9503007000', similarity: 0.94, source: 'VISUAL_MATCH', signal: 'VISUAL_IMAGE_1', productReferenceId: 1, description: 'Набор из трех предметов' },
    { code: '9503007000', similarity: 0.91, source: 'HISTORY_DESCRIPTION', signal: 'CHINESE_NAME', productReferenceId: 2, description: 'Набор из пяти предметов' },
    { code: '3926909709', similarity: 0.75, source: 'VISUAL_MATCH', signal: 'VISUAL_IMAGE_1', productReferenceId: 3 }
  ], { autoThreshold: 0.8, marginThreshold: 0.05 });

  assert.equal(result.predictedCode, '9503007000');
  assert.equal(result.decision, DECISION.AUTO_ACCEPT);
  assert.deepEqual(result.referenceCandidates.map(item => item.productReferenceId), [1, 2]);
});

test('duplicates from one reference do not inflate code consensus', () => {
  const codes = aggregateCodeCandidates([
    ...Array.from({ length: 8 }, (_, index) => ({
      code: '1111111111', similarity: 0.7, source: 'VISUAL_MATCH', signal: `VISUAL_IMAGE_${index}`, productReferenceId: 1
    })),
    { code: '2222222222', similarity: 0.93, source: 'VISUAL_MATCH', signal: 'VISUAL_IMAGE_1', productReferenceId: 2 },
    { code: '2222222222', similarity: 0.9, source: 'HISTORY_CHINESE_NAME', signal: 'CHINESE_NAME', productReferenceId: 3 }
  ]);

  assert.equal(codes[0].code, '2222222222');
});

test('weak base evidence routes item to research', () => {
  const result = buildRecognition([
    { code: '3926909709', similarity: 0.44, source: 'HISTORY_DESCRIPTION', signal: 'CHINESE_NAME', productReferenceId: 1 }
  ]);

  assert.equal(result.decision, DECISION.RESEARCH_REVIEW);
});

test('exact verified image is accepted without artificial LLM confidence', () => {
  const result = buildRecognition([
    { code: '8504409500', similarity: 1, source: 'EXACT_IMAGE', signal: 'EXACT_IMAGE_1', productReferenceId: 42 }
  ]);

  assert.equal(result.decision, DECISION.AUTO_ACCEPT);
  assert.equal(result.calibratedConfidence, 1);
  assert.equal(result.referenceCandidates[0].productReferenceId, 42);
});
