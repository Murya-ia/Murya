// « Votre collection » : des objets du Niger (l'artisanat dessiné pour e-citoyen communauté) qui se
// découvrent au fil des phrases. Pour le plaisir : rien à échanger, rien à payer.

import type { ReactNode } from 'react';
import { useT, type TextKey } from '../i18n/i18n';
import { Icon } from './icons';

const DESSINS = {
  croix: (
    <>
      <circle cx="32" cy="10" r="6.5" fill="none" stroke="#C9D1D8" strokeWidth="3.6" />
      <circle cx="32" cy="10" r="6.5" fill="none" stroke="#6F7E89" strokeWidth=".8" opacity=".6" />
      <path
        fillRule="evenodd"
        d="M32 17c-4 0-6.8 2.7-6.8 5.4H13l-5.4-5.4v17.6l5.4-5.4h12.2c0 6 1 12 2 17l4.8 9.4 4.8-9.4c1-5 2-11 2-17H51l5.4 5.4V17L51 22.4H38.8c0-2.7-2.8-5.4-6.8-5.4ZM32 34c-1.8 0-2.8 3-2.8 6.5s1 6.3 2.8 8.5c1.8-2.2 2.8-5 2.8-8.5S33.8 34 32 34Z"
        fill="#E3E8EC"
        stroke="#6F7E89"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <g fill="#6F7E89">
        <circle cx="32" cy="27" r="2" />
        <circle cx="20" cy="26.2" r="1.3" />
        <circle cx="44" cy="26.2" r="1.3" />
      </g>
      <path d="M27 25.5h-12M37 25.5h12" stroke="#6F7E89" strokeWidth=".8" />
    </>
  ),
  canari: (
    <>
      <path
        d="M25 10h14v3c0 1 1 2 2 3 9 4 15 12 15 22 0 12-10 20-24 20S8 50 8 38c0-10 6-18 15-22 1-1 2-2 2-3Z"
        fill="#B8642F"
      />
      <path d="M23 8h18v4H23Z" fill="#8E4A20" />
      <path
        d="M12 33c4-3 8 3 12 0s8 3 12 0 8 3 12 0 4 2 5 1"
        fill="none"
        stroke="#6E3414"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <g fill="#6E3414">
        <circle cx="17" cy="42" r="1.3" />
        <circle cx="24" cy="43" r="1.3" />
        <circle cx="31" cy="43.5" r="1.3" />
        <circle cx="38" cy="43" r="1.3" />
        <circle cx="45" cy="42" r="1.3" />
      </g>
      <path
        d="M17 25c-3 4-4 9-3 14"
        stroke="#F0B386"
        strokeWidth="2.6"
        strokeLinecap="round"
        fill="none"
        opacity=".7"
      />
    </>
  ),
  calebasse: (
    <>
      <path d="M6 38c0 13 12 21 26 21s26-8 26-21Z" fill="#DDAA52" />
      <ellipse cx="32" cy="38" rx="26" ry="5" fill="#B9852F" />
      <path
        d="M10 44l5 6 5-6 5 6 5-6 5 6 5-6 5 6 5-6 5 6"
        fill="none"
        stroke="#7B4A1E"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M14 36c0-12 8-21 18-21s18 9 18 21Z" fill="#E0AE52" />
      <path
        d="M19 32c2-7 7-11 13-11s11 4 13 11M23 33c1-5 5-8 9-8s8 3 9 8"
        fill="none"
        stroke="#7B4A1E"
        strokeWidth="1.3"
      />
      <g fill="#7B4A1E">
        <circle cx="32" cy="29" r="1.4" />
        <circle cx="24" cy="54" r="1.2" />
        <circle cx="32" cy="55" r="1.2" />
        <circle cx="40" cy="54" r="1.2" />
      </g>
      <circle cx="32" cy="14" r="2.6" fill="#B5832F" />
    </>
  ),
  chapeau: (
    <>
      <ellipse cx="32" cy="47" rx="29" ry="8" fill="#D6B163" />
      <path d="M8 47c8 4 40 4 48 0" fill="none" stroke="#B48F45" strokeWidth="1.2" />
      <path d="M17 46 32 11l15 35Z" fill="#E8CB88" />
      <path d="M22 34l10 4 10-4M20 40l12 4 12-4" fill="none" stroke="#C9A55C" strokeWidth="1.2" />
      <path d="M28.6 19 32 11l3.4 8Z" fill="#8B3A1E" />
      <path d="M18 42h28" stroke="#8B3A1E" strokeWidth="4" strokeLinecap="round" />
      <g fill="#C62828">
        <path d="M10 48l3-3 3 3Zm38 0 3-3 3 3Z" />
      </g>
      <g fill="#2E7D32">
        <path d="M17 51l3-3 3 3Zm24 0 3-3 3 3Z" />
      </g>
      <path d="M23 43l-4 13m26-13 4 13" stroke="#8B3A1E" strokeWidth="1.4" />
      <circle cx="19" cy="57" r="1.8" fill="#C62828" />
      <circle cx="49" cy="57" r="1.8" fill="#C62828" />
    </>
  ),
  cuir: (
    <>
      <path d="M14 22C14 4 50 4 50 22" fill="none" stroke="#7A2A1E" strokeWidth="3" />
      <path d="M12 22h40v29a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4Z" fill="#B23A2B" />
      <path d="M12 22h40l-7 16H19Z" fill="#8E2A20" />
      <path
        d="M21 26l5 6 6-6 6 6 5-6"
        fill="none"
        stroke="#E9B44C"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M32 40l6 6-6 6-6-6Z" fill="#2E7D32" />
      <path d="M32 43l3 3-3 3-3-3Z" fill="#E9B44C" />
      <path d="M16 42l5 4-5 4Zm32 0-5 4 5 4Z" fill="#E9B44C" />
      <path
        d="M17 55v6m5-6v6m5-6v6m5-6v6m5-6v6m5-6v6m5-6v6"
        stroke="#8E2A20"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </>
  ),
  kaasa: (
    <>
      <path d="M4 12h56" stroke="#7A5532" strokeWidth="3" strokeLinecap="round" />
      <path d="M10 12h44v40H10Z" fill="#F3EFE6" />
      <path d="M10 12h44v4H10Z" fill="#E2DACB" />
      <path d="M10 21h44M10 41h44" stroke="#1F2933" strokeWidth="4" />
      <path d="M10 31h44" stroke="#C62828" strokeWidth="2.6" />
      <path
        d="M12 26l4-3 4 3 4-3 4 3 4-3 4 3 4-3 4 3 4-3 4 3M12 36l4 3 4-3 4 3 4-3 4 3 4-3 4 3 4-3 4 3 4-3"
        fill="none"
        stroke="#1F2933"
        strokeWidth="1.4"
      />
      <path
        d="M11 53v6m4-6v6m4-6v6m4-6v6m4-6v6m4-6v6m4-6v6m4-6v6m4-6v6m4-6v6m4-6v6"
        stroke="#D9D1C1"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </>
  ),
} satisfies Record<string, ReactNode>;

type Objet = keyof typeof DESSINS;

/** Phrases qu'il faut avoir enregistrées, en tout, pour découvrir chaque objet. */
const PALIERS: [Objet, number][] = [
  ['croix', 20],
  ['calebasse', 40],
  ['chapeau', 80],
  ['canari', 140],
  ['cuir', 220],
  ['kaasa', 320],
];

export function Collection({ total }: { total: number }) {
  const t = useT();
  const nom = (objet: Objet) => t(`collection.${objet}` as TextKey);
  const gagnes = PALIERS.filter(([, palier]) => total >= palier);
  const dernier = gagnes[gagnes.length - 1]?.[0];
  const suivant = PALIERS[gagnes.length];
  return (
    <section className="carte collection">
      <h2>{t('collection.titre')}</h2>
      <ul className="objets">
        {PALIERS.map(([objet, palier]) => (
          <li key={objet} className={total < palier ? 'ferme' : objet === dernier ? 'nouveau' : ''}>
            <svg className="objet" viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">
              {DESSINS[objet]}
            </svg>
            {nom(objet)}
            {total < palier && (
              <span className="cadenas">
                <Icon name="cadenas" size={16} />
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="aide">
        {suivant
          ? t(suivant[1] - total === 1 ? 'collection.suivant_une' : 'collection.suivant', {
              n: suivant[1] - total,
              objet: nom(suivant[0]),
            })
          : t('collection.complete')}
      </p>
    </section>
  );
}
