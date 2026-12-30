// Routes des voix (J2). Chaque requête porte le jeton d'invitation :
//   Authorization: Bearer <jeton>
// L'API en calcule l'empreinte SHA-256 et appelle les fonctions SQL `voice_*` avec elle.
// Les fichiers audio ne passent jamais par ici : l'app reçoit une URL signée et envoie
// le WAV directement dans R2 (spec §8.1).

import { Hono } from 'hono';
import type { Env } from '../env';
import {
  MAX_AUDIO_BYTES,
  UPLOAD_URL_SECONDS,
  WAV_ERROR_STATUS,
  inspectStoredWav,
  presignUrl,
} from '../r2';
import { VoiceError, businessStatus, rpc } from '../supabase';
import { hmacHex, isUuid, safeEqual, sha256Hex } from '../util';

type VoiceContext = { Bindings: Env; Variables: { tokenHash: string } };
type Body = Record<string, unknown>;

export const voice = new Hono<VoiceContext>();

/** Jeton : 32 octets aléatoires en base64 « URL » = 43 caractères. */
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const UI_LANGUAGES = ['dje', 'fr'];
/** Les mesures envoyées par le navigateur sont gardées seulement si elles restent petites. */
const MAX_CLIENT_JSON = 4000;
/** L'accord a moins de dix cases : une liste plus longue ne vient pas de l'app. */
const MAX_CONSENT_POINTS = 50;

class BadRequest extends Error {}

voice.use('*', async (c, next) => {
  const token = c.req.header('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!TOKEN_RE.test(token)) return c.json({ erreur: 'lien_inconnu' }, 401);
  const tokenHash = await sha256Hex(token);

  // Limite principale par jeton. La limite par adresse IP reste large : au Niger, beaucoup
  // d'abonnés d'un même opérateur sortent par la même adresse.
  const ip = c.req.header('CF-Connecting-IP') ?? 'inconnue';
  const loadTest = Date.now() < Date.parse(c.env.CHARGE_JUSQUA ?? '');
  const [byToken, byIp] = await Promise.all([
    c.env.RL_TOKEN?.limit({ key: tokenHash }),
    loadTest ? undefined : c.env.RL_IP?.limit({ key: ip }),
  ]);
  if (byToken?.success === false || byIp?.success === false) {
    return c.json({ erreur: 'trop_de_requetes' }, 429);
  }
  c.set('tokenHash', tokenHash);
  await next();
});

voice.onError((error, c) => {
  if (error instanceof VoiceError) {
    return c.json({ erreur: error.code }, businessStatus(error.code) as 400);
  }
  if (error instanceof BadRequest) return c.json({ erreur: 'requete_invalide' }, 400);
  console.error(`voix ${new URL(c.req.url).pathname} : ${error.message}`);
  return c.json({ erreur: 'erreur_interne' }, 500);
});

/** Durée de validité des adresses des audios (accord, audio modèle d'une phrase). */
const LISTEN_URL_SECONDS = 60 * 60;

type ConsentAudios = Record<string, Record<string, string>>;

voice.get('/session', async (c) => {
  const session = await rpc<{ consentement?: { audios?: ConsentAudios } | null }>(
    c.env,
    'voice_session',
    { p_token_hash: c.get('tokenHash') },
  );
  // Audios de l'accord : la base donne leurs clés, l'app reçoit des adresses signées.
  const audios = session?.consentement?.audios;
  if (audios) {
    for (const byKind of Object.values(audios)) {
      for (const [kind, key] of Object.entries(byKind)) {
        byKind[kind] = await presignUrl(c.env, 'GET', key, LISTEN_URL_SECONDS);
      }
    }
  }
  return c.json(session);
});

voice.post('/consentement', async (c) => {
  const body = await readBody(c.req.raw);
  const points = body.points;
  if (
    !Array.isArray(points) ||
    points.length > MAX_CONSENT_POINTS ||
    !points.every((p) => typeof p === 'string' && p.length <= 60)
  ) {
    throw new BadRequest();
  }
  return c.json(
    await rpc(c.env, 'voice_consent', {
      p_token_hash: c.get('tokenHash'),
      p_consent_id: integer(body.consentement_id),
      p_points: points,
      p_ui_language: uiLanguage(body.langue_interface),
      p_full_name: optionalText(body.nom, 200),
      p_contact: optionalText(body.contact, 200),
    }),
  );
});

voice.post('/rappel', async (c) => {
  const body = await readBody(c.req.raw);
  await rpc(c.env, 'voice_reminder', {
    p_token_hash: c.get('tokenHash'),
    p_ui_language: uiLanguage(body.langue_interface),
  });
  return c.json({ ok: true });
});

voice.post('/fiche', async (c) => {
  const body = await readBody(c.req.raw);
  await rpc(c.env, 'voice_profile', {
    p_token_hash: c.get('tokenHash'),
    p_gender: optionalText(body.sexe, 20),
    p_age_range: optionalText(body.tranche_age, 10),
    p_region: label(body.region),
    p_mother_tongue: label(body.langue_maternelle),
    p_phone_model: optionalText(body.telephone, 100),
  });
  return c.json({ ok: true });
});

voice.post('/tutoriel', async (c) => {
  await rpc(c.env, 'voice_tutorial_done', { p_token_hash: c.get('tokenHash') });
  return c.json({ ok: true });
});

voice.get('/phrases', async (c) =>
  c.json(await sentences(c.env, 'voice_sentences', c.get('tokenHash'))),
);

/** « Encore 20 phrases » : ouvre la série suivante. Même réponse que `/phrases`. */
voice.post('/encore', async (c) =>
  c.json(await sentences(c.env, 'voice_more', c.get('tokenHash'))),
);

async function sentences(env: Env, fn: 'voice_sentences' | 'voice_more', tokenHash: string) {
  const batch = await rpc<{ seance?: Record<string, unknown> & { reference_cle?: string | null } }>(
    env,
    fn,
    { p_token_hash: tokenHash },
  );
  // Voix principale : l'audio de référence s'écoute par une adresse signée, jamais par sa clé.
  if (batch.seance) {
    const { reference_cle: key, ...seance } = batch.seance;
    batch.seance = {
      ...seance,
      ...(key ? { reference_url: await presignUrl(env, 'GET', key, LISTEN_URL_SECONDS) } : {}),
    };
  }
  return batch;
}

interface Prepared {
  cle: string;
  prise: number;
  statut: 'en_envoi' | 'recu';
}

/**
 * Étape 2 de l'envoi : réserve la ligne en base et renvoie une URL signée vers R2, avec un
 * « jeton d'envoi » qui lie cette clé de fichier à cette voix et à cet enregistrement : à la
 * confirmation, l'API n'a pas besoin de redemander la clé à la base (un appel de moins).
 */
voice.post('/envoi/preparer', async (c) => {
  const body = await readBody(c.req.raw);
  // Ancienne version de l'app (sans `taille`) : pas définitif, l'audio repartira après sa mise à
  // jour. Ce code n'est donc pas dans les refus définitifs de la file d'envoi.
  if (body.taille === undefined) return c.json({ erreur: 'mise_a_jour_requise' }, 426);
  const size = integer(body.taille);
  if (size > MAX_AUDIO_BYTES) return c.json({ erreur: 'fichier_trop_gros' }, 413);
  const prepared = await prepare(c.env, c.get('tokenHash'), body);
  if (prepared.statut === 'recu') return c.json({ deja_recu: true, cle: prepared.cle });
  const url = await presignUrl(c.env, 'PUT', prepared.cle, UPLOAD_URL_SECONDS, { size });
  const ticket = await uploadTicket(c.env, c.get('tokenHash'), body.id as string, prepared.cle);
  return c.json({
    url,
    cle: prepared.cle,
    prise: prepared.prise,
    deja_recu: false,
    jeton_envoi: ticket,
  });
});

/** Étape 4 : vérifie le fichier arrivé dans R2, puis confirme en base (idempotent). */
voice.post('/envoi/confirmer', async (c) => {
  const body = await readBody(c.req.raw);
  const tokenHash = c.get('tokenHash');
  // Avec un jeton d'envoi valide, la clé du fichier est connue sans appeler la base. Sinon
  // (ancienne version de l'app), on la redemande : la base vérifie que l'audio est à cette voix.
  let key: string;
  if (
    isUuid(body.id) &&
    typeof body.cle === 'string' &&
    typeof body.jeton_envoi === 'string' &&
    safeEqual(body.jeton_envoi, await uploadTicket(c.env, tokenHash, body.id, body.cle))
  ) {
    key = body.cle;
  } else {
    const prepared = await prepare(c.env, tokenHash, body);
    if (prepared.statut === 'recu') return c.json({ deja_recu: true });
    key = prepared.cle;
  }

  const wav = await inspectStoredWav(c.env, key);
  if (typeof wav === 'string') return c.json({ erreur: wav }, WAV_ERROR_STATUS[wav]);
  // Spec §4 : WAV mono 16 bits ; 16 kHz pour les voix variées, fréquence native pour la principale.
  const expectedRate = key.includes('/varie/')
    ? wav.sampleRate === 16_000
    : wav.sampleRate >= 16_000;
  if (wav.channels !== 1 || wav.bits !== 16 || !expectedRate) {
    await c.env.AUDIO.delete(key);
    return c.json({ erreur: 'format_invalide' }, 422);
  }

  return c.json(
    await rpc(c.env, 'voice_confirm_upload', {
      p_token_hash: tokenHash,
      p_recording_id: body.id,
      // Taille, durée et fréquence viennent du fichier lu par l'API, pas du navigateur.
      p_size_bytes: wav.size,
      p_duration_ms: wav.durationMs,
      p_sample_rate: wav.sampleRate,
      p_client_metrics: smallJson(body.mesures),
      p_mic_settings: smallJson(body.micro),
    }),
  );
});

/** Mode « écouter puis répéter » : adresse de l'audio modèle d'une phrase. */
voice.get('/modele/:sentenceId', async (c) => {
  const sentenceId = Number(c.req.param('sentenceId'));
  if (!Number.isSafeInteger(sentenceId) || sentenceId <= 0) throw new BadRequest();
  const key = await rpc<string | null>(c.env, 'voice_model_key', {
    p_token_hash: c.get('tokenHash'),
    p_sentence_id: sentenceId,
  });
  if (!key) return c.json({ erreur: 'introuvable' }, 404);
  return c.json({ url: await presignUrl(c.env, 'GET', key, LISTEN_URL_SECONDS) });
});

/** « Parler librement » : adresse de l'image d'une question. */
voice.get('/image/:sentenceId', async (c) => {
  const sentenceId = Number(c.req.param('sentenceId'));
  if (!Number.isSafeInteger(sentenceId) || sentenceId <= 0) throw new BadRequest();
  const key = await rpc<string | null>(c.env, 'voice_image_key', {
    p_token_hash: c.get('tokenHash'),
    p_sentence_id: sentenceId,
  });
  if (!key) return c.json({ erreur: 'introuvable' }, 404);
  return c.json({ url: await presignUrl(c.env, 'GET', key, LISTEN_URL_SECONDS) });
});

voice.post('/sauter', async (c) => {
  const body = await readBody(c.req.raw);
  await rpc(c.env, 'voice_skip_sentence', {
    p_token_hash: c.get('tokenHash'),
    p_sentence_id: integer(body.phrase_id),
  });
  return c.json({ ok: true });
});

/** Classement des voix, avec les surnoms choisis (jamais les noms). */
voice.get('/classement', async (c) =>
  c.json(await rpc(c.env, 'voice_ranking', { p_token_hash: c.get('tokenHash') })),
);

/** Lettres de toutes les langues, chiffres, espaces, apostrophes, traits d'union et points. */
const NICKNAME_RE = /^[\p{L}\p{M}\p{N} '’ʼ.-]*$/u;
/** Lettres russes et grecques : elles imitent les nôtres (« Аdmin »), et aucune langue d'ici ne s'en sert. */
const LOOKALIKE_RE = /[\p{Script=Cyrillic}\p{Script=Greek}]/u;

/** Choisir son surnom ; vide : redevenir anonyme. Les autres règles sont dans la base. */
voice.post('/surnom', async (c) => {
  const body = await readBody(c.req.raw);
  if (typeof body.surnom !== 'string' || body.surnom.length > 100) throw new BadRequest();
  if (!NICKNAME_RE.test(body.surnom) || LOOKALIKE_RE.test(body.surnom))
    return c.json({ erreur: 'surnom_invalide' }, 400);
  await rpc(c.env, 'voice_set_nickname', {
    p_token_hash: c.get('tokenHash'),
    p_nickname: body.surnom,
  });
  return c.json({ ok: true });
});

/** Jeton d'envoi : signature de (voix, enregistrement, clé du fichier). */
function uploadTicket(env: Env, tokenHash: string, recordingId: string, key: string) {
  return hmacHex(env.SUPABASE_SECRET_KEY, 'envois', `${tokenHash}:${recordingId}:${key}`);
}

function prepare(env: Env, tokenHash: string, body: Body): Promise<Prepared> {
  if (!isUuid(body.id)) throw new BadRequest();
  return rpc<Prepared>(env, 'voice_prepare_upload', {
    p_token_hash: tokenHash,
    p_recording_id: body.id,
    p_sentence_id: integer(body.phrase_id),
  });
}

async function readBody(request: Request): Promise<Body> {
  const body = (await request.json().catch(() => null)) as unknown;
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequest();
  return body as Body;
}

function integer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0)
    throw new BadRequest();
  return value;
}

function uiLanguage(value: unknown): string {
  if (typeof value !== 'string' || !UI_LANGUAGES.includes(value)) throw new BadRequest();
  return value;
}

function optionalText(value: unknown, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > max) throw new BadRequest();
  return value;
}

/**
 * Région ou langue maternelle : un code de la liste de l'app (« niamey », « zarma »…). Un texte qui
 * commence par « = » deviendrait une formule dans le tableau d'un export ouvert avec Excel.
 */
function label(value: unknown): string | null {
  const text = optionalText(value, 40);
  if (text && !/^\p{L}[\p{L}\p{M} _-]*$/u.test(text)) throw new BadRequest();
  return text;
}

function smallJson(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return null;
  return JSON.stringify(value).length <= MAX_CLIENT_JSON ? value : null;
}
