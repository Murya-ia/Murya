import { describe, expect, it } from 'vitest';
import { hostApp, iphoneBrowser, openInChrome, phoneKind } from './phone';

const ANDROID = 'Mozilla/5.0 (Linux; Android 10; itel A56) AppleWebKit/537.36 (KHTML, like Gecko)';
const CHROME = `${ANDROID} Chrome/120.0.0.0 Mobile Safari/537.36`;
const FACEBOOK = `${ANDROID} Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/440.0.0.30.110;]`;
const TIKTOK = `${ANDROID} Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 trill_330603 BytedanceWebview/d8a21c6`;
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15';
const SAFARI = `${IPHONE} (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1`;
const INSTAGRAM = `${IPHONE} (KHTML, like Gecko) Mobile/21E219 Instagram 330.0.0.40.92`;
const IPHONE_CHROME = `${IPHONE} (KHTML, like Gecko) CriOS/124.0 Mobile/15E148 Safari/604.1`;
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';

describe('téléphone et navigateur', () => {
  it('reconnaît Android, iPhone, iPad et ordinateur', () => {
    expect([CHROME, FACEBOOK].map((ua) => phoneKind(ua, 5))).toEqual(['android', 'android']);
    expect([SAFARI, INSTAGRAM].map((ua) => phoneKind(ua, 5))).toEqual(['iphone', 'iphone']);
    expect(phoneKind(MAC, 5)).toBe('iphone'); // iPad
    expect(phoneKind(MAC, 0)).toBe('autre');
  });

  it('reconnaît une page ouverte dans une application, jamais un vrai navigateur', () => {
    expect(hostApp(FACEBOOK)).toBe('Facebook');
    expect(hostApp(TIKTOK)).toBe('TikTok');
    expect(hostApp(INSTAGRAM)).toBe('Instagram');
    for (const ua of [CHROME, SAFARI, IPHONE_CHROME, MAC]) expect(hostApp(ua)).toBeNull();
  });

  it('donne le nom à chercher dans les Réglages de l’iPhone', () => {
    expect([SAFARI, IPHONE_CHROME, INSTAGRAM].map((ua) => iphoneBrowser(ua))).toEqual([
      'Safari',
      'Chrome',
      'Instagram',
    ]);
  });

  it('fabrique un lien qui ouvre Chrome sur la même page', () => {
    const link = openInChrome('https://murya.exemple/i/abc');
    expect(link).toMatch(
      /^intent:\/\/murya\.exemple\/i\/abc#Intent;scheme=https;package=com\.android\.chrome;/,
    );
    expect(link).toMatch(/;S\.browser_fallback_url=https%3A%2F%2Fplay\.google\.com[^;]*;end$/);
  });
});
