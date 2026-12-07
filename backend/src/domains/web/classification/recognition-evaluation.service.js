const prisma = require('../../../platform/database/prisma');

function emptyMetrics() {
  return {
    total: 0,
    autoAccepted: 0,
    autoCorrect: 0,
    precision: null,
    coverage: 0,
    top1Accuracy: null,
    top3Accuracy: null
  };
}

function calculateMetrics(samples) {
  const metrics = emptyMetrics();
  let top1Correct = 0;
  let top3Correct = 0;
  let predicted = 0;

  for (const sample of samples || []) {
    if (!sample?.finalCode) continue;
    metrics.total += 1;
    const predictedCode = sample.predictedCode || null;
    const candidates = (sample.codeCandidates || []).map(item => String(item.code));
    if (predictedCode) {
      predicted += 1;
      if (String(predictedCode) === String(sample.finalCode)) top1Correct += 1;
    }
    if (candidates.slice(0, 3).includes(String(sample.finalCode))) top3Correct += 1;
    if (sample.decision === 'AUTO_ACCEPT') {
      metrics.autoAccepted += 1;
      if (String(predictedCode) === String(sample.finalCode)) metrics.autoCorrect += 1;
    }
  }

  metrics.precision = metrics.autoAccepted ? metrics.autoCorrect / metrics.autoAccepted : null;
  metrics.coverage = metrics.total ? metrics.autoAccepted / metrics.total : 0;
  metrics.top1Accuracy = predicted ? top1Correct / predicted : null;
  metrics.top3Accuracy = metrics.total ? top3Correct / metrics.total : null;
  return metrics;
}

function recommendThreshold(samples, { targetPrecision = 0.95, minAutoSamples = 20 } = {}) {
  const usable = (samples || []).filter(sample =>
    sample?.finalCode && sample?.predictedCode && Number.isFinite(Number(sample.score))
  );
  const thresholds = [...new Set(usable.map(sample => Number(sample.score)))].sort((a, b) => a - b);
  let best = null;
  for (const threshold of thresholds) {
    const accepted = usable.filter(sample => Number(sample.score) >= threshold);
    if (accepted.length < minAutoSamples) continue;
    const correct = accepted.filter(sample => String(sample.predictedCode) === String(sample.finalCode)).length;
    const precision = correct / accepted.length;
    const coverage = samples.length ? accepted.length / samples.length : 0;
    if (precision >= targetPrecision && (!best || coverage > best.coverage)) {
      best = { threshold, precision, coverage, autoSamples: accepted.length };
    }
  }
  return best;
}

class RecognitionEvaluationService {
  constructor({ db = prisma } = {}) {
    this.db = db;
  }

  async feedbackSamples({ from, to, limit = 10000 } = {}) {
    const createdAt = {};
    if (from) createdAt.gte = new Date(from);
    if (to) createdAt.lte = new Date(to);
    const rows = await this.db.requestItemHistory.findMany({
      where: {
        type: 'AI_FEEDBACK',
        ...(Object.keys(createdAt).length ? { createdAt } : {})
      },
      select: { itemId: true, payload: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
      take: Math.min(50000, Math.max(1, Number(limit) || 10000))
    });
    return rows.map(row => ({
      itemId: row.itemId,
      createdAt: row.createdAt,
      predictedCode: row.payload?.predictedCode || null,
      finalCode: row.payload?.finalCode || null,
      decision: row.payload?.predictedDecision || null,
      codeCandidates: row.payload?.codeCandidates || [],
      score: row.payload?.codeCandidates?.[0]?.score ?? null
    }));
  }

  async report(options = {}) {
    const samples = await this.feedbackSamples(options);
    const byChapter = {};
    for (const sample of samples) {
      const chapter = String(sample.finalCode || '').slice(0, 2) || 'unknown';
      if (!byChapter[chapter]) byChapter[chapter] = [];
      byChapter[chapter].push(sample);
    }
    return {
      generatedAt: new Date().toISOString(),
      scoreTarget: { precision: 0.95, coverage: 0.7 },
      overall: calculateMetrics(samples),
      recommendedAutoThreshold: recommendThreshold(samples),
      byChapter: Object.fromEntries(Object.entries(byChapter).map(([chapter, rows]) => [chapter, {
        ...calculateMetrics(rows),
        recommendedAutoThreshold: recommendThreshold(rows)
      }]))
    };
  }
}

module.exports = new RecognitionEvaluationService();
module.exports.RecognitionEvaluationService = RecognitionEvaluationService;
module.exports.calculateMetrics = calculateMetrics;
module.exports.recommendThreshold = recommendThreshold;
