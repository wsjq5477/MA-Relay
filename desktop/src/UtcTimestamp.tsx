const zonedTimestamp = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export function formatUtcTimestamp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const wall = zonedTimestamp.exec(value)?.[1];
  if (wall && value) {
    // Reject impossible calendar dates that Date would silently roll forward.
    const calendar = new Date(wall + "Z");
    const timestamp = Date.parse(value);
    if (Number.isFinite(timestamp) && Number.isFinite(calendar.valueOf()) &&
        calendar.toISOString().slice(0, 19) === wall) {
      return new Date(timestamp).toISOString();
    }
  }
  return null;
}

export function UtcTimestamp({ value }: { value?: string | null }) {
  const formatted = formatUtcTimestamp(value);
  return formatted ? <time dateTime={value ?? undefined}>{formatted}</time> : <span>不可用</span>;
}
