import { useState } from "react";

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
  const matches = (id: string) =>
    machines.filter(machine => machine.machineId === id);
  const canPin = ready && machineFilter !== "" && machineFilter !== "all" &&
    matches(machineFilter).length === 1;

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

  return (
    <details className="machine-pins"><summary>常用机器</summary><div role="group" aria-label="固定机器">
      {pins.map(id => {
        const candidates = ready ? matches(id) : [];
        const machine = candidates.length === 1 ? candidates[0] : undefined;
        const status = !ready ? "等待机器清单"
          : candidates.length > 1 ? "机器 ID 重复" : "已不在机器清单";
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
