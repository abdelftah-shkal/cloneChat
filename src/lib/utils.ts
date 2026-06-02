export function uid(prefix = "id") {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function truncate(text: string, limit = 60) {
  if (text.length <= limit) {
    return text;
  }

  return `${text.slice(0, limit - 1)}…`;
}

export function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}
