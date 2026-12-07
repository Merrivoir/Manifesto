function round(value, precision) {
  const factor = 10 ** precision;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function distributeTotal(totalValue, parts, precision = 3) {
  const count = Number(parts);
  const total = Number(totalValue) || 0;
  if (!Number.isInteger(count) || count <= 0) return [];

  const base = round(total / count, precision);
  const values = Array.from({ length: count }, () => base);
  const used = round(base * (count - 1), precision);
  values[count - 1] = round(total - used, precision);
  return values;
}

function distributeIntegerTotal(totalValue, parts) {
  const count = Number(parts);
  const total = Math.max(0, Math.trunc(Number(totalValue) || 0));
  if (!Number.isInteger(count) || count <= 0) return [];

  const base = Math.floor(total / count);
  const remainder = total % count;
  return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0));
}

module.exports = { distributeTotal, distributeIntegerTotal };
