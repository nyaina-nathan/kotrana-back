const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_RANGE_DAYS = 30;

export interface ResolvedActivityRange {
  from: string;
  to: string;
}

export function toUtcDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addUtcDays(value: string, days: number): string {
  return formatUtcDate(new Date(toUtcDate(value).getTime() + days * DAY_MS));
}

export function resolveActivityRange(
  query: { from?: string; to?: string },
  today: string = formatUtcDate(new Date()),
): ResolvedActivityRange {
  if (query.from && query.to) {
    return { from: query.from, to: query.to };
  }
  if (query.from) {
    return { from: query.from, to: today };
  }
  if (query.to) {
    return {
      from: addUtcDays(query.to, -(DEFAULT_RANGE_DAYS - 1)),
      to: query.to,
    };
  }
  return {
    from: addUtcDays(today, -(DEFAULT_RANGE_DAYS - 1)),
    to: today,
  };
}

export function listUtcDays(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addUtcDays(day, 1)) {
    days.push(day);
  }
  return days;
}
