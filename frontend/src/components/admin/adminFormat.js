// "12 · 40%": a count with its share of a total, so a proportion reads at a glance as the numbers
// grow. A zero or missing total shows the count alone rather than dividing by it.
export function share(count, total) {
  if (!total) return `${count}`;
  return `${count} · ${Math.round((count / total) * 100)}%`;
}

// "java.sql.SQLTimeoutException" -> "SQLTimeoutException"; the full name stays in the title.
export function shortClassName(name) {
  if (!name) return '—';
  const dot = name.lastIndexOf('.');
  return dot < 0 ? name : name.slice(dot + 1);
}
