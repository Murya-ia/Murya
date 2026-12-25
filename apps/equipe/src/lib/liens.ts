// Adresses de l'appli des volontaires, et messages prêts à envoyer avec un lien.

import type { Language } from '../supabase';

/** Adresse publique : toute personne qui l'ouvre peut participer, sans compte. */
export const PUBLIC_LINK = import.meta.env.VITE_VOICE_APP_URL ?? 'http://localhost:5173';

/** Langue de l'inscription libre (sans lien de groupe). Un lien de groupe donne la sienne. */
export const PUBLIC_LANGUAGE = 'dje';

export const personalLink = (token: string) => `${PUBLIC_LINK}/i/${token}`;
export const groupLink = (code: string) => `${PUBLIC_LINK}/g/${code}`;

/** Objectif tapé dans un champ : null s'il est vide, undefined s'il n'est pas valable. */
export function readGoal(typed: string): number | null | undefined {
  if (typed.trim() === '') return null;
  const goal = Number(typed);
  return Number.isInteger(goal) && goal >= 1 && goal <= 1_000_000 ? goal : undefined;
}

/** Message pour un groupe WhatsApp, une classe, une association (ou avec le lien public). */
export function groupMessage(link: string, language: Language): string {
  return (
    `Bonjour ! Nous construisons Murya, une intelligence artificielle qui parlera les langues ` +
    `africaines. Elle apprend en écoutant des gens comme vous : avec votre téléphone, vous ` +
    `dites de petites phrases en ${language.name_fr.toLowerCase()}. Pas de compte à créer, et ` +
    `vous vous arrêtez quand vous voulez.\n\n` +
    `Pour participer, touchez ce lien : ${link}`
  );
}

export function personalMessage(link: string): string {
  return (
    `Bonjour ! Merci d'accepter de prêter votre voix à Murya, l'IA qui parle les langues ` +
    `locales africaines. ` +
    `Voici votre lien personnel (ne le partagez avec personne) : ${link}`
  );
}
