const { REQUEST_STATUS } = require('../requests/workflow.constants');

function buildBatchCompletion(requestId, summary, message) {
  const payload = {
    requestId: Number(requestId),
    status: REQUEST_STATUS.AI_PROCESSED,
    total: Number(summary?.total) || 0,
    processedCount: Number(summary?.processedCount) || 0,
    failedCount: Number(summary?.failedCount) || 0
  };

  if (message) payload.message = message;
  return payload;
}

module.exports = { buildBatchCompletion };
