// Nom de la langue de la voix, dans une consigne : « Dites cette phrase en zarma ».

const NAMES: Partial<Record<string, string>> = {
  dje: 'en zarma',
  kby: 'en kanouri',
  ttq: 'en tamasheq',
  hau: 'en haoussa',
};

export function inLanguage(code: string): string {
  return NAMES[code] ?? 'dans votre langue';
}
