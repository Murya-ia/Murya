// À importer en premier : ce qui manque aux navigateurs de 2016 à 2021 (Chrome 53, Safari 11), que
// beaucoup de téléphones ont encore. La syntaxe, elle, est convertie au build (vite.config.ts).
// Seulement ce que nos apps et leurs bibliothèques utilisent : chaque Ko compte en 3G.

type AnyFunction = (this: never, ...args: never[]) => unknown;

/** Ajoute ce qui est absent, sans jamais toucher à ce que le navigateur a déjà. */
function add(target: object, name: string, value: AnyFunction | Window): void {
  if (name in target) return;
  Object.defineProperty(target, name, { value, configurable: true, writable: true });
}

add(window, 'globalThis', window);
add(Promise.prototype, 'finally', function (this: Promise<unknown>, done: () => void) {
  return this.then(
    (value) => Promise.resolve(done()).then(() => value),
    (error: unknown) =>
      Promise.resolve(done()).then(() => {
        throw error;
      }),
  );
});
add(Promise, 'allSettled', (promises: unknown[]) =>
  Promise.all(
    promises.map((p) =>
      Promise.resolve(p).then(
        (value) => ({ status: 'fulfilled', value }),
        (reason: unknown) => ({ status: 'rejected', reason }),
      ),
    ),
  ),
);
add(Object, 'values', (o: Record<string, unknown>) => Object.keys(o).map((k) => o[k]));
add(Object, 'entries', (o: Record<string, unknown>) => Object.keys(o).map((k) => [k, o[k]]));
add(Object, 'fromEntries', (entries: Iterable<[string, unknown]>) => {
  const o: Record<string, unknown> = {};
  for (const [key, value] of Array.from(entries)) o[key] = value;
  return o;
});
add(Array.prototype, 'flatMap', function (this: unknown[], f: (x: unknown, i: number) => unknown) {
  return ([] as unknown[]).concat(...this.map(f));
});
add(String.prototype, 'padStart', function (this: string, length: number, fill = ' ') {
  const missing = Math.max(0, length - this.length);
  return fill.repeat(missing).slice(0, missing) + this;
});

/** Chrome d'avant 2020 et Safari d'avant 2021 collent les éléments : la classe « sans-gap » permet
 * aux styles de les espacer autrement. */
function hasFlexGap(): boolean {
  const box = document.createElement('div');
  box.style.cssText =
    'position:absolute;visibility:hidden;display:flex;flex-direction:column;row-gap:1px';
  box.appendChild(document.createElement('div'));
  box.appendChild(document.createElement('div'));
  document.body.appendChild(box);
  const works = box.scrollHeight === 1;
  document.body.removeChild(box);
  return works;
}

if (!hasFlexGap()) document.documentElement.classList.add('sans-gap');
