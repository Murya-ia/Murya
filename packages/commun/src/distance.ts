/** Nombre de lettres à changer pour passer d'un mot à l'autre, ou plus de `max`. */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  // Le début et la fin en commun ne comptent pas : presque tous les mots se règlent ici.
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const m = endA - start;
  const n = endB - start;
  if (m === 0 || n === 0) return m + n;
  if (m === 1 && n === 1) return 1;
  // Ce qui reste diffère à ses deux bouts : au moins deux lettres à changer.
  if (max < 2) return max + 1;
  let row = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const next = [i];
    for (let j = 1; j <= n; j++) {
      const change = row[j - 1]! + (a[start + i - 1] === b[start + j - 1] ? 0 : 1);
      next.push(Math.min(change, row[j]! + 1, next[j - 1]! + 1));
    }
    if (Math.min(...next) > max) return max + 1;
    row = next;
  }
  return row[n]!;
}
