// Lire un mot à voix haute, en gros, avec les sons du zarma : « cuisine » → « kwizin »,
// « chargeur » → « sarzer ». Deux mots écrits autrement mais dits pareil ont la même lecture.
// Une lecture approximative suffit : elle sert à reconnaître un mot, jamais à l'écrire.

const VOWEL = 'aeiouyàâäéèêëîïôöùûü';
/** Fin du mot, avec un « s » du pluriel ou non. */
const END = '(?=s?(?: |$))';
/** Devant une consonne ou à la fin du mot, « an », « in », « on » se disent dans le nez. */
const NASAL = `(?=[^${VOWEL}nmA-Z]|[SZKF]| |$)`;

/** Du français écrit aux sons, dans l'ordre. Une majuscule est un son déjà trouvé : les règles
 *  suivantes n'y touchent plus. Pas de « (?<! », inconnu des vieux iPhone. */
const FRENCH: [RegExp, string][] = [
  ['œu|oeu|œ', 'eu'],
  ['ç', 'S'],
  // Consonnes
  ['([^s ])ti(?=on|el|eu)', '$1Si'],
  ['( |^)e?x(?=[aeiouhéè])', '$1eGZ'],
  ['x(?=c[eiéè])', 'K'],
  ['([uiî])x(?= |$)', '$1'],
  ['x', 'KS'],
  ['ph', 'F'],
  ['ch(?=[rn])', 'K'],
  ['s?ch|sh', 'S'],
  ['th', 't'],
  ['cc(?=[eiéè])', 'KS'],
  ['s?c(?=[eiyéèêëîï])', 'S'],
  ['c?qu|c+k?|q', 'K'],
  ['ge(?=[aoâô])|g(?=[eiyéèêëî])|j', 'Z'],
  ['gu(?=[eiyéèêî])', 'G'],
  ['gn', 'NI'],
  [`([${VOWEL}])s(?=[${VOWEL}])`, '$1Z'],
  ['ss', 'S'],
  // « travail », « bouteille », « famille »
  ['(ou|eu|a|e)ill', '$1Y'],
  ['uill', 'WIY'],
  [`(ou|eu|ue|a|e)il${END}`, '$1Y'],
  ['([vm]|K)ill', '$1Il'],
  [`ill(?=[${VOWEL}])`, 'IY'],
  // Fins de mot
  [`ng${END}`, 'n'],
  [`([aei])nc${END}`, '$1n'],
  [`([^ ])ée?${END}`, '$1E'],
  // Voyelles
  [`oy(?=[${VOWEL}E])`, 'WAY'],
  [`ay(?=[${VOWEL}E])`, 'EY'],
  ['eau|au', 'O'],
  [`oin${NASAL}`, 'WIN'],
  ['o[iî]', 'WA'],
  [`ou(?=[aeiéèêE])(?!es?(?: |$))`, 'W'],
  ['o[uùû]', 'U'],
  [`(?:ain|ein|aim|in|im|yn|ym|un|um)${NASAL}`, 'IN'],
  [`(i|é|y)en${NASAL}`, '$1EN'],
  ['en(?=s? |s?$)', 'EN'],
  [`(?:an|am|en|em)${NASAL}`, 'AN'],
  [`(?:on|om)${NASAL}`, 'ON'],
  // Le « e » de la fin ne s'entend pas, mais il fait dire la consonne d'avant (« course »).
  [`([^ ]{2})e${END}`, "$1'"],
  ['a[iî]|ei', 'E'],
  ['eu', 'E'],
  ['u(?=[iîeéèaêoE])', 'W'],
  ['[uûü]', 'I'],
].map(([pattern, sound]) => [new RegExp(pattern!, 'g'), sound!]);

/** « Crédit », « grand », « dîner » : à la fin, ces lettres ne s'entendent pas toujours. */
const SILENT = /([^ ]{2})(ers?|ez|ets?|[tdpsxz]+)(?= |$)/g;

/** Les mêmes sons des deux côtés : « y » et « i », « mb » et « nb », les lettres doublées. */
const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036fh'’-]/g, '')
    .replace(/m(?=[bpfvt])/g, 'n')
    .replace(/y/g, 'i')
    .replace(/([^ ])\1+/g, '$1');

const spoken = (words: string) =>
  FRENCH.reduce((s, [p, sound]) => s.replace(p, sound), words.toLowerCase().normalize('NFC'));

/** Lit un mot français, ou une liste de mots séparés par des espaces : la fin muette d'abord
 *  (« crédi »), puis dite (« crédit », comme dans « crédito »). */
export function readFrench(words: string): [string, string] {
  const s = spoken(words);
  const muted = s.replace(
    SILENT,
    (_, start: string, end: string) => start + (end.startsWith('e') ? 'E' : ''),
  );
  return [fold(muted), fold(s.replace(/([^ ]{2})s(?= |$)/g, '$1'))];
}

/** Lit un mot écrit avec les lettres de la langue : « vwazin », « sarjer ». */
export const readLocal = (word: string) =>
  fold(
    word
      .toLowerCase()
      .normalize('NFC')
      .replace(/ŋ|ng(?![aeiou])/g, 'n')
      .replace(/ɲ/g, 'ni')
      .replace(/ph/g, 'f')
      .replace(/t?ch|sh|c/g, 's')
      .replace(/j/g, 'z')
      .replace(/q/g, 'k')
      .replace(/x/g, 'ks')
      .replace(/ou/g, 'u'),
  );
