const test = require('node:test');
const assert = require('node:assert/strict');
const excelService = require('./excel.service');

test('Excel extraction preserves optional article, TN VED and manufacturer fields', () => {
  const rows = [
    { index: 1, cells: ['Название', 'Артикул', 'ТН ВЭД', 'Производитель', 'Количество'], photos: [] },
    { index: 2, cells: ['Адаптер', 'A-100', '8504409500', 'Factory Ltd', '2'], photos: [] }
  ];

  const items = excelService._extractDataFromRows(rows, {
    invoiceName: 0,
    article: 1,
    tnvedCode: 2,
    manufacturer: 3,
    quantity: 4
  }, 0);

  assert.equal(items.length, 1);
  assert.equal(items[0].article, 'A-100');
  assert.equal(items[0].tnvedCode, '8504409500');
  assert.equal(items[0].manufacturer, 'Factory Ltd');
});
