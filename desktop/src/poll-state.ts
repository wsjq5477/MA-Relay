// IPC returns fresh JSON objects on each poll. Reuse unchanged branches so
// status reads do not invalidate every node, history row and graph draft.
// All fields, including timestamps, errors and unknown occupancy, remain exact.
export function shareUnchanged<T>(previous: T, incoming: T): T {
  if (Object.is(previous, incoming)) return previous;
  if (!previous || !incoming || typeof previous !== "object" || typeof incoming !== "object") return incoming;
  const arrayLength = Array.isArray(incoming) ? incoming.length : undefined;
  if (Array.isArray(previous) !== (arrayLength !== undefined)) return incoming;

  const old = previous as Record<string, unknown>;
  const next = incoming as Record<string, unknown>;
  const keys = Object.keys(next);
  const sameSize =
    keys.length === Object.keys(old).length &&
    (arrayLength === undefined || old.length === arrayLength);
  let result: Record<string, unknown> | undefined;

  for (const key of keys) {
    const hasOld = Object.hasOwn(old, key);
    const oldValue = hasOld ? old[key] : undefined;
    const value = hasOld ? shareUnchanged(oldValue, next[key]) : next[key];

    if (!result && (!sameSize || !hasOld || !Object.is(value, oldValue))) {
      result = arrayLength === undefined
        ? {}
        : (new Array<unknown>(arrayLength) as unknown as Record<string, unknown>);
      // Every earlier key matched an own value on the previous snapshot.
      for (const previousKey of keys) {
        if (previousKey === key) break;
        writeField(result, previousKey, old[previousKey]);
      }
    }
    if (result) writeField(result, key, value);
  }

  if (result) return result as T;
  return sameSize ? previous : incoming;
}

function writeField(target: Record<string, unknown>, key: string, value: unknown) {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}
