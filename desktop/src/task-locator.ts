import type { AuditBookmark } from "./AuditBookmarks";

const tag = "ma-relay-task/v1";
const maxField = 256;
export const maxTaskLocatorLength = 1600;
const allowed = /^[A-Za-z0-9._:@-]+$/;
type LocatorIds = readonly [string, string, string, string, string, string];

function valid(value: unknown): value is string {
  return typeof value === "string" && value.length <= maxField && allowed.test(value);
}
function validIds(values: unknown): values is LocatorIds {
  return Array.isArray(values) && values.length === 6 && values.every(valid);
}
export function encodeTaskLocator(value: AuditBookmark): string | null {
  const ids = value.slice(1);
  return validIds(ids) ? JSON.stringify([tag, ...ids]) : null;
}
export function decodeTaskLocator(input: string, directory: string): AuditBookmark | null {
  if (!directory || input.length > maxTaskLocatorLength) return null;
  const raw = input.trim();
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value) || value[0] !== tag) return null;
    const ids: unknown = value.slice(1);
    return validIds(ids) && JSON.stringify([tag, ...ids]) === raw ? [directory, ...ids] : null;
  } catch {
    return null;
  }
}
