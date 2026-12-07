const test = require('node:test');
const assert = require('node:assert/strict');
const { VerifiedLearningService } = require('./verified-learning.service');

test('verification links an existing ProductReference without overwriting it', async () => {
  const selected = { id: 7, tnvedCode: '9503007000', description31: 'Старое проверенное описание' };
  let updates = 0;
  const service = new VerifiedLearningService({
    db: {
      productReference: {
        findUnique: async () => selected,
        update: async () => { updates += 1; }
      }
    }
  });

  const result = await service.ensureProductReference({
    productId: 7,
    tnvedCode: '9503007000',
    description31: 'Другое описание входящей позиции'
  });

  assert.equal(result.product, selected);
  assert.equal(result.selectedExisting, true);
  assert.equal(updates, 0);
});

test('different description variant creates a separate ProductReference', async () => {
  let createdData;
  const service = new VerifiedLearningService({
    db: {
      productReference: {
        findFirst: async () => null,
        create: async ({ data }) => { createdData = data; return { id: 9, ...data }; }
      }
    }
  });

  const result = await service.ensureProductReference({
    tnvedCode: '9503007000',
    productName: 'Набор игрушек',
    description31: 'Набор из пяти предметов',
    invoiceOriginalName: '五件套玩具'
  });

  assert.equal(result.created, true);
  assert.equal(createdData.description31, 'Набор из пяти предметов');
  assert.equal(createdData.chineseName, '五件套玩具');
});

test('exact description variant is reused instead of duplicated', async () => {
  const duplicate = { id: 12, tnvedCode: '9503007000' };
  const service = new VerifiedLearningService({
    db: {
      productReference: {
        findFirst: async () => duplicate,
        create: async () => { throw new Error('must not create'); }
      }
    }
  });

  const result = await service.ensureProductReference({
    tnvedCode: '9503007000',
    productName: 'Набор игрушек',
    description31: 'Набор из пяти предметов'
  });
  assert.equal(result.product.id, 12);
  assert.equal(result.created, false);
});
