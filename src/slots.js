export function findFreeSlot({ events, rangeStart, rangeEnd, durationMs, preferredStart, preferredEnd }) {
  const rangeFrom = rangeStart.getTime();
  const rangeTo = rangeEnd.getTime();
  if (preferredStart && preferredEnd) {
    const from = preferredStart.getTime();
    const to = preferredEnd.getTime();
    if (from >= rangeFrom && to <= rangeTo && to > from && !overlaps(events, from, to)) {
      return { start: new Date(from), end: new Date(to), moved: false };
    }
  }

  let cursor = Math.max((preferredStart || rangeStart).getTime(), rangeFrom);
  const busy = events
    .map((event) => [event.start.getTime(), event.end.getTime()])
    .filter(([start, end]) => end > rangeFrom && start < rangeTo)
    .sort((a, b) => a[0] - b[0]);

  for (const [start, end] of busy) {
    if (end <= cursor) continue;
    if (start - cursor >= durationMs && cursor + durationMs <= rangeTo) {
      return placed(cursor, durationMs, preferredStart, rangeFrom);
    }
    cursor = Math.max(cursor, end);
  }

  if (cursor + durationMs <= rangeTo) {
    return placed(cursor, durationMs, preferredStart, rangeFrom);
  }
  return null;
}

function placed(cursor, durationMs, preferredStart, rangeFrom) {
  const start = new Date(cursor);
  const preferred = preferredStart?.getTime();
  const moved = preferred != null && preferred >= rangeFrom && preferred !== cursor;
  return { start, end: new Date(cursor + durationMs), moved };
}

function overlaps(events, start, end) {
  return events.some((event) => event.start.getTime() < end && event.end.getTime() > start);
}
