const { ITEM_STATUS } = require('../requests/workflow.constants');

function assignDefined(target, source) {
  Object.entries(source).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') target[key] = value;
  });
  return target;
}

function buildAiItemUpdate(resultData, productReference = null) {
  const update = assignDefined({
    status: productReference ? ITEM_STATUS.AI_LINKED : ITEM_STATUS.AI_PROCESSED,
    productId: productReference?.id || null
  }, {
    tnvedCode: resultData?.tnvedCode,
    productName: resultData?.productName,
    description31: resultData?.description31,
    netWeightPerPiece: resultData?.weightPiece
  });

  if (!productReference) return update;

  return assignDefined(update, {
    tnvedCode: productReference.tnvedCode,
    productName: productReference.name,
    description31: productReference.description31,
    manufacturer: productReference.manufacturer,
    trademark: productReference.trademark,
    model: productReference.model,
    article: productReference.article,
    ccNumber: productReference.ccNumber,
    ccDateFrom: productReference.ccDateFrom,
    ccDateTo: productReference.ccDateTo,
    dcNumber: productReference.dcNumber,
    dcDateFrom: productReference.dcDateFrom,
    dcDateTo: productReference.dcDateTo,
    netWeightPerPiece: productReference.weightPerPiece
  });
}

module.exports = { buildAiItemUpdate };
