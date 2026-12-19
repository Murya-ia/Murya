// Mascotte Murya : une petite gazelle (décision d'Ousmane) pour rendre l'enregistrement plus
// agréable. Décorative : aria-hidden, elle n'ajoute rien pour les lecteurs d'écran.
//   - `humeur` change l'expression (yeux / bouche) : accueil, encouragement, repos.
//   - `taille` = hauteur en pixels.
// Couleurs dans la teinte sable + vert de la marque (var(--vert)).

export type HumeurMascotte = 'salut' | 'bravo' | 'repos';

export function Mascotte({
  humeur = 'salut',
  taille = 120,
}: {
  humeur?: HumeurMascotte;
  taille?: number;
}) {
  return (
    <svg
      width={(taille * 128) / 150}
      height={taille}
      viewBox="0 0 128 150"
      fill="none"
      role="img"
      aria-hidden="true"
      className="mascotte"
    >
      {/* Cornes annelées, courbées vers l'arrière */}
      <g stroke="#7A5330" strokeWidth="6" strokeLinecap="round" fill="none">
        <path d="M50 46 C 40 28 38 16 44 6" />
        <path d="M78 46 C 88 28 90 16 84 6" />
      </g>
      <g stroke="#9A6B3E" strokeWidth="2" strokeLinecap="round" fill="none" opacity="0.8">
        <path d="M47 38 l7 -3 M44 30 l7 -3 M43 22 l7 -3" />
        <path d="M81 38 l-7 -3 M84 30 l-7 -3 M85 22 l-7 -3" />
      </g>

      {/* Oreilles */}
      <ellipse cx="30" cy="66" rx="14" ry="9" transform="rotate(-28 30 66)" fill="#C98F55" />
      <ellipse cx="98" cy="66" rx="14" ry="9" transform="rotate(28 98 66)" fill="#C98F55" />
      <ellipse cx="32" cy="66" rx="7" ry="4.5" transform="rotate(-28 32 66)" fill="#F3E4CC" />
      <ellipse cx="96" cy="66" rx="7" ry="4.5" transform="rotate(28 96 66)" fill="#F3E4CC" />

      {/* Tête */}
      <path
        d="M64 42 C 90 42 99 64 95 92 C 92 116 80 132 64 132 C 48 132 36 116 33 92 C 29 64 38 42 64 42 Z"
        fill="#E3B680"
      />
      {/* Joues / museau plus clairs */}
      <path
        d="M64 78 C 80 78 88 92 86 106 C 84 120 75 130 64 130 C 53 130 44 120 42 106 C 40 92 48 78 64 78 Z"
        fill="#F3E4CC"
      />

      {/* Yeux + bouche selon l'humeur */}
      {humeur === 'bravo' ? (
        <g stroke="#3B2A1E" strokeWidth="4" strokeLinecap="round" fill="none">
          <path d="M44 84 q6 -7 12 0" />
          <path d="M72 84 q6 -7 12 0" />
          <path d="M55 110 q9 8 18 0" />
        </g>
      ) : humeur === 'repos' ? (
        <g stroke="#3B2A1E" strokeWidth="4" strokeLinecap="round" fill="none">
          <path d="M44 86 q6 5 12 0" />
          <path d="M72 86 q6 5 12 0" />
          <path d="M58 112 q6 3 12 0" />
        </g>
      ) : (
        <>
          <circle cx="50" cy="86" r="6" fill="#3B2A1E" />
          <circle cx="78" cy="86" r="6" fill="#3B2A1E" />
          <circle cx="52" cy="84" r="2" fill="#fff" />
          <circle cx="80" cy="84" r="2" fill="#fff" />
          <path
            d="M57 110 q7 5 14 0"
            stroke="#3B2A1E"
            strokeWidth="3.5"
            strokeLinecap="round"
            fill="none"
          />
        </>
      )}

      {/* Marques faciales sombres (de l'œil vers le nez) */}
      <path
        d="M50 94 L59 116"
        stroke="#C98F55"
        strokeWidth="2.5"
        strokeLinecap="round"
        opacity="0.6"
      />
      <path
        d="M78 94 L69 116"
        stroke="#C98F55"
        strokeWidth="2.5"
        strokeLinecap="round"
        opacity="0.6"
      />
      {/* Nez */}
      <ellipse cx="64" cy="118" rx="6" ry="4.5" fill="#3B2A1E" />

      {/* Petit foulard vert (marque Murya) */}
      <path d="M46 130 q18 10 36 0 l-4 10 q-14 7 -28 0 Z" fill="var(--vert)" />
    </svg>
  );
}
