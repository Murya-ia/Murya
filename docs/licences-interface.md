# Ce que l'app des voix emprunte

L'allure de l'app des voix vient d'**e-citoyen communauté**, un autre projet du responsable de
Murya : couleurs, boutons en pilule, motif sahélien, décor de Niamey et objets d'artisanat.

| Élément                                  | Où                                           | Origine et licence                                                                                                                |
| ---------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Symboles                                 | `apps/voix/src/ui/icons.tsx`                 | [Ionicons](https://ionic.io/ionicons), licence MIT, © Ionic                                                                       |
| Police des titres et des boutons         | `apps/voix/src/titres.woff2`                 | [Inter](https://rsms.me/inter/), licence SIL OFL 1.1, © The Inter Project Authors ; réduite aux lettres du français               |
| Décor de Niamey, objets de la collection | `infra/video/decor.svg`, `src/ui/Objets.tsx` | Dessinés pour e-citoyen communauté, repris et recomposés ici                                                                      |
| Photo de la page de bienvenue            | `public/bienvenue-*`                         | Photo d'e-citoyen communauté, fournie par le responsable du projet ; l'écran du téléphone montre Murya, avec une phrase d'exemple |
| Gazelle, confettis, ondes du micro       | `src/ui/Mascotte.tsx`, etc.                  | Dessinés pour Murya                                                                                                               |

Rien n'est chargé depuis un autre site : tout part avec l'app, et marche hors ligne (sauf la photo de
bienvenue, téléchargée seulement sur cette page).
