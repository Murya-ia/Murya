import { Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import type { Env } from './env';
import { processPendingErasures } from './erasure';
import { downloads } from './exports';
import { checkR2 } from './r2';
import { proof } from './routes/proof';
import { team } from './routes/team';
import { voice } from './routes/voice';
import { businessStatus, rpc, VoiceError } from './supabase';
import { allowedOrigins } from './util';

const app = new Hono<{ Bindings: Env }>();

app.use('*', (c, next) =>
  cors({
    origin: (origin) => (allowedOrigins(c.env.ALLOWED_ORIGINS).includes(origin) ? origin : null),
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86_400,
  })(c, next),
);
// Le jeton des voix est dans l'URL de l'app : aucun « Referer » ne doit le transmettre ailleurs.
app.use('*', secureHeaders({ referrerPolicy: 'no-referrer' }));

// Aucune demande des voix ne dépasse quelques Ko (les audios vont droit dans R2) : un corps énorme
// est refusé avant d'être lu.
const MAX_BODY_BYTES = 64 * 1024;
for (const path of ['/inscription', '/voix/*', '/preuve/*']) {
  app.use(
    path,
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => c.json({ erreur: 'requete_invalide' }, 413),
    }),
  );
}

// Routes hors parcours des voix (celles-ci ont leur propre limite, par jeton et par adresse) :
// limite par adresse IP, pour freiner les essais en série et les envois répétés.
const limitByIp: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const ip = c.req.header('CF-Connecting-IP') ?? 'inconnue';
  const result = await c.env.RL_TEAM?.limit({ key: ip });
  if (result?.success === false) return c.json({ erreur: 'trop_de_requetes' }, 429);
  await next();
};
for (const path of ['/sante', '/inscription', '/telechargement/*', '/preuve/*', '/equipe/*']) {
  app.use(path, limitByIp);
}

// Page de santé (spec §10, observabilité).
// `/sante?verifier=r2` vérifie en plus que les téléphones peuvent envoyer leurs audios : clés R2, puis
// autorisation donnée au site des voix (deux questions, sans rien créer).
app.get('/sante', async (c) => {
  const health = { environnement: c.env.ENVIRONMENT, heure: new Date().toISOString() };
  if (c.req.query('verifier') !== 'r2') return c.json({ ok: true, ...health });
  const r2 = await checkR2(c.env, allowedOrigins(c.env.ALLOWED_ORIGINS)[0] ?? '');
  return c.json({ ok: r2 === 'ok', ...health, r2 }, r2 === 'ok' ? 200 : 503);
});

// Inscription libre, ou par un lien de groupe (`groupe` : la langue vient alors du lien). Crée la
// participation et renvoie son jeton. Aucun jeton requis pour l'appeler (c'est son but), mais la
// limite par adresse IP (ci-dessus) freine les abus.
const LANGUAGE_RE = /^[a-z]{2,3}$/;
const GROUP_RE = /^[a-z0-9]{1,20}$/;
app.post('/inscription', async (c) => {
  const ip = c.req.header('CF-Connecting-IP') ?? 'inconnue';
  if ((await c.env.RL_JOIN?.limit({ key: ip }))?.success === false) {
    return c.json({ erreur: 'trop_de_requetes' }, 429);
  }
  const body = (await c.req.json().catch(() => ({}))) as { langue?: unknown; groupe?: unknown };
  const langue = typeof body.langue === 'string' ? body.langue : 'dje';
  if (!LANGUAGE_RE.test(langue)) return c.json({ erreur: 'requete_invalide' }, 400);
  const groupe = typeof body.groupe === 'string' ? body.groupe.trim().toLowerCase() : null;
  if (groupe !== null && !GROUP_RE.test(groupe)) return c.json({ erreur: 'groupe_inconnu' }, 404);
  try {
    const result = await rpc(c.env, 'voice_self_register', {
      p_language: langue,
      p_group_code: groupe,
    });
    return c.json(result);
  } catch (error) {
    if (error instanceof VoiceError) {
      return c.json({ erreur: error.code }, businessStatus(error.code) as 400);
    }
    console.error(`inscription : ${(error as Error).message}`);
    return c.json({ erreur: 'erreur_interne' }, 500);
  }
});

app.route('/telechargement', downloads);
app.route('/preuve', proof);
app.route('/voix', voice);
app.route('/equipe', team);

app.notFound((c) => c.json({ erreur: 'introuvable' }, 404));

app.onError((error, c) => {
  // Jamais de donnée personnelle ni de jeton dans les journaux : seulement le message d'erreur.
  console.error(`${c.req.method} ${new URL(c.req.url).pathname} : ${error.message}`);
  return c.json({ erreur: 'erreur_interne' }, 500);
});

export default {
  fetch: app.fetch,
  // Tâche planifiée (wrangler.toml, « crons ») : reprend les effacements de fichiers en attente.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      processPendingErasures(env).then(({ faites, echecs }) => {
        if (faites || echecs) console.log(`effacements repris : ${faites} faits, ${echecs} échecs`);
      }),
    );
  },
  // Pour les tests : `app.request(chemin, options, env)`.
  request: app.request,
};
