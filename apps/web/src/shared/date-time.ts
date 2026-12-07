export function localDateTime(instant: Date) {
  return new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

export function readLocalDateTime(value: string, label: string, initial?: Date) {
  const wallTime = value.length === 16 ? value + ":00" : value;
  if (initial && wallTime === localDateTime(initial)) return initial;
  const date = new Date(wallTime);
  if (Number.isNaN(date.valueOf()) || localDateTime(date) !== wallTime) {
    throw new Error(`Enter a valid ${label} in your time zone.`);
  }
  return date;
}
