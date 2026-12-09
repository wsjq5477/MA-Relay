import {useMemo, useState} from 'react';

type Node = {nodeId: string; machineId: string; name: string};
type Machine = {machineId: string; name: string};
type Props = {
  nodes: readonly Node[];
  machines: readonly Machine[];
  online: boolean;
  saved: {leaderId: string | null; memberIds: readonly string[]};
};
type Scope = {id: string; machineIds: Map<string, string>};

function uniqueBy<T>(items: readonly T[], idOf: (item: T) => string) {
  const index = new Map<string, T | null>();
  for (const item of items) {
    const id = idOf(item);
    index.set(id, index.has(id) ? null : item);
  }
  return index;
}

export function RelationNeighborLens({nodes, machines, saved, online}: Props) {
  const [scope, setScope] = useState<Scope | null>(null);
  const catalog = useMemo(() => {
    const machineIndex = uniqueBy(machines, m => m.machineId);
    const result = new Map<string, {node: Node; machine: Machine}>();
    for (const [id, node] of uniqueBy(nodes, n => n.nodeId)) {
      if (!node) continue;
      const machine = machineIndex.get(node.machineId);
      if (machine) result.set(id, {node, machine});
    }
    return result;
  }, [nodes, machines]);

  function verified(id: string) {
    const entry = catalog.get(id);
    return entry && scope?.machineIds.get(id) === entry.node.machineId
      ? entry
      : undefined;
  }

  const scopeValid = online && !!scope && !!verified(scope.id);
  const outgoing = scope && saved.leaderId === scope.id
    ? [...new Set(saved.memberIds)]
    : [];
  const incoming = scope && saved.leaderId !== null && saved.memberIds.includes(scope.id)
    ? [saved.leaderId]
    : [];

  function direction(label: string, ids: string[]) {
    return <div>
      <strong>{label}</strong>
      {ids.length ? <ul>{ids.map(id => {
        const peer = scopeValid ? verified(id) : undefined;
        return <li key={id} aria-disabled={peer ? undefined : true}>
          {peer
            ? `${peer.machine.name} / ${peer.node.name} (${id})`
            : `${id} · 无法核对节点与机器`}
        </li>;
      })}</ul> : <p>无已保存关系</p>}
    </div>;
  }

  return <section aria-label="已保存的直接关系">
    <label>
      查看节点{' '}
      <select disabled={!online} value={scope?.id ?? ''} onChange={event => {
        const id = event.currentTarget.value;
        setScope(catalog.has(id) ? {
          id,
          machineIds: new Map(Array.from(catalog, ([nodeId, {node}]) =>
            [nodeId, node.machineId] as const)),
        } : null);
      }}>
        <option value="">选择一个节点</option>
        {scope && !verified(scope.id) &&
          <option value={scope.id} disabled>{scope.id} · 无法核对</option>}
        {Array.from(catalog, ([id, {node, machine}]) =>
          <option key={id} value={id}>
            {machine.name} / {node.name} ({id})
          </option>
        ).filter(option => verified(scope?.id ?? '') || option.props.value !== scope?.id)}
      </select>
    </label>
    {!online && <p role="status">当前快照未验证，只显示保留的授权编号。</p>}
    {scope && <>
      {online && !scopeValid && <p role="status">所选节点的机器归属无法核对。清空后可重新选择。</p>}
      {direction('出向', outgoing)}
      {direction('入向', incoming)}
    </>}
  </section>;
}
