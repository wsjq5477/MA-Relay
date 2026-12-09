import { useCallback, useEffect, useState } from "react";

function readMachinePins(key: string): string[] | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return [];
    const ids: unknown = JSON.parse(raw);
    if (
      !Array.isArray(ids) ||
      ids.length > 4 ||
      !ids.every(id => typeof id === "string" && id.length > 0 && id.length <= 256 && id.trim() === id && id !== "all") ||
      new Set(ids).size !== ids.length
    ) return null;
    return ids;
  } catch {
    return null;
  }
}

export default function MachinePins({
  directory, machines, ready, machineFilter, onSelect,
}: {
  directory: string;
  machines: readonly { machineId: string; name: string }[];
  ready: boolean;
  machineFilter: string;
  onSelect: (id: string) => void;
}) {
  const key = "agentbridge.machine-pins.v1:" + JSON.stringify(directory);
  const [pins, setPins] = useState(() => readMachinePins(key));
  const [knownNames, setKnownNames] = useState<{
    key: string;
    names: ReadonlyMap<string, string>;
  }>(() => ({ key, names: new Map() }));
  const matches = useCallback((id: string) =>
    machines.filter(machine => machine.machineId === id), [machines]);
  const canPin = ready && machineFilter !== "" && machineFilter !== "all" &&
    matches(machineFilter).length === 1;

  useEffect(() => {
    if (!ready || pins === null) return;
    setKnownNames(previous => {
      const previousNames = previous.key === key ? previous.names : undefined;
      const names = new Map<string, string>();
      for (const id of pins) {
        const candidates = matches(id);
        const name = candidates.length === 1 ? candidates[0]?.name : previousNames?.get(id);
        if (name !== undefined) names.set(id, name);
      }
      return { key, names };
    });
  }, [key, matches, pins, ready]);

  function changePin(id: string, add: boolean) {
    const current = readMachinePins(key);
    if (current === null) {
      setPins(null);
      return;
    }
    if (add && (!canPin || id !== machineFilter ||
      current.length >= 4 || current.includes(id))) {
      setPins(current);
      return;
    }
    const next = add ? [...current, id] : current.filter(pin => pin !== id);
    if (next.length !== current.length) {
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        setPins(null);
        return;
      }
    }
    setPins(next);
  }

  if (pins === null) return <span role="status">固定机器存储不可用</span>;

  const pinEntries = pins.map(id => {
    const candidates = ready ? matches(id) : [];
    return { id, candidates, machine: candidates.length === 1 ? candidates[0] : undefined };
  });
  const selectableCount = pinEntries.filter(({ machine }) => machine !== undefined).length;
  const unconfirmedCount = pinEntries.length - selectableCount;

  return (
    <details className="machine-pins"><summary>
      常用机器{pins.length > 0 && `（可选 ${selectableCount}，待确认 ${unconfirmedCount}）`}
    </summary><div role="group" aria-label="固定机器">
      {unconfirmedCount > 0 && (
        <p>待确认项会继续保留。如不再需要，请使用对应的「取消固定」。</p>
      )}
      {pinEntries.map(({ id, candidates, machine }) => {
        const knownName = knownNames.key === key ? knownNames.names.get(id) : undefined;
        const hasNamesake = ready && candidates.length === 0 && knownName !== undefined &&
          machines.some(candidate => candidate.name === knownName);
        const status = !ready ? "机器清单未更新，状态未知"
          : candidates.length > 1 ? "机器 ID 重复"
          : hasNamesake ? "原 ID 已不在当前机器清单，发现同名机器（ID 不同）"
          : "已不在当前机器清单";
        const label = machine ? `${machine.name} (${id})` : `${id} (${status})`;
        return (
          <span key={id}>
            <button
              className="btn small" type="button"
              disabled={!machine}
              aria-pressed={Boolean(machine) && machineFilter === id}
              onClick={() => { if (machine) onSelect(id); }}
            >
              {label}
            </button>
            <button
              type="button"
              aria-label={`取消固定 ${id}`}
              onClick={() => changePin(id, false)}
            >
              取消固定
            </button>
          </span>
        );
      })}
      {canPin && !pins.includes(machineFilter) && (
        <button
          type="button"
          disabled={pins.length >= 4}
          onClick={() => changePin(machineFilter, true)}
        >
          {pins.length >= 4 ? "已固定 4 台机器" : "固定当前机器"}
        </button>
      )}
    </div></details>
  );
}
