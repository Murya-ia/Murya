// Quel téléphone, quel navigateur ? Seulement pour aider la personne quand le micro ne marche pas
// ici : on ne garde rien et on n'envoie rien.

export type PhoneKind = 'android' | 'iphone' | 'autre';

export function phoneKind(
  ua = navigator.userAgent,
  touchPoints = navigator.maxTouchPoints,
): PhoneKind {
  if (/Android/i.test(ua)) return 'android';
  // Un iPad se présente comme un Mac : son écran tactile le trahit.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return 'iphone';
  return 'autre';
}

const HOST_APPS: [RegExp, string][] = [
  [/Messenger|Orca-/i, 'Messenger'],
  [/FBAN|FBAV|FB_IAB/, 'Facebook'],
  [/Instagram/, 'Instagram'],
  [/TikTok|musical_ly|Bytedance|trill_/i, 'TikTok'],
  [/Snapchat/, 'Snapchat'],
];

/**
 * Application qui affiche la page dans sa propre fenêtre (lien touché dans Facebook, TikTok…). Le
 * micro y est souvent interdit, et rien n'y est gardé pour la prochaine fois.
 */
export function hostApp(ua = navigator.userAgent): string | null {
  return HOST_APPS.find(([pattern]) => pattern.test(ua))?.[1] ?? null;
}

/** Nom du navigateur sur iPhone, tel qu'il est écrit dans ses Réglages. */
export function iphoneBrowser(ua = navigator.userAgent): string {
  if (/CriOS/.test(ua)) return 'Chrome';
  if (/FxiOS/.test(ua)) return 'Firefox';
  return hostApp(ua) ?? 'Safari';
}

/** Déjà dans le vrai Chrome : inutile de proposer de l'ouvrir. */
export function isChrome(): boolean {
  const { userAgentData } = navigator as Navigator & {
    userAgentData?: { brands?: { brand: string }[] };
  };
  return userAgentData?.brands?.some(({ brand }) => brand === 'Google Chrome') ?? false;
}

/** Le navigateur à conseiller : c'est là que tout marche. */
export function goodBrowser(kind: PhoneKind = phoneKind()): string {
  return kind === 'iphone' ? 'Safari' : 'Chrome';
}

/**
 * Lien Android qui ouvre la page directement dans Chrome, depuis n'importe quelle application (et le
 * Play Store si Chrome n'est pas là). L'iPhone n'a pas d'équivalent.
 */
export function openInChrome(link: string): string {
  const store = 'https://play.google.com/store/apps/details?id=com.android.chrome';
  return `${link.replace(/^https?:/, 'intent:')}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(store)};end`;
}

export function canRecord(): boolean {
  return typeof navigator.mediaDevices?.getUserMedia === 'function';
}
