const zonedTimestamp = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export function UtcTimestamp({ value }: { value?: string | null }) {
  const wall = typeof value === "string" ? zonedTimestamp.exec(value)?.[1] : undefined;
  if (wall && value) {
    // Reject impossible calendar dates that Date would silently roll forward.
    const calendar = new Date(wall + "Z");
    const timestamp = Date.parse(value);
    if (Number.isFinite(timestamp) && Number.isFinite(calendar.valueOf()) &&
        calendar.toISOString().slice(0, 19) === wall) {
      return <time dateTime={value}>{new Date(timestamp).toISOString()}</time>;
    }
  }
  return <span>不可用</span>;
}
