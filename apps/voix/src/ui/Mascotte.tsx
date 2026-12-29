// La mascotte de Murya : une petite gazelle au foulard vert. Elle réagit à ce que fait la personne
// (elle salue, elle écoute, elle se réjouit, elle se repose). Décorative : rien à lire dedans.
//   - `humeur` change les yeux, la bouche et les gestes ;
//   - `cadre` : en entier, en buste (derrière la pancarte de la phrase), ou la tête seule ;
//   - `taille` = hauteur en pixels.
// Dessinée en SVG : nette partout, quelques Ko, aucune image à télécharger. Les mouvements sont
// dans styles.css (« la gazelle »).

export type HumeurMascotte = 'salut' | 'pret' | 'ecoute' | 'bravo' | 'oups' | 'repos';

const CADRES = {
  entier: { x: -14, y: -38, l: 268, h: 320 },
  buste: { x: -14, y: -38, l: 268, h: 262 },
  tete: { x: -6, y: -38, l: 252, h: 252 },
};

const TRAIT = '#2C170D';
const SABOT = '#4A2A17';

export function Mascotte({
  humeur = 'pret',
  cadre = 'entier',
  taille = 120,
}: {
  humeur?: HumeurMascotte;
  cadre?: keyof typeof CADRES;
  taille?: number;
}) {
  const { x, y, l, h } = CADRES[cadre];
  return (
    <svg
      width={Math.round((taille * l) / h)}
      height={taille}
      viewBox={`${x} ${y} ${l} ${h}`}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-hidden="true"
      className={`mascotte gz-${humeur}`}
    >
      <defs>
        <Degrade id="gz-poil" haut="#F6BC6E" bas="#DD8D3A" />
        <Degrade id="gz-corne" haut="#2E190F" bas="#80502F" />
        <Degrade id="gz-foulard" haut="#34C06F" bas="#0E8A3F" />
        <Degrade id="gz-creme" haut="#FFFAF1" bas="#FBE2BF" />
        <Degrade id="gz-front" haut="#A6562A" bas="#D07A33" />
      </defs>

      {cadre !== 'tete' && (
        <>
          {cadre === 'entier' && humeur === 'salut' && <Bras className="gz-main" />}
          {cadre === 'entier' && humeur === 'bravo' && (
            <>
              <Bras />
              <Miroir>
                <Bras />
              </Miroir>
            </>
          )}
          <path
            d="M96 186C98 220 58 224 50 284H190C182 224 142 220 144 186Z"
            fill="url(#gz-poil)"
          />
          <path
            d="M120 226C99 226 90 254 90 284H150C150 254 141 226 120 226Z"
            fill="url(#gz-creme)"
          />
          {/* Foulard vert, liseré orange en zigzag, et le pan qui pend. */}
          <path
            d="M138 236C153 245 158 262 154 283L130 279C135 263 133 250 127 242Z"
            fill="#0C7A38"
          />
          <path d="M133 270l22 4" stroke="#FFF1DC" strokeWidth="3.6" />
          <path
            d="M80 206C101 221 139 221 160 206C170 214 171 227 164 234C139 251 101 251 76 234C69 227 70 214 80 206Z"
            fill="url(#gz-foulard)"
          />
          <path
            d="M80 224l9 8 10-6 10 9 11-8 11 8 10-9 10 6 9-8"
            stroke="#FFF1DC"
            strokeWidth="3.6"
          />
        </>
      )}

      <g className="gz-tete">
        <g className="gz-oreille">
          <Oreille />
        </g>
        <Miroir>
          <g className="gz-oreille">
            <Oreille />
          </g>
        </Miroir>
        <Corne />
        <Miroir>
          <Corne />
        </Miroir>

        <path
          d="M120 58C158 58 184 83 182 115C181 140 163 152 156 172C150 193 138 207 120 207C102 207 90 193 84 172C77 152 59 140 58 115C56 83 82 58 120 58Z"
          fill="url(#gz-poil)"
        />
        <Joue />
        <Miroir>
          <Joue />
        </Miroir>
        {/* Le chanfrein plus foncé, puis le museau clair. */}
        <path
          d="M120 60C139 60 142 86 136 112C132 136 130 152 120 160C110 152 108 136 104 112C98 86 101 60 120 60Z"
          fill="url(#gz-front)"
        />
        <path
          d="M120 146C141 146 155 158 154 175C152 194 138 206 120 206C102 206 88 194 86 175C85 158 99 146 120 146Z"
          fill="url(#gz-creme)"
        />
        <path
          d="M106 72C102 58 110 48 119 42C118 50 124 51 129 47C136 56 136 65 133 72C127 65 113 65 106 72Z"
          fill="#7C3F1B"
        />
        <ellipse cx="79" cy="148" rx="10" ry="6.5" fill="#F4845A" opacity=".55" />
        <ellipse cx="161" cy="148" rx="10" ry="6.5" fill="#F4845A" opacity=".55" />

        <Yeux humeur={humeur} />

        <path
          d="M105 170C105 160 135 160 135 170C135 180 126 185 120 185C114 185 105 180 105 170Z"
          fill={TRAIT}
        />
        <ellipse cx="114" cy="168" rx="5" ry="2.4" fill="#fff" opacity=".45" />
        <Bouche humeur={humeur} />
      </g>

      {humeur === 'ecoute' && (
        <g className="gz-son" stroke="#E86A10" strokeWidth="6">
          <path d="M20 34c-9 5-15 13-18 23M220 34c9 5 15 13 18 23" />
          <path d="M12 14C2 20-6 29-10 40M228 14c10 6 18 15 22 26" opacity=".6" />
        </g>
      )}
      {humeur === 'repos' && (
        <g className="gz-dodo" stroke="#F0862F" strokeWidth="6">
          <path d="M196 34h18l-18 20h18" />
          <path d="M222 4h12l-12 14h12" strokeWidth="5" />
        </g>
      )}
    </svg>
  );
}

function Degrade({ id, haut, bas }: { id: string; haut: string; bas: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor={haut} />
      <stop offset="1" stopColor={bas} />
    </linearGradient>
  );
}

/** La gazelle est symétrique : on dessine le côté gauche, et on le retourne. */
function Miroir({ children }: { children: React.ReactNode }) {
  return <g transform="matrix(-1 0 0 1 240 0)">{children}</g>;
}

function Oreille() {
  return (
    <>
      <path d="M78 108C60 74 28 58-4 64C-2 98 34 124 74 124Z" fill="url(#gz-poil)" />
      <path d="M69 110C54 86 34 74 11 74C17 97 42 112 68 115Z" fill="#FFD3B3" />
    </>
  );
}

function Corne() {
  return (
    <>
      <path
        d="M103 74C97 52 78 41 75 14C73-6 83-24 99-34C92-17 92-1 98 14C104 31 116 44 118 68Z"
        fill="url(#gz-corne)"
      />
      <path
        d="M78 12l15-3M80 25l18-6M87 38l18-9M95 50l17-9"
        stroke="#B98558"
        strokeWidth="3"
        opacity=".7"
      />
    </>
  );
}

function Joue() {
  return (
    <>
      <path
        d="M92 90C108 86 111 104 111 121C111 141 104 152 92 150C78 148 69 134 70 118C71 104 80 93 92 90Z"
        fill="url(#gz-creme)"
      />
    </>
  );
}

function Bras({ className }: { className?: string }) {
  return (
    <g className={className}>
      <path d="M168 268C198 258 214 236 216 204" stroke="#E39A47" strokeWidth="25" />
      <path
        d="M202 208C201 191 207 181 216 181C225 181 231 191 230 208C222 213 210 213 202 208Z"
        fill={SABOT}
      />
      <path d="M216 183v9" stroke="#2C170D" strokeWidth="2.5" />
    </g>
  );
}

function Yeux({ humeur }: { humeur: HumeurMascotte }) {
  if (humeur === 'bravo' || humeur === 'repos') {
    const d = humeur === 'bravo' ? 'q15-21 30 0' : 'q14 12 28 0';
    const y = humeur === 'bravo' ? 128 : 122;
    return <path d={`M76 ${y}${d}M136 ${y}${d}`} stroke={TRAIT} strokeWidth="6.5" />;
  }
  return (
    <>
      <g className="gz-yeux">
        {[92, 148].map((x) => (
          <g key={x}>
            <ellipse cx={x} cy="121" rx="15" ry="18" fill={TRAIT} />
            <ellipse cx={x} cy="130" rx="10" ry="7.5" fill="#8A4E28" opacity=".75" />
            <circle cx={x + 5} cy="113" r="6" fill="#fff" />
            <circle cx={x - 5} cy="127" r="2.8" fill="#fff" opacity=".9" />
          </g>
        ))}
        <path d="M78 112l-8-5M81 105l-6-7M162 112l8-5M159 105l6-7" stroke={TRAIT} strokeWidth="4" />
      </g>
      {humeur === 'oups' && (
        <path d="M80 92q10-9 20-8M160 92q-10-9-20-8" stroke="#7C3F1B" strokeWidth="5" />
      )}
    </>
  );
}

function Bouche({ humeur }: { humeur: HumeurMascotte }) {
  if (humeur === 'repos') return <ellipse cx="120" cy="193" rx="5" ry="4" fill="#7C2B1C" />;
  if (humeur === 'oups') {
    return <path d="M106 195q7-7 14 0t14 0" stroke={TRAIT} strokeWidth="4" />;
  }
  if (humeur === 'pret' || humeur === 'ecoute') {
    return <path d="M107 189q13 9 26 0" stroke={TRAIT} strokeWidth="4" />;
  }
  return (
    <>
      <path d="M101 187C103 206 137 206 139 187Z" fill="#7C2B1C" />
      <path d="M109 197C113 191 127 191 131 197C127 202 113 202 109 197Z" fill="#F0846A" />
      <path d="M101 187C109 190 131 190 139 187" stroke={TRAIT} strokeWidth="3.6" />
    </>
  );
}
