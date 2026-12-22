# Vidéo de présentation de Murya

Vidéo d'une minute, verticale (1080 × 1920), à envoyer dans les groupes WhatsApp pour
demander des voix. Elle explique ce qu'est Murya, à quoi ça servira et comment participer.

Tout est fabriqué ici, image par image : textes animés, carte de l'Afrique, iPhone 17 Pro Max
et ordinateur modélisés en 3D, musique et effets sonores.

Deux sortes d'écrans, à ne pas confondre :

- la **collecte des voix** (scènes 7 à 9) : ce sont les **vraies pages** de Murya, avec des données
  d'exemple (aucune vraie voix, aucun vrai nom). Si l'appli change, relancer `capturer.cjs` avant de
  refaire la vidéo ;
- **l'IA elle-même** (scènes 3 à 5 : application, conversation WhatsApp, photo d'une affiche) : ce sont
  des **maquettes**, car elle n'existe pas encore. La voix dit « Demain… ». Quand l'IA sera prête,
  remplacer ces maquettes par ses vrais écrans.

## Le message (à garder)

Murya est l'IA vocale des **langues africaines**, toutes. On commence par le Niger, avec le
zarma, puis les autres langues du pays, puis toute l'Afrique. La participation est **bénévole**.

On l'utilisera dans une **application** ou dans une **conversation WhatsApp** (pas par un simple
appel). Elle sert surtout à ceux qui ne comprennent pas le français et à ceux qui ne savent pas lire :

1. on lui parle ou on lui écrit, elle répond dans la langue ;
2. quelqu'un parle français, elle le répète dans la langue choisie ;
3. on prend une affiche en photo, elle la lit à voix haute dans la langue.

| Scène | Texte de la voix off                                                                                                                            |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | L'intelligence artificielle parle anglais, français, chinois… Mais nos langues à nous ? Presque pas.                                            |
| 2     | Murya veut changer ça. Une IA qui comprend et qui parle les langues africaines. Toutes.                                                         |
| 3     | Demain, dans une application, ou directement sur WhatsApp, vous lui parlez, ou vous lui écrivez… et elle vous répond dans votre langue.         |
| 4     | Quelqu'un vous parle en français, et vous ne comprenez pas ? Murya vous le répète en kanouri, en wolof, en tamasheq… C'est vous qui choisissez. |
| 5     | Une affiche à la banque, et vous ne savez pas lire ? Prenez-la en photo. Murya vous la lit à voix haute, dans votre langue.                     |
| 6     | On commence chez nous, au Niger, avec le zarma. Puis les autres langues du pays. Puis toute l'Afrique.                                          |
| 7     | Mais pour apprendre, Murya a besoin de vos voix.                                                                                                |
| 8     | Ouvrez le lien. Donnez votre accord. Une phrase s'affiche en français. Dites-la en zarma. Validez. C'est tout !                                 |
| 9     | Sans créer de compte. Sur téléphone, ou sur ordinateur.                                                                                         |
| 10    | C'est bénévole, et chaque voix compte. Prêtez la vôtre.                                                                                         |
| 11    | Murya. Une voix. Des langues. Un même avenir.                                                                                                   |

Voix off : ElevenLabs, modèle v4, voix « Tony » (français, léger accent africain). Le nom se
prononce « Mourya » : il est écrit `/muʁja/` dans le texte donné au logiciel. La prise est accélérée de
4 % pour tenir en une minute.

## Fichiers

| Fichier                                   | Rôle                                                                              |
| ----------------------------------------- | --------------------------------------------------------------------------------- |
| `voix/tony.mp3`                           | la prise de voix                                                                  |
| `voix/mots.json`, `voix/corrections.json` | le moment de chaque mot, et les quelques corrections faites à la main             |
| `voix.py`                                 | pose les silences, cale les scènes sur le tempo → `calage.json`, `voix/piste.wav` |
| `capturer.cjs`                            | photographie les vraies pages → `captures/`                                       |
| `carte.mjs`                               | prépare la carte (54 pays, contour du Niger) → `carte.json`                       |
| `appareils.js`                            | l'iPhone 17 Pro Max et l'ordinateur en 3D, aux vraies dimensions                  |
| `rendu.js`                                | rendu 3D (flou de mouvement, lissage)                                             |
| `film.html`, `film.js`                    | le film ; chaque mot affiché arrive quand la voix le dit                          |
| `usages.js`                               | les scènes 3 à 5 : ce que l'IA saura faire (maquettes)                            |
| `musique.py`                              | compose la musique et les effets, puis mixe avec la voix → `mix.wav`              |
| `apercu.cjs`                              | quelques images pour vérifier → `apercu/`                                         |
| `verifier.cjs`                            | passe toutes les images en brouillon et signale les erreurs, sans rien filmer     |
| `filmer.cjs`                              | tout le film → `parties/`                                                         |

## Refaire la vidéo

Il faut Chrome, ffmpeg et Python (avec numpy et pillow). À la racine du projet, lancer
`npm run dev:voix` et `npm run dev:equipe`. Puis, depuis ce dossier :

1. `npm install`
2. `ffmpeg -i voix/tony.mp3 -af atempo=1.04 -ac 1 -ar 48000 voix/tony.wav`, puis `python voix.py`
3. `node carte.mjs`, puis `node capturer.cjs tel`, `node capturer.cjs pc`,
   `node capturer.cjs equipe`
4. `node apercu.cjs essai 5,20,38,55` pour vérifier quelques images (`apercu/essai.jpg`), puis
   `node verifier.cjs 0 60` pour chercher les erreurs dans tout le film
5. `python musique.py` (avec la variable `GAIN=2.5`)
6. `node filmer.cjs --fenetres 3` (3 à 6 minutes selon l'ordinateur)
7. Assembler, en gardant les couleurs justes et un fichier de moins de 16 Mo pour WhatsApp (dans Git
   Bash) :

   ```bash
   COUL="scale=in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv,format=yuv420p,hqdn3d=1:1:3:3"
   TAGS="-color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv"
   VIDEO="-c:v libx264 -preset slow -b:v 1840k -maxrate 3M -bufsize 6M -profile:v high $TAGS"
   ffmpeg -y -f concat -safe 0 -i parties/liste.txt -vf "$COUL" $VIDEO -pass 1 -an -f null -
   ffmpeg -y -f concat -safe 0 -i parties/liste.txt -i mix.wav -map 0:v -map 1:a -vf "$COUL" $VIDEO \
     -pass 2 -c:a aac -b:a 144k -movflags +faststart -t 59.9 murya-presentation.mp4
   ```

   Pour la version haute qualité : une seule passe, avec `-crf 17` à la place des débits.

## Autre langue, autre voix

Remplacer `voix/tony.mp3` et `voix/mots.json`, ajuster dans `voix.py` le début et la fin de
chaque phrase, et traduire les textes de `film.js` et de `usages.js`. Le reste (images, musique, changements de
scène) se recale tout seul sur la nouvelle voix.
