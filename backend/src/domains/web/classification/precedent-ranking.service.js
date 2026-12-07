const DECISION = Object.freeze({
  AUTO_ACCEPT: 'AUTO_ACCEPT',
  BASE_REVIEW: 'BASE_REVIEW',
  RESEARCH_REVIEW: 'RESEARCH_REVIEW'
});

const SCORE_VERSION = 'precedent-consensus-v1';

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, Number(value) || 0));
}

function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round((Number(value) || 0) * factor) / factor;
}

function chapterThreshold(code, fallback) {
  try {
    const configured = JSON.parse(process.env.TNVED_AUTO_THRESHOLDS_BY_CHAPTER || '{}');
    const value = configured[String(code || '').slice(0, 2)];
    return Number.isFinite(Number(value)) ? Number(value) : fallback;
  } catch (_) {
    return fallback;
  }
}

function signalFamily(signal, source) {
  const value = String(signal || source || '').toUpperCase();
  if (value.includes('EXACT_IMAGE')) return 'EXACT_IMAGE';
  if (value.includes('IMAGE') || value.includes('VISUAL')) return 'PHOTO';
  if (value.includes('CHINESE')) return 'CHINESE_NAME';
  if (value.includes('INVOICE') || value.includes('NAME')) return 'NAME';
  return 'TEXT';
}

function normalizedCandidate(candidate, index) {
  if (!candidate?.code) return null;
  const similarity = clamp(candidate.similarity);
  const family = signalFamily(candidate.signal, candidate.source);
  return {
    ...candidate,
    code: String(candidate.code),
    similarity,
    family,
    signal: candidate.signal || `${family}_${index}`,
    productReferenceId: candidate.productReferenceId == null
      ? null
      : Number(candidate.productReferenceId)
  };
}

function aggregateCodeCandidates(rawCandidates, options = {}) {
  const perCode = new Map();
  rawCandidates
    .map(normalizedCandidate)
    .filter(Boolean)
    .filter(candidate => candidate.source !== 'OFFICIAL')
    .forEach((candidate) => {
      if (!perCode.has(candidate.code)) perCode.set(candidate.code, []);
      perCode.get(candidate.code).push(candidate);
    });

  const codeCandidates = [];
  for (const [code, candidates] of perCode.entries()) {
    const exactImage = candidates.some(candidate => candidate.family === 'EXACT_IMAGE');
    const bySignal = new Map();
    const supportingReferences = new Set();

    for (const candidate of candidates) {
      if (candidate.productReferenceId) supportingReferences.add(candidate.productReferenceId);
      const referenceKey = candidate.productReferenceId || candidate.description || 'no-reference';
      const signalKey = `${candidate.signal}:${referenceKey}`;
      const existing = bySignal.get(signalKey);
      if (!existing || candidate.similarity > existing.similarity) bySignal.set(signalKey, candidate);
    }

    const familyScores = new Map();
    for (const candidate of bySignal.values()) {
      if (!familyScores.has(candidate.family)) familyScores.set(candidate.family, []);
      familyScores.get(candidate.family).push(candidate.similarity);
    }

    const aggregatedFamilies = Array.from(familyScores.entries()).map(([family, values]) => {
      const sorted = values.sort((a, b) => b - a).slice(0, 3);
      const best = sorted[0] || 0;
      const mean = sorted.reduce((sum, value) => sum + value, 0) / Math.max(sorted.length, 1);
      return { family, score: 0.7 * best + 0.3 * mean };
    });

    const scores = aggregatedFamilies.map(item => item.score).sort((a, b) => b - a);
    const bestSignal = scores[0] || 0;
    const meanSignals = scores.reduce((sum, value) => sum + value, 0) / Math.max(scores.length, 1);
    const hasPhoto = aggregatedFamilies.some(item => ['PHOTO', 'EXACT_IMAGE'].includes(item.family));
    const hasName = aggregatedFamilies.some(item => ['CHINESE_NAME', 'NAME'].includes(item.family));
    const crossModal = hasPhoto && hasName;
    const photoSignals = new Set(candidates
      .filter(candidate => ['PHOTO', 'EXACT_IMAGE'].includes(candidate.family))
      .map(candidate => candidate.signal)).size;
    const supportBonus = Math.min(supportingReferences.size, 3) / 3;
    const score = exactImage
      ? 1
      : clamp(0.55 * bestSignal + 0.3 * meanSignals + (crossModal ? 0.1 : 0) + 0.05 * supportBonus);

    const referenceCandidates = Array.from(bySignal.values())
      .filter(candidate => candidate.productReferenceId)
      .sort((a, b) => b.similarity - a.similarity)
      .filter((candidate, index, list) => list.findIndex(item => item.productReferenceId === candidate.productReferenceId) === index)
      .slice(0, Number(options.referencesPerCode || 5))
      .map(candidate => ({
        productReferenceId: candidate.productReferenceId,
        code,
        productName: candidate.linkedProductName || null,
        description31: candidate.description || null,
        score: round(candidate.similarity),
        source: candidate.source
      }));

    codeCandidates.push({
      code,
      score: round(score),
      supportingReferenceIds: Array.from(supportingReferences),
      referenceCandidates,
      evidence: {
        exactImage,
        crossModal,
        photoSignals,
        signalFamilies: aggregatedFamilies.map(item => item.family),
        supportingReferences: supportingReferences.size
      }
    });
  }

  return codeCandidates.sort((a, b) => b.score - a.score);
}

function buildRecognition(rawCandidates, options = {}) {
  const codeCandidates = aggregateCodeCandidates(rawCandidates, options);
  const best = codeCandidates[0] || null;
  const runnerUp = codeCandidates[1] || null;
  const margin = round((best?.score || 0) - (runnerUp?.score || 0));
  const globalAutoThreshold = Number(process.env.TNVED_AUTO_ACCEPT_THRESHOLD ?? 0.88);
  const autoThreshold = Number(options.autoThreshold ?? chapterThreshold(best?.code, globalAutoThreshold));
  const reviewThreshold = Number(options.reviewThreshold ?? process.env.TNVED_BASE_REVIEW_THRESHOLD ?? 0.55);
  const marginThreshold = Number(options.marginThreshold ?? process.env.TNVED_AUTO_ACCEPT_MARGIN ?? 0.08);

  let decision = DECISION.RESEARCH_REVIEW;
  if (best) {
    const sufficientIndependentEvidence = best.evidence.exactImage
      || best.evidence.crossModal
      || best.evidence.photoSignals >= 2;
    const sufficientReferences = best.evidence.exactImage
      || best.evidence.supportingReferences >= 2;

    if (
      best.score >= autoThreshold
      && margin >= marginThreshold
      && sufficientIndependentEvidence
      && sufficientReferences
    ) {
      decision = DECISION.AUTO_ACCEPT;
    } else if (best.score >= reviewThreshold) {
      decision = DECISION.BASE_REVIEW;
    }
  }

  return {
    decision,
    predictedCode: best?.code || null,
    calibratedConfidence: best?.score ?? null,
    margin,
    codeCandidates: codeCandidates.slice(0, Number(options.codeLimit || 5)),
    referenceCandidates: best?.referenceCandidates || [],
    sourceAgreement: {
      photos: best?.evidence.photoSignals || 0,
      chineseName: best?.evidence.signalFamilies.includes('CHINESE_NAME') ? 1 : 0,
      crossModal: best?.evidence.crossModal || false
    },
    scoreVersion: SCORE_VERSION
  };
}

module.exports = {
  DECISION,
  SCORE_VERSION,
  aggregateCodeCandidates,
  buildRecognition,
  signalFamily
};
