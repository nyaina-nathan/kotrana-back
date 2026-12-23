export function toUtcDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isValidDateOnly(value: string): boolean {
  const date = toUtcDate(value);
  return !Number.isNaN(date.getTime()) && formatUtcDate(date) === value;
}
