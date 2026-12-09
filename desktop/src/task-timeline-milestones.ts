type Row = { kind: string; seq: number };
export function timelineMilestones(rows: readonly Row[]) {
  const seen = new Map<number, number>();
  for (const row of rows) seen.set(row.seq, (seen.get(row.seq) ?? 0) + 1);
  const first = (kind: string) => rows.findIndex(row => row.kind === kind && seen.get(row.seq) === 1);
  let terminal = -1;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!;
    if (seen.get(row.seq) === 1 && ["completed", "failed", "cancelled"].includes(row.kind)) { terminal = i; break; }
  }
  return [
    { index: first("accepted"), label: "定位首次接收" },
    { index: first("waiting"), label: "定位首次等待" },
    { index: terminal, label: "定位终态事件" },
  ].flatMap(({index,label}) => index >= 0 ? [{ index, label, seq: rows[index]!.seq }] : []);
}
