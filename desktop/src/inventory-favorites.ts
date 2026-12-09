import { useEffect, useState } from "react";

type Favorite = { machineId: string; nodeId: string };
type Store = { scope: string; favorites: Favorite[]; unavailable: boolean };
const limit = 32;
const identity = (value: unknown): value is string => typeof value === "string" &&
  value.length <= 400 && value.trim() !== "" && !/[\u0000-\u001f\u007f]/.test(value);
export const favoriteKey = (entry: Favorite) => JSON.stringify([entry.machineId, entry.nodeId]);
const keyFor = (scope: string) => "agentbridge.inventory.favorites.v1:" + scope;

function parse(raw: string | null): Favorite[] | null {
  if (raw === null) return [];
  if (raw.length > 45000) return null;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return null; }
  if (!Array.isArray(data) || data.length > limit) return null;
  const seen = new Set<string>();
  const items: Favorite[] = [];
  for (const value of data) {
    if (!Array.isArray(value) || value.length !== 2 || !identity(value[0]) || !identity(value[1])) return null;
    const item = { machineId: value[0], nodeId: value[1] };
    const key = favoriteKey(item);
    if (seen.has(key)) return null;
    seen.add(key);
    items.push(item);
  }
  return items;
}

function load(scope: string): Store {
  if (!scope) return { scope, favorites: [], unavailable: true };
  try {
    const favorites = parse(localStorage.getItem(keyFor(scope)));
    return { scope, favorites: favorites ?? [], unavailable: favorites === null };
  } catch { return { scope, favorites: [], unavailable: true }; }
}

export function useInventoryFavorites(scope: string) {
  const [state, setState] = useState<Store>(() => load(scope));
  const [message, setMessage] = useState<{ scope: string; text: string } | null>(null);
  const value = state.scope === scope ? state : { scope, favorites: [], unavailable: true };

  useEffect(() => {
    setState(load(scope));
    function changed(event: StorageEvent) {
      if (event.key === keyFor(scope) || event.key === null) setState(load(scope));
    }
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [scope]);

  function toggle(row: Favorite): boolean {
    if (!scope || !identity(row.machineId) || !identity(row.nodeId)) return false;
    const current = load(scope);
    const key = favoriteKey(row);
    const exists = current.favorites.some(favorite => favoriteKey(favorite) === key);
    if (current.unavailable) {
      setState(current);
      setMessage({ scope, text: "无法安全读取收藏，未修改原记录。" });
      return false;
    }
    if (!exists && current.favorites.length >= limit) {
      setMessage({ scope, text: "收藏已满，请先取消一项。" });
      return false;
    }
    const favorites = exists ? current.favorites.filter(favorite => favoriteKey(favorite) !== key)
      : [...current.favorites, { machineId: row.machineId, nodeId: row.nodeId }];
    try {
      localStorage.setItem(keyFor(scope), JSON.stringify(favorites.map(item => [item.machineId, item.nodeId])));
      setState({ scope, favorites, unavailable: false });
      setMessage({ scope, text: exists ? "已取消收藏。" : "已收藏此 Agent。" });
      return true;
    } catch {
      setMessage({ scope, text: "收藏未保存，无法写入本机偏好。" });
      return false;
    }
  }

  return { ...value, toggle, message: message && message.scope === scope ? message.text : "" };
}
