# Architecture de Murya Collecte

> Version validée le 27/10/2026. Toute modification importante de ce document passe par une
> discussion d'équipe. Le cahier des charges complet est dans [`MURYA_SPEC.md`](../MURYA_SPEC.md).

## Vue d'ensemble

```
TÉLÉPHONE DE LA VOIX (PWA)
  ├─ interface (cache hors ligne) ← Cloudflare Workers « fichiers statiques » (CDN)
  ├─ petites requêtes JSON + jeton → API (Cloudflare Worker) ──RPC──→ Supabase Postgres
  └─ fichier WAV, envoi direct    → R2 privé (URL signée 10 min, ne passe pas par l'API)

PC DE L'ÉQUIPE (app équipe)
  ├─ interface                    ← Cloudflare Workers « fichiers statiques »
  ├─ données                      → Supabase directement (connexion e-mail + RLS)
  └─ écoute des audios            ← R2 (URL de lecture signée par l'API, 15 min)

WORKER PYTHON (Docker, 1 à N exemplaires)
  lit la table jobs (Postgres) → vérifs audio · exports · sauvegardes · retraits · Hugging Face
```

| Brique                     | Choix                                                | Pourquoi                                                                                                                         |
| -------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| App voix (`apps/voix`)     | Vite + React + TypeScript, PWA, **sans** supabase-js | Budget < 120 Ko compressés vérifié en CI (`npm run budget`). Si React ne tient pas le budget : Preact (même code).               |
| App équipe (`apps/equipe`) | Vite + React + TS + supabase-js                      | Sur ordinateur, peut être plus lourde. La voix ne télécharge jamais son code.                                                    |
| API (`api/`)               | Cloudflare Worker (TS, routeur Hono)                 | Sans état. 4 rôles : vérifier le jeton, limiter le débit, signer les URL R2, appeler les fonctions SQL.                          |
| Base (`supabase/`)         | Supabase Postgres                                    | Logique sensible dans des **fonctions SQL transactionnelles**. RLS sur toutes les tables. `pg_cron` pour les tâches périodiques. |
| Audios                     | R2, buckets privés `audio`, `identites`, `exports`   | Sortie gratuite. Consentements oraux isolés dans leur propre bucket.                                                             |
| File de tâches             | table `jobs` + `FOR UPDATE SKIP LOCKED`              | Lisible, visible dans Supabase, plusieurs workers possibles.                                                                     |
| Worker (`worker/`, J4)     | Python, `wave` + `numpy` + `boto3`, Docker           | Même image partout. Hébergé sur GitHub Actions toutes les 15 min (dépôt public = gratuit).                                       |

### Pourquoi l'API entre la voix et Supabase ?

La voix n'a pas de compte. L'API transforme le jeton en « qui est cette voix », applique la limite
de débit et détient les clés R2. Les fonctions SQL des voix reçoivent le **hash du jeton**, pas
l'identifiant de la voix : même un bug dans l'API ne peut pas agir pour une autre voix.

## Mécanismes clés

### Envoi d'un audio sans perte ni doublon

1. « Valider » : WAV + UUID écrits dans IndexedDB, la phrase suivante s'affiche tout de suite.
2. La file d'envoi appelle `preparer_envoi(uuid)` : le serveur crée la ligne `recordings`
   (`upload_status = en_envoi`), fixe le numéro de prise, renvoie une URL signée.
   Même UUID rappelé = même réponse.
3. `PUT` du WAV directement vers R2.
4. `confirmer_envoi(uuid)` : l'API vérifie que le fichier est là, la fonction SQL passe la ligne à
   `recu` **et** crée la tâche de vérification dans la même transaction.
5. Seulement ensuite : suppression du téléphone. Coupure à n'importe quelle étape = reprise à l'étape 2.

Le lot de phrases est gardé dans le téléphone : on peut enregistrer sans réseau.

### Attribution des lots

`assign_batch` prend les phrases les moins lues (validées + en cours), jamais déjà lues par
cette voix, avec `FOR UPDATE SKIP LOCKED` : 200 voix qui demandent un lot à la même seconde
prennent des phrases différentes au lieu de s'attendre. `pg_cron` libère chaque nuit les phrases
attribuées depuis plus de X jours sans enregistrement ; s'il n'en reste plus assez, la demande
d'une voix les libère aussi.

- **Plafond** : une phrase dont `validated_reads + pending_reads` atteint `target_reads` (3)
  n'est plus donnée. Une place est « en cours » tant que la voix doit dire la phrase ou que son
  audio attend une décision ; un rejet, une phrase sautée ou expirée la libèrent.
- **Séries** : inscription libre et lien de groupe donnent une petite série (réglage
  `series_size`, 20, ou le nombre du lien) ; `POST /voix/encore` ouvre la suivante. Deux appuis
  de suite n'ouvrent qu'une série. Un lien personnel commence par son propre nombre (150 sinon).
- **Voix principale** : séances de 150 phrases, hors séries.
- **« Parler librement »** : `acces.assign_questions` ajoute à la fin de la série jusqu'à
  `free_questions` questions (0 par défaut : éteint), prises parmi les phrases de mode `libre` qui
  ont moins de `free_target_reads` (30) réponses. Elles ne comptent ni dans la taille de la série,
  ni dans l'avancement des phrases. Image facultative dans R2 (`questions/…`, bucket privé, adresse
  signée). Allumer passe par `set_free_questions`, qui exige la confirmation du juriste.

### Accès des voix

| Adresse      | Usage                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------- |
| `/`          | inscription libre (zarma)                                                                               |
| `/g/<code>`  | lien de groupe : 7 caractères, **pas un secret** — il ne permet que de créer une nouvelle participation |
| `/i/<jeton>` | lien personnel : la clé d'une participation, préparé par un recruteur ou obtenu par « Garder ma place » |

Les trois mènent à la même chose : un jeton, gardé dans le téléphone. Un téléphone qui en a déjà
un reprend sa participation, même si on rouvre un lien de groupe : jamais deux voix pour une
personne sur le même téléphone. Sans compte, une personne qui change de téléphone sans avoir
gardé son lien recommence comme une nouvelle voix.

### File d'écoute

`prendre_audio_a_ecouter()` réserve un audio 5 minutes, en excluant les voix recrutées par le
vérificateur (sauf pour un admin). Suspects d'abord, puis par ancienneté. « Passer » libère
l'audio, et la page envoie la liste des audios passés pendant la séance pour ne pas les revoir.

### Qualité (J4)

- **Vérifications serveur** : chaque envoi confirmé crée une tâche `verifier_audio`. Le worker
  Python prend les tâches (`worker_claim_jobs`), lit le WAV dans R2, mesure format, durée,
  silence, bruit, saturation, coupure et débit, et enregistre le résultat
  (`worker_save_checks`, qui ajoute « doublon » si la même empreinte existe déjà). Un audio
  avec une alerte devient « suspect » et passe en tête de la file d'écoute. Les seuils sont dans
  le réglage `server_checks`.
- **Aide à l'écriture** : `brouillons.yml` lance deux fois par heure
  `murya_worker/brouillon.py`, qui propose un premier texte pour chaque audio à transcrire
  (`worker_drafts_todo`, `worker_save_draft`, table `drafts`). Modèle Omnilingual ASR de Meta
  (Apache 2.0), version légère CTC 1B, sur la machine de GitHub. Les journaux GitHub sont publics :
  le programme n'y écrit aucun texte. Réglage `ai_draft` par langue.
- **Double écoute** : chaque lundi, `pg_cron` tire 10 % des audios validés de la semaine. Le
  responsable qualité les réécoute sans voir la première décision ; en cas de désaccord, sa
  décision s'applique.
- **Tableau de bord** : calculé par la base toutes les 10 minutes (`dashboard_snapshots`), pour
  que l'accueil reste léger même avec beaucoup de données ; bouton « Recalculer maintenant ».

## Sécurité et données personnelles

- `identities` est dans le schéma `prive`, **non exposé** par l'API Supabase. Lecture par une
  fonction réservée aux admins qui écrit dans le journal à chaque accès.
- Les inscriptions libres sont désactivées dans Supabase Auth : un admin crée les comptes équipe.
  Un compte connecté qui n'est pas dans `team_members` ne voit rien (RLS).
- Jetons d'invitation : 32 octets aléatoires, stockés en SHA-256. L'app retire le jeton de la barre
  d'adresse après la première ouverture. `Referrer-Policy: no-referrer`, aucun service tiers sur
  l'app voix, jeton masqué avant envoi à Sentry. Le jeton d'une voix sans lien personnel vaut 90
  jours après sa dernière visite.
- Limite de débit principale **par jeton** ; limite par IP large (au Niger, beaucoup d'abonnés
  d'un même opérateur partagent une IP).
- Sauvegarde **chaque nuit** vers Backblaze B2, chiffrée avec age (la clé privée reste chez
  les admins, hors de GitHub) : 7 nuits + 4 dimanches. Une voix retirée disparaît des
  sauvegardes au plus tard 30 jours après ; une restauration ne la fait jamais revenir
  ([sauvegardes.md](sauvegardes.md)).
- Journal d'activité inaltérable (ni modification ni effacement, même par un admin).

## Multilingue

Tout porte un `language_code`. Les phrases ont une clé unique `(language_code, code)`. Textes
d'interface en fichiers JSON par langue ; consentements, vidéos, seuils et quotas en base.
Tous les textes de phrases sont normalisés en Unicode **NFC** (contrôlé par la base).

## Conventions de code

- Identifiants de code et de base en anglais (comme le modèle de données de la spec) ;
  commentaires, documentation et interface en français ; valeurs métier comme dans la spec
  (`inscrite`, `varie`, `principale`…).
- Une migration SQL par changement de schéma (`supabase/migrations`), jamais modifiée une fois
  appliquée en production.
- Aucun secret dans le code : variables d'environnement, modèle dans `.env.example`.

## Outils

- **npm workspaces** (pas de pnpm à installer).
- **Tests SQL sans Docker** : PGlite (Postgres compilé en WebAssembly) exécute les migrations
  et les tests en local avec un simple `npm test`. La CI applique en plus les migrations sur le
  vrai Postgres de Supabase.
- **Supabase CLI** et **Wrangler** installés comme dépendances npm (`npx supabase …`, `npx wrangler …`).

## Coûts (paliers vérifiés le 27/10/2026)

| Service               | Gratuit                                                                       | Quand payer                                |
| --------------------- | ----------------------------------------------------------------------------- | ------------------------------------------ |
| Cloudflare (statique) | illimité pour les fichiers statiques                                          | jamais                                     |
| Cloudflare Workers    | 100 000 req/jour                                                              | campagne : 5 $/mois (10 M req)             |
| R2                    | 10 Go-mois, 1 M écritures, 10 M lectures, sortie gratuite                     | 0,015 $/Go/mois au-delà                    |
| Supabase              | 500 Mo, 2 projets, pause après 1 semaine d'inactivité, pas de sauvegarde auto | Pro 25 $/mois si le test de charge l'exige |
| GitHub Actions        | illimité (dépôt public)                                                       | jamais                                     |
| Sentry                | 5 000 erreurs, 1 utilisateur                                                  | inutile                                    |
| Resend                | 3 000 e-mails/mois, 100/jour                                                  | inutile                                    |
| Backblaze B2          | 10 Go                                                                         | ~0,006 $/Go/mois au-delà                   |
| Hugging Face          | 100 Go privés                                                                 | inutile                                    |

## Décisions prises

| Date       | Décision                                                                                                                                                                                                                               |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 27/10/2026 | Architecture et ordre des jalons validés.                                                                                                                                                                                              |
| 27/10/2026 | React + TypeScript pour les deux interfaces.                                                                                                                                                                                           |
| 27/10/2026 | Dépôt GitHub **public** (aucun secret ni donnée personnelle dedans).                                                                                                                                                                   |
| 27/10/2026 | Carte d'équipe disponible : R2 comme stockage principal.                                                                                                                                                                               |
| 27/10/2026 | Nom de domaine à acheter (Cloudflare Registrar conseillé). En attendant : adresses `*.workers.dev`.                                                                                                                                    |
| 27/10/2026 | Domaine retenu : **murya.chat** (disponible, à acheter). Chaque membre aura une adresse pro `@murya.chat` ; les comptes de l'équipe passeront alors sur ces adresses. En attendant, le compte admin staging utilise une adresse Gmail. |
| 27/10/2026 | **Admins sans exception** : un admin peut vérifier et trancher les audios des voix qu'il a recrutées. La règle « jamais ses propres recrues » reste valable pour tous les autres membres.                                              |
| 27/10/2026 | L'espace équipe amplifie l'audio **à l'écoute seulement** (jusqu'à +30 dB) ; les fichiers stockés restent bruts.                                                                                                                       |
| 27/10/2026 | Par défaut (sauf avis contraire) : budget campagne 5 $/mois + Supabase Pro seulement si nécessaire ; comptes créés avec une adresse e-mail d'équipe partagée, 2FA activée.                                                             |
| 27/10/2026 | Téléphone de test iPhone : iPhone 13 Pro. Lancement : le plus tôt possible.                                                                                                                                                            |
| 27/10/2026 | Orthographe de référence : arrêté de 1999 (voir « Orthographe zarma » ci-dessous).                                                                                                                                                     |
| 27/10/2026 | Cloudflare Pages ayant été fusionné dans Workers, les interfaces sont des Workers « fichiers statiques » (mêmes avantages : CDN, gratuit et illimité). Adresses en `*.murya-api.workers.dev`.                                          |
| 27/10/2026 | Consentement complet (cases à cocher) à la première visite, puis **écran de rappel court avec bouton « Écouter »** chaque fois que la voix revient enregistrer (voir « Consentement » ci-dessous).                                     |
| 27/10/2026 | Worker hébergé sur **GitHub Actions** toutes les 15 min, avec ses propres clés : R2 en **lecture seule** sur le bucket audio, clé secrète Supabase dédiée. Environnement GitHub `staging` limité à la branche `main`.                  |
| 27/10/2026 | Double écoute : en cas de désaccord, **la décision du responsable qualité remplace** la première. Le taux de désaccord par vérificateur est affiché aux rôles qualité et admin.                                                        |
| 27/10/2026 | Quotas : « hors de Niamey » compte aussi « autre pays » ; la langue maternelle est comparée au code de la langue collectée (`zarma` pour `dje`). Les parts se calculent sur les voix ayant rempli leur fiche.                          |
| 28/10/2026 | Sauvegardes chez **Backblaze B2**, **chaque nuit**, chiffrées ; clé privée gardée par les admins dans un fichier texte (avec une copie hors de l'ordinateur).                                                                          |
| 28/10/2026 | Retrait d'une voix : **le recruteur demande, un admin confirme** (en retapant le numéro). Fichiers effacés aussitôt par l'API ; trace minimale `retraits/…` pour les sauvegardes et la restauration.                                   |

| 28/10/2026 | Exports rangés dans un bucket R2 privé (`murya-exports-…`, téléchargement par lien signé de 15 min, admins seulement) **et** poussés sur un dépôt **privé** Hugging Face (une étiquette par version). Audios en **WAV 16 kHz** tels quels. |
| 28/10/2026 | Voix examen : Murya **propose 10 %** (tirage stratifié sexe × âge × région, stable), l'admin ajuste. Dès qu'une voix est exportée, sa partie (`train`/`test`) est **figée**. |
| 28/10/2026 | Voix principale : **une par langue**, désignée par un admin ; elle passe le test comme les autres ; séances de 150 phrases (réglage) qui **s'ouvrent seules** quand la précédente est entièrement vérifiée ; **audio de référence choisi par un admin** parmi ses audios validés. Ses lectures validées comptent comme les autres. |
| 30/10/2026 | **Toutes les langues parlées au Niger** (Charte de la refondation 2025, art. 12) sont enregistrées : zarma (`dje`), kanouri manga (`kby`) et tamasheq tawellemmet (`ttq`) actives ; haoussa, peul, gourmantché, tagdal, tasawaq, boudouma, toubou et arabe inactives (variété à confirmer avant de les activer). Chaque membre a **ses langues** et n'agit que dans elles (contrôle en base) ; les admins ont toutes les langues. L'accord des nouvelles langues reprend le texte français de l'accord zarma, avec les audios de l'accord enregistrés dans chaque langue. |
| 04/11/2026 | Test d'intrusion : audios et fiches des voix réservés aux vérificateurs de la langue (jamais leurs propres recrues), au recruteur pour ses recrues (fiches et audios du test) et aux admins ; validation et mots décidés seulement dans ses langues ; droits vérifiés **avant** d'écrire un fichier ; limite de 300 requêtes par minute et par adresse IP hors parcours des voix ; adresses d'envoi signées pour une taille exacte et une clé vide (`If-None-Match`), donc un audio reçu ne se remplace pas. |
| 22/12/2026 | **Accès ouvert** : le lien par personne ne tient pas pour des milliers de volontaires. On participe sans compte, par l'adresse publique ou par un lien de groupe ; séries de 20 phrases (« Encore » pour continuer) et **trois voix au plus par phrase**. Le lien personnel reste pour la voix principale et pour les personnes qui ne lisent pas. Participation bénévole. |
| 23/12/2026 | **Participation bénévole** : l'accord ne promet plus de paiement (introduction, point « benevolat », données personnelles), texte validé par le juriste. Il est publié comme une nouvelle version avec `supabase/seed/consentement_dje.sql` ; chaque voix déjà inscrite l'accepte avant de continuer, et ses audios en attente repartent ensuite. |

| 23/12/2026 | **Export prêt pour l'entraînement** (après l'analyse du premier export). Aucune voix « examen » avant 10 voix (la toute première était partie dans `test`, et `train` était vide) ; phrase française à côté du texte ; volume monté dans l'export seulement (crête à 90 %, +30 dB au plus) ; textes remis selon les règles d'écriture, avec le texte de l'équipe à côté ; textes douteux marqués « à vérifier » ; tableau Excel pour relire. |
| 23/12/2026 | **Règles d'écriture** dans un seul fichier (`packages/commun/src/orthographe.json`) : proposées à l'écoute, appliquées à l'export. Les textes enregistrés dans la base ne sont jamais réécrits tout seuls ; le responsable qualité et les admins peuvent corriger un texte déjà validé (Écoute → Textes validés). |
| 24/12/2026 | **Plus de test d'entrée** (demande des participants) : chaque voix, la principale comprise, commence directement par ses phrases. Les phrases `T0001`-`T0005` et leurs audios restent en base ; la page Écoute vérifie les audios un par un, ce qui suffit. |
| 24/12/2026 | **Écoute par toute l'équipe** : tout membre écoute toutes les voix de ses langues. Les noms restent réservés au recruteur de la voix et aux admins ; valider ou rejeter garde ses règles (jamais ses propres recrues). |
| 24/12/2026 | **Réécouter** : l'application joue une copie amplifiée et libère le micro avant (le son brut d'un iPhone est presque inaudible au haut-parleur). Le fichier envoyé reste brut. |
| 25/12/2026 | **Export trié** : `pret/` (une partie par sous-dossier) se donne tel quel au programme d'entraînement ; `a_corriger/` garde les textes signalés, avec la raison ; `en_double/` garde les phrases d'essai au-delà de trois voix. Seul `pret/` est annoncé à Hugging Face. Rien n'est supprimé. |
| 25/12/2026 | **Objectif du groupe et invitation** : un lien de groupe peut avoir un objectif en phrases (`group_links.goal`), montré aux participants à la fin d'une série avec l'avancée du groupe ; le nom interne du lien n'est jamais envoyé à l'appli. « Inviter un proche » partage le lien du groupe s'il est ouvert, sinon l'adresse publique — jamais le lien personnel. |
| 25/12/2026 | **« Parler librement »** : une réponse à une question ou une image, 35 secondes au plus, à la fin d'une série. Éteint tant que le juriste n'a pas confirmé que l'accord couvre la parole libre. Nouveau motif de rejet : nom, numéro ou adresse dit dans l'audio. |
| 25/12/2026 | **Aide à l'écriture** : essai sur un corpus public (`facebook/omnilingual-asr-corpus`, zarma, 12 audios) avec le modèle CTC 1B : 26,3 % de lettres fausses quand l'audio est coupé en morceaux de 4 à 8 s, 74 % en morceaux de 30 s. D'où la coupe aux silences. La proposition ne remplit pas la case toute seule, et l'enregistrer sans rien changer demande une confirmation : un texte faux validé trop vite abîmerait les données. |
| 29/12/2026 | **Le mélange avec le français est normal** : un mot français n'est jamais corrigé ni signalé ; marques `[fr]`, `[inaudible]`, `[bruit]`, `[rire]` ; l'export donne le texte avec et sans marques. À l'écoute, Entrée enregistre le texte tapé, plus le texte proposé. |
| 29/12/2026 | **Dictionnaire commun** fait de recueils libres (licences vérifiées), pour proposer une seule écriture par mot. L'équipe le complète en transcrivant, dans la table des mots décidés qui existait déjà : une seule liste, pas deux. La sorte du mot et son équivalent français sont dans la note, et l'export en fait `dictionnaire.csv`. |
| 29/12/2026 | **Un mot s'ajoute de partout** : Écoute (fiche vide ou mot touché), Textes validés, essai des règles. Les mots français écrits au son sont montrés à part, avec leur écriture ; rien n'est remplacé sans un geste de la personne. |
| 30/12/2026 | **Classement des participants** (`voice_ranking`) : semaine ou depuis le début, groupe ou tout le monde. Pour l'honneur : la participation est bénévole. Jamais le vrai nom : « Voix anonyme », ou un surnom choisi (`prive.nicknames`), refusé si c'est le nom donné, et que l'équipe peut masquer. |
| 30/12/2026 | **La page de bienvenue ouvre chaque visite** (plus de 30 minutes sans regarder la page = nouvelle visite), avec « Continuer », ce qu'il reste à faire, et le rappel de l'accord s'il est dû. |
| 30/12/2026 | **Accord présenté carte par carte**, avec « Tout accepter » toujours à l'écran. Le texte des points vient de la base, mot pour mot ; seuls le dessin et le titre de chaque carte sont dans l'appli. Une dernière page rappelle tous les points acceptés avant « Je donne mon accord ». |

### Questions encore ouvertes

- Logo : source vectorielle (sera déposée à la racine du dépôt) ; symbole SVG provisoire en attendant.
- Téléphone Android ancien pour les tests.
- Date de début de la voix principale.
- Traduction zarma de l'interface et audios du consentement : pas encore faits.
- CSV réel d'une vingtaine de phrases ; nombre de phrases déjà validées.

## Consentement

1. **Première visite** : consentement complet (spec §3.2) — texte versionné, une carte par
   point (« J'accepte »), ou « Tout accepter » ; puis une page qui les rappelle tous, le nom, et
   « Je donne mon accord ». Enregistré dans `consents` à ce moment-là seulement.
2. **Chaque retour pour enregistrer** : rappel court sur la page de bienvenue, avec bouton
   « Écouter » (audio pré-enregistré par langue), qui rappelle ce à quoi la voix a consenti et comment se
   retirer. Bouton « Continuer ». L'heure de confirmation est enregistrée.
   - « Retour » = ouverture de l'app après plus d'une heure sans activité (réglage
     `consent_reminder_hours`), pour ne pas répéter le rappel après un simple rechargement.
   - Le texte et l'audio du rappel font partie de la version du consentement
     (`texts.<langue>.rappel`, `audio_keys.<langue>.rappel`) : modifier le rappel = nouvelle version.
3. **Nouvelle version publiée** : au retour suivant, la voix voit le consentement complet de la
   nouvelle version, et non le simple rappel.

## Orthographe zarma

Référence : **arrêté n° 0215/MEN/SP-CNRE du 19 octobre 1999** fixant l'orthographe du
soŋay-zarma (30 lettres). Lettres hors alphabet français :

| Lettre           | Majuscule | Unicode (après normalisation NFC) | Remarque                              |
| ---------------- | --------- | --------------------------------- | ------------------------------------- |
| ŋ                | Ŋ         | U+014B / U+014A                   | souvent écrit « ng » à tort           |
| ɲ                | Ɲ         | U+0272 / U+019D                   | souvent écrit « ny » à tort           |
| ḛ ḭ ṵ (nasales)  | Ḛ Ḭ Ṵ     | 1 caractère (U+1E1B, U+1E2D…)     | tilde **sous** la voyelle             |
| a̰ o̰ (nasales)    | A̰ O̰       | 2 caractères : lettre + U+0330    | pas de forme précomposée dans Unicode |
| voyelles longues |           | lettre doublée (aa, a̰a̰…)          | pas de signe spécial                  |

Conséquences pour le code :

- La base normalise en NFC : `ḛ` tapé en deux caractères devient un seul ; `a̰` reste en deux.
  Ne jamais compter les « lettres » avec `.length` ; les mots se comptent par espaces.
- Affichage : polices système (Noto sur Android, San Francisco sur iPhone). Le rendu du tilde
  souscrit sera vérifié sur la page de preuve, sur les vrais téléphones.

### Règles d'écriture (« tch » → « c », « ng » → « ŋ »…)

Un seul fichier de règles, `packages/commun/src/orthographe.json`, lu par deux programmes qui font
exactement la même chose :

| Où                                          | Programme                            | Ce qu'il fait                                       |
| ------------------------------------------- | ------------------------------------ | --------------------------------------------------- |
| Espace équipe (Écoute, Phrases, import CSV) | `packages/commun/src/orthography.ts` | **propose** la bonne écriture ; une personne décide |
| Export (`worker/murya_worker/arranger.py`)  | `worker/murya_worker/orthographe.py` | l'**applique** ; le texte de l'équipe reste à côté  |

Dans l'ordre : nettoyage (espaces, apostrophes, signes invisibles), **mots décidés par l'équipe**
(table `orthography_decisions`, ils passent avant tout), noms et sigles gardés, règles de lettres,
majuscules et ponctuation de la phrase française, puis la liste de ce qu'une personne doit
regarder.

**Un mot français n'est pas une faute** (les gens mélangent leur langue et le français) : les règles
n'y touchent jamais et ne le signalent pas. Il est reconnu de quatre façons :

1. l'équipe l'a marqué `[fr]…[/fr]` (`packages/commun/src/marques.ts`) : même un mot décidé ne le
   change pas ;
2. il est dans la phrase française affichée ;
3. il est dans `mots-francais.json` (environ 2 800 mots, choisis à la main) ou
   `mots-francais-courants.json` (environ 26 600 mots de Lexique, sans ceux qui ressemblent à un mot
   zarma), avec les pluriels, les formes des verbes en « -er », et les terminaisons zarma
   (« voisino », et « routo » pour un nom court choisi à la main) ;
4. l'équipe l'a ajouté comme « mot français », ou comme origine d'un mot modifié : il est reconnu
   tel quel et avec une terminaison (« whatsappo »).

Un mot inconnu qui a l'air français (`semble_francais` : « v », « x », « ch », « è »…) reste aussi
comme il est, mais une personne le regarde. À l'export, `texte` n'a pas de marques, `texte_balises`
les garde (`[fr]`, `[bruit]`, `[rire]`) ; un texte avec `[inaudible]` va dans `a_corriger/`.

**Le dictionnaire** (`packages/commun/src/dictionnaire.ts`, espace équipe seulement) passe après les
règles, pour que tout le monde écrive le même mot de la même façon :

- mot connu, ou marqué `[fr]` : jamais changé ;
- même son qu'un seul mot connu, bien plus courant (« kwara » → « kwaara ») : écriture proposée ;
- dans le doute : jusqu'à trois mots proches, à toucher. Seul le texte proposé par l'IA prend le
  premier tout seul, car une personne l'écoute et le corrige de toute façon ;
- **un mot français écrit au son** (`emprunts.ts`) : « kwizino » est lu à voix haute, comme les mots
  français (`lecture.ts`), et les deux sons sont comparés, avec et sans terminaison. Plus le mot
  français est rare, plus il faut de lettres ; un mot de la phrase française affichée passe en
  premier. Un mot zarma au même son passe avant tout, et c'est toujours une proposition ;
- l'export n'utilise pas ce dictionnaire : un mot inconnu peut être un vrai mot d'un village. Il
  applique seulement les règles et les mots décidés.

Mesures du 29/12/2026, sur des listes de mots faites pour cela : 277 mots français courants sur 279
reconnus tels quels, 73 sur 79 avec une terminaison, 92 sur 125 écrits au son reconnus ou proposés.
Sur 4 742 mots zarma que le dictionnaire n'a pas (recueils publics), 119 sont rapprochés du
français, souvent à raison (« dimanchi »). Les listes se préparent par petits morceaux pendant
l'écoute (`prepareWords`), pour qu'un téléphone modeste ne bloque pas pendant la saisie.

`scripts/dictionnaire.py` le fabrique à partir de recueils libres. Seuls des mots et leur fréquence
en sortent, aucune phrase, et aucune donnée de Murya n'y entre :

| Source                                                                                                   | Licence      | Ce qu'on en tire          |
| -------------------------------------------------------------------------------------------------------- | ------------ | ------------------------- |
| [OPUS MT560](https://opus.nlpl.eu/MT560), anglais-zarma                                                  | CC BY 4.0    | la référence (5 217 mots) |
| [Google SMOL](https://huggingface.co/datasets/google/smol), zarma                                        | CC BY 4.0    | autres mots et écritures  |
| [Meta Omnilingual ASR Corpus](https://huggingface.co/datasets/facebook/omnilingual-asr-corpus), dje_Latn | CC BY 4.0    | zarma parlé, textes seuls |
| [Lexique 3.83](https://www.lexique.org)                                                                  | CC BY-SA 4.0 | mots français courants    |

La référence vient surtout de textes religieux : beaucoup de mots de la vie courante y manquent.
L'équipe les ajoute en transcrivant. Écartés : Feriji (usage commercial interdit), dictionnaire
Soutéba et `27Group/noisy_zarma` (droits ou origine pas clairs).

**Mots décidés** (`orthography_decisions`) : ils passent avant tout, à l'écran comme à l'export, et
complètent le dictionnaire. La note porte la sorte du mot et ce mot en français (« En français :
enfants », « Mot français modifié : cuisine », « Mot français », « Nom propre ») :
`packages/commun/src/origine.ts` l'écrit, `worker/murya_worker/dictionnaire.py` la lit pour faire
`dictionnaire.csv` dans l'export. Ceux qui écoutent ajoutent et complètent un mot dans leurs
langues, signé de leur nom ; seuls le responsable qualité et les admins en retirent (migration
`20261229120000_dictionnaire_equipe.sql`, retour arrière dans `supabase/retours/`). Mettre à jour la
base **avant** l'espace équipe : sinon, l'ajout d'un mot est refusé aux vérificateurs.

- **Ajouter ou changer une règle** : modifier `orthographe.json`, compléter les exemples dans
  `orthographe.cas.json` (lus par les tests des deux programmes), puis lancer `npm test` et
  `pytest`.
- **Ajouter un mot français pour tout le monde** : l'écrire dans son groupe, dans
  `mots-francais.json`. Les groupes de `sans_terminaison` (verbes, petits mots…) ne prennent pas les
  terminaisons zarma. Ne pas y mettre un mot qui ressemble à du zarma.
- **« ng » n'est pas toujours une faute** : l'arrêté écrit « ng » devant une voyelle (`zangu`) et
  « ŋ » à la fin d'une syllabe ou devant une consonne. La règle suit cette différence.
- **Vérifié** le 29/12/2026 : les deux programmes donnent le même résultat sur 26 473 textes, dont
  20 000 mélanges de zarma, de français et de marques. Le 23/12/2026, sur
  676 523 mots zarma déjà bien écrits (corpus public MT560), les règles n'en changent que 0,07 %,
  surtout des noms bibliques ou étrangers.
- Kanouri et tamasheq : seulement les lettres qui se ressemblent (« ə » → « ǝ »…). Leurs règles
  viendront avec leurs équipes, dans le même fichier.

## Jalons

| Jalon                  | Contenu                                                                                  | Dates indicatives                                         |
| ---------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| J1 Fondations ✓        | dépôt, CI, schéma + RLS + tests, connexion équipe, déploiement, **page de preuve audio** | terminé le 27 oct                                         |
| J2 Parcours voix ✓     | invitation, consentement, fiche, tutoriel, test, enregistrement, hors ligne              | construit le 27 oct (test iPhone à faire)                 |
| J3 Espace équipe ✓     | import CSV, recrutement, validation des tests, écoute, À refaire                         | construit le 27 oct (test à 2 membres à faire)            |
| J4 Qualité ✓           | vérifs serveur, double écoute, quotas, alertes, tableau de bord                          | terminé le 27 oct (worker actif)                          |
| J6a Protection ✓       | sauvegardes + restauration, retrait d'une voix, journal                                  | terminé le 28 oct (sauvegardes actives)                   |
| J7 Charge et lancement | k6 2 000 utilisateurs, test des 5 membres, README                                        | outils prêts le 28 oct (essai à 5 et 50 audios/s à faire) |
| J5 Voix principale ✓   | séances, audio de référence, verrou                                                      | construit le 28 oct                                       |
| J6b Exports ✓          | CSV/JSONL/README, partition d'examen, Hugging Face                                       | terminé le 28 oct (exports actifs)                        |

## Points d'attention

- **iPhone** : PWA installée = stockage séparé de Safari ; Safari peut effacer un site non ouvert
  depuis 7 jours. On demande `navigator.storage.persist()`, on avertit s'il reste des audios à
  envoyer, et on conseille de ne pas installer l'app sur iPhone.
- **16 kHz** : capture à la fréquence native puis conversion dans le navigateur
  (`OfflineAudioContext`), car un `AudioContext` à 16 kHz direct ne marche pas partout.
- **Micro brut** : certains téléphones ignorent `echoCancellation: false` ; on enregistre les
  réglages réellement appliqués (`getSettings()`) avec chaque audio.
- **Test de charge** : lancé depuis GitHub Actions (≈ 64 Mbit/s montants nécessaires), contre le staging.
  | 30/12/2026 | **Blancs coupés** (demande de l'équipe : jusqu'à 5 s avant et après la voix). L'app des voix garde une seconde de chaque côté avant l'envoi (`packages/commun/src/audio/blancs.ts`) ; l'écoute, l'export et l'aide à l'écriture font de même pour les anciens audios, sans toucher aux originaux. Mesuré sur les 77 audios de l'export v003 : le choc du doigt sur « Stop » passait pour de la voix, et 59 étaient jugés « coupés » (22 après correction). Dans le doute, on garde : un mot dix fois moins fort que le reste, ou une phrase à côté d'un bruit très fort, ne sont pas coupés (`blancs.cas.json`). |
