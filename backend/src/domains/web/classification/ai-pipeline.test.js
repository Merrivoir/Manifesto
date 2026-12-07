const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAiItemUpdate } = require('./ai-result.mapper');
const { RequestProcessor } = require('./ai.request.processor');
const { ITEM_STATUS } = require('../requests/workflow.constants');
const { buildBatchCompletion } = require('./ai-batch.contract');

function createFakeIo() {
  const events = [];
  const io = {
    to() { return this; },
    emit(name, payload) {
      events.push({ name, payload });
      return this;
    }
  };
  return { io, events };
}

test('AI result without a reference persists generated classification fields', () => {
  const update = buildAiItemUpdate({
    productId: 999,
    tnvedCode: '3926909709',
    productName: 'Пластиковая деталь',
    description31: 'ДЕТАЛЬ ИЗ ПЛАСТМАССЫ',
    weightPiece: 0.15
  });

  assert.deepEqual(update, {
    status: ITEM_STATUS.AI_PROCESSED,
    productId: null,
    tnvedCode: '3926909709',
    productName: 'Пластиковая деталь',
    description31: 'ДЕТАЛЬ ИЗ ПЛАСТМАССЫ',
    netWeightPerPiece: 0.15
  });
});

test('verified ProductReference overrides generated snapshot fields', () => {
  const update = buildAiItemUpdate({
    tnvedCode: '0000000000',
    productName: 'Черновик',
    description31: 'Черновое описание',
    weightPiece: 1
  }, {
    id: 42,
    tnvedCode: '8504409500',
    name: 'Адаптер питания',
    description31: 'АДАПТЕР ПИТАНИЯ ЭЛЕКТРИЧЕСКИЙ',
    manufacturer: 'FACTORY',
    weightPerPiece: 0.25
  });

  assert.equal(update.status, ITEM_STATUS.AI_LINKED);
  assert.equal(update.productId, 42);
  assert.equal(update.tnvedCode, '8504409500');
  assert.equal(update.productName, 'Адаптер питания');
  assert.equal(update.netWeightPerPiece, 0.25);
});

test('provider failure leaves the item in canonical AI_ERROR status and emits it', async () => {
  const { io, events } = createFakeIo();
  const updates = [];
  const processor = new RequestProcessor({
    db: {
      requestItem: {
        update: async ({ data }) => {
          updates.push(data);
          return { id: 7, requestId: 3, ...data };
        }
      }
    },
    aiService: { analyzeItem: async () => { throw new Error('provider unavailable'); } },
    socketFactory: () => io
  });

  const result = await processor.processSingle({
    id: 7,
    requestId: 3,
    status: ITEM_STATUS.NEW,
    isCombined: false
  }, 1);

  assert.equal(result.success, false);
  assert.equal(result.status, ITEM_STATUS.AI_ERROR);
  assert.equal(updates.at(-1).status, ITEM_STATUS.AI_ERROR);
  assert.ok(events.some(event =>
    event.name === 'item:updated' && event.payload.updatedFields.status === ITEM_STATUS.AI_ERROR
  ));
});

test('batch summary reports partial failures without rejecting the batch', async () => {
  const { io } = createFakeIo();
  const processor = new RequestProcessor({ socketFactory: () => io });
  processor._processItemBase = async item => ({
    itemId: item.id,
    success: item.id !== 2,
    status: item.id === 2 ? ITEM_STATUS.AI_ERROR : ITEM_STATUS.AI_PROCESSED
  });

  const summary = await processor.processBatch([
    { id: 1, requestId: 10 },
    { id: 2, requestId: 10 },
    { id: 3, requestId: 10 }
  ], 1);

  assert.deepEqual(summary, { total: 3, processedCount: 2, failedCount: 1 });
  assert.deepEqual(buildBatchCompletion(10, summary), {
    requestId: 10,
    status: 'AI_PROCESSED',
    total: 3,
    processedCount: 2,
    failedCount: 1
  });
});

test('manager review decision never auto-links the suggested reference', async () => {
  const processor = new RequestProcessor({
    aiService: {
      analyzeItem: async () => ({
        aiResult: {
          selection: { code: '9503007000', confidence: 0.82, matched_id: 42 },
          analysis: { reasoning: 'Нужно проверить вариант набора.' },
          attributes: { name: 'Набор игрушек', specs: 'Набор из предметов' }
        },
        suggestedProductId: 42,
        recognition: {
          decision: 'BASE_REVIEW',
          calibratedConfidence: 0.82,
          codeCandidates: [{ code: '9503007000', score: 0.82 }],
          referenceCandidates: [{ productReferenceId: 42 }]
        },
        modelId: 'PRECEDENT_CONSENSUS'
      })
    }
  });

  const result = await processor._generateRealAiResult({ invoiceOriginalName: '玩具套装' }, 1);
  assert.equal(result.productId, null);
  assert.equal(result.decision, 'BASE_REVIEW');
  assert.equal(result.tnvedCode, '9503007000');
});
