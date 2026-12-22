# Vidéo de présentation de Murya

Vidéo de 59 secondes, verticale (1080 × 1920), à envoyer dans les groupes WhatsApp pour
demander des voix. Elle explique ce qu'est Murya, à quoi ça servira et comment participer.

Tout est fabriqué ici, image par image : textes animés, carte de l'Afrique, iPhone 17 Pro Max
et ordinateur modélisés en 3D, musique et effets sonores. Les écrans montrés sont les **vraies
pages** de Murya, avec des données d'exemple (aucune vraie voix, aucun vrai nom).

## Le message (à garder)

Murya est l'IA vocale des **langues africaines**, toutes. On commence par le Niger, avec le
zarma, puis les autres langues du pays, puis toute l'Afrique. On l'utilisera par une
application **ou** par un simple appel. La participation est **bénévole**.

| Scène | Texte de la voix off                                                                                                                               |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | L'intelligence artificielle parle anglais, français, chinois… Mais nos langues à nous ? Presque pas.                                               |
| 2     | Murya veut changer ça. Une IA qui comprend et qui parle les langues africaines. Toutes.                                                            |
| 3     | Demain, vous lui parlerez dans votre langue, et elle vous répondra. Par une application, ou par un simple appel. Même sans savoir lire, ni écrire. |
| 4     | On commence chez nous, au Niger, avec le zarma. Ensuite, les autres langues du pays. Et ensuite, toute l'Afrique.                                  |
| 5     | Mais pour apprendre nos langues, Murya doit les entendre. Elle a besoin de vos voix.                                                               |
| 6     | Ouvrez le lien. Donnez votre accord. Une phrase s'affiche en français. Dites-la en zarma. Validez. C'est tout !                                    |
| 7     | Sur téléphone, ou sur ordinateur. Sans créer de compte. Et vous reprenez quand vous voulez.                                                        |
| 8     | C'est bénévole, et chaque voix compte. Prêtez la vôtre.                                                                                            |
| 9     | Murya. Une voix. Des langues. Un même avenir.                                                                                                      |

Voix off : ElevenLabs, modèle v4, voix « Tony » (français, léger accent africain). Le nom se
prononce « Mourya » : il est écrit `/muʁja/` dans le texte donné au logiciel.

## Fichiers

| Fichier                    | Rôle                                                                              |
| -------------------------- | --------------------------------------------------------------------------------- |
| `voix/tony.mp3`            | la prise de voix ; `voix/mots.json` : le moment de chaque mot                     |
| `voix.py`                  | pose les silences, cale les scènes sur le tempo → `calage.json`, `voix/piste.wav` |
| `capturer.cjs`             | photographie les vraies pages → `captures/`                                       |
| `carte.mjs`                | prépare la carte (54 pays, contour du Niger) → `carte.json`                       |
| `appareils.js`             | l'iPhone 17 Pro Max et l'ordinateur en 3D, aux vraies dimensions                  |
| `rendu.js`                 | rendu 3D (flou de mouvement, lissage)                                             |
| `film.html`, `film.js`     | le film ; chaque mot affiché arrive quand la voix le dit                          |
| `musique.py`               | compose la musique et les effets, puis mixe avec la voix → `mix.wav`              |
| `apercu.cjs`, `filmer.cjs` | quelques images pour vérifier, ou tout le film → `parties/`                       |

## Refaire la vidéo

Il faut Chrome, ffmpeg et Python (avec numpy et pillow). À la racine du projet, lancer
`npm run dev:voix` et `npm run dev:equipe`. Puis, depuis ce dossier :

1. `npm install`
2. `ffmpeg -i voix/tony.mp3 -ac 1 -ar 48000 voix/tony.wav`, puis `python voix.py`
3. `node carte.mjs`, puis `node capturer.cjs tel`, `node capturer.cjs pc`,
   `node capturer.cjs equipe`
4. `node apercu.cjs essai 5,20,38,55` pour vérifier quelques images (`apercu/essai.jpg`)
5. `python musique.py` (avec la variable `GAIN=2.5`)
6. `node filmer.cjs --fenetres 2` (environ 6 minutes)
7. Assembler :

   ```
   ffmpeg -f concat -safe 0 -i parties/liste.txt -i mix.wav -c:v libx264 -preset slow -crf 18 \
     -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart -shortest murya-presentation.mp4
   ```

## Autre langue, autre voix

Remplacer `voix/tony.mp3` et `voix/mots.json`, ajuster dans `voix.py` le début et la fin de
chaque phrase, et traduire les textes de `film.js`. Le reste (images, musique, changements de
scène) se recale tout seul sur la nouvelle voix.
