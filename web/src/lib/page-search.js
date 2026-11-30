export function matchesPageSearch(query, ...values) {
  const text = values.join(' ').toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(term => text.includes(term));
}
