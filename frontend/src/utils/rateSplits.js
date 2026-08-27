export function calculateSplitRate(parts = []) {
  const valid = parts.map(part => ({ weight: Number(part.weight), rate: Number(part.rate) })).filter(part => Number.isFinite(part.weight) && part.weight > 0 && Number.isFinite(part.rate) && part.rate > 0);
  const totalWeight = valid.reduce((sum, part) => sum + part.weight, 0);
  const totalValue = valid.reduce((sum, part) => sum + part.weight * part.rate, 0);
  return { totalWeight, totalValue, averageRate: totalWeight > 0 ? totalValue / totalWeight : 0, validCount: valid.length };
}

export function serializeRateSplits(parts = []) {
  return parts.map(part => ({ weight: Math.max(0, Number(part.weight) || 0), rate: Math.max(0, Number(part.rate) || 0) }));
}
