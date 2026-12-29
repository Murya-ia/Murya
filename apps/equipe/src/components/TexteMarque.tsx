// Un texte tel qu'on le lit : les mots marqués [fr]…[/fr] sont en couleur, sans les crochets.

import { splitFrench } from '@murya/commun';

export function TexteMarque({ texte }: { texte: string }) {
  return splitFrench(texte).map((part, i) =>
    part.francais ? (
      <mark key={i} className="mot-francais" lang="fr" title="Mot français">
        {part.texte}
      </mark>
    ) : (
      part.texte
    ),
  );
}
