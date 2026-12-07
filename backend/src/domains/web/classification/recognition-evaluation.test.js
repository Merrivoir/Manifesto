const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateMetrics, recommendThreshold } = require('./recognition-evaluation.service');

test('evaluation reports precision, coverage and top-k accuracy from manager feedback', () => {
  const metrics = calculateMetrics([
    { decision: 'AUTO_ACCEPT', predictedCode: '1111111111', finalCode: '1111111111', codeCandidates: [{ code: '1111111111' }] },
    { decision: 'AUTO_ACCEPT', predictedCode: '2222222222', finalCode: '9999999999', codeCandidates: [{ code: '2222222222' }, { code: '9999999999' }] },
    { decision: 'BASE_REVIEW', predictedCode: '3333333333', finalCode: '3333333333', codeCandidates: [{ code: '3333333333' }] },
    { decision: 'RESEARCH_REVIEW', predictedCode: null, finalCode: '4444444444', codeCandidates: [] }
  ]);

  assert.equal(metrics.total, 4);
  assert.equal(metrics.precision, 0.5);
  assert.equal(metrics.coverage, 0.5);
  assert.equal(metrics.top1Accuracy, 2 / 3);
  assert.equal(metrics.top3Accuracy, 0.75);
});

test('threshold calibration maximizes coverage while preserving target precision', () => {
  const samples = [
    { score: 0.98, predictedCode: '1', finalCode: '1' },
    { score: 0.95, predictedCode: '2', finalCode: '2' },
    { score: 0.9, predictedCode: '3', finalCode: '3' },
    { score: 0.7, predictedCode: '4', finalCode: '9' }
  ];
  const result = recommendThreshold(samples, { targetPrecision: 0.95, minAutoSamples: 2 });
  assert.equal(result.threshold, 0.9);
  assert.equal(result.precision, 1);
  assert.equal(result.coverage, 0.75);
});
