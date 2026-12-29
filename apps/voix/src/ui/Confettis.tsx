// Quelques confettis qui partent du milieu. En CSS (styles.css), dans un dessin SVG : léger, et
// rien ne peut dépasser de l'écran.

const COULEURS = ['#E86A10', '#0F8A3C', '#F9C74F', '#7CC394', '#1565C0', '#FFA65C'];

export function Confettis({ nombre = 18, y = '40%' }: { nombre?: number; y?: string }) {
  return (
    <svg className="confettis" aria-hidden="true">
      {Array.from({ length: nombre }, (_, i) => {
        // Répartis en éventail vers le haut, puis ils retombent un peu ; pas de hasard à chaque
        // affichage : le dessin ne change pas quand l'écran se redessine.
        const angle = (-160 + (320 / nombre) * i) * (Math.PI / 180) - Math.PI / 2;
        const loin = 90 + ((i * 47) % 90);
        const style = {
          '--dx': `${Math.round(Math.cos(angle) * loin * 1.3)}px`,
          '--dy': `${Math.round(Math.sin(angle) * loin + 50)}px`,
          animationDelay: `${(i % 5) * 40}ms`,
        } as React.CSSProperties;
        return (
          <svg key={i} x="50%" y={y} overflow="visible">
            <g className="confetti" style={style}>
              {i % 3 === 0 ? (
                <circle r="5" fill={COULEURS[i % COULEURS.length]} />
              ) : (
                <rect
                  x="-5"
                  y="-4"
                  width="10"
                  height="7"
                  rx="2"
                  fill={COULEURS[i % COULEURS.length]}
                />
              )}
            </g>
          </svg>
        );
      })}
    </svg>
  );
}
