export function batchLabel(count) {
  if (!count) return "未选择";
  const batches = Math.floor(count / 20) + 1;
  return batches + " 批";
}
