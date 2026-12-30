// Consentement (spec §3.2) : le texte versionné, un point par carte. « J'accepte » fait passer à la
// carte suivante ; « Tout accepter », toujours en bas de l'écran, accepte tous les points d'un coup.
// Puis une dernière page les rappelle tous, demande le nom (la première fois) et « Je donne mon
// accord » : rien n'est enregistré avant. Pas d'audio : les personnes qui lisent peu passent par le
// consentement oral assisté (recruteur).

import { useRef, useState, type FormEvent } from 'react';
import type { Api } from '../data/api';
import { consentText } from '../data/consent';
import type { Session } from '../data/session';
import { useLanguage, useT, type TextKey } from '../i18n/i18n';
import { EnTete } from '../ui/EnTete';
import { ErrorMessage } from '../ui/ErrorMessage';
import { Icon, type IconName } from '../ui/icons';
import { useMissing } from '../ui/manque';
import { Pastille, Tuile } from '../ui/Pastille';
import { vibrate } from '../ui/press';
import { useGlideToTop, useScrollToTop } from '../ui/useScrollToTop';

/** Le dessin et le titre de chaque point. Le texte lui-même vient de la base, mot pour mot. */
const CARTES: Record<string, [IconName, TextKey]> = {
  enregistrement: ['micro', 'consentement.carte_voix'],
  entrainement_ia: ['etincelles', 'consentement.carte_ia'],
  usage_commercial: ['valise', 'consentement.carte_commerce'],
  cession: ['cle', 'consentement.carte_propriete'],
  benevolat: ['coeur', 'consentement.carte_benevole'],
  retrait: ['recommencer', 'consentement.carte_retrait'],
  donnees_personnelles: ['cadenas', 'consentement.carte_prive'],
  majeur: ['personne', 'consentement.carte_age'],
};

/** Le temps que la carte acceptée s'envole (styles.css : « envole »). */
const ENVOL_MS = 420;

export function ConsentScreen({
  api,
  session,
  onDone,
}: {
  api: Api;
  session: Session;
  onDone: () => Promise<void>;
}) {
  const t = useT();
  const language = useLanguage();
  const consent = session.consentement!;
  const text = consentText(session, language);
  const firstVisit = session.voix === null;
  const total = consent.points.length;

  // Points acceptés, dans l'ordre : c'est aussi la carte affichée. Au dernier, la page finale.
  const [accepted, setAccepted] = useState(0);
  /** « J'accepte » vient d'être touché : la carte s'en va. */
  const [leaving, setLeaving] = useState(false);
  /** Carte la plus loin montrée : si elles n'ont pas toutes été vues, la fin les montre. */
  const furthest = useRef(0);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const done = accepted === total;
  const missing = useMissing(!firstVisit || Boolean(name.trim()));
  useScrollToTop(done ? 'fin' : 'cartes');
  useGlideToTop(accepted);

  function accept() {
    if (leaving) return;
    vibrate(12);
    setLeaving(true);
    furthest.current = Math.max(furthest.current, accepted + 1);
    setTimeout(() => {
      setLeaving(false);
      setAccepted((n) => Math.min(total, n + 1));
    }, ENVOL_MS);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !missing.check()) return;
    setBusy(true);
    setError(null);
    try {
      await api.post('/voix/consentement', {
        consentement_id: consent.id,
        points: consent.points,
        langue_interface: language,
        nom: firstVisit ? name.trim() : undefined,
        contact: firstVisit && contact.trim() ? contact.trim() : undefined,
      });
      // Écran suivant, ou bouton de nouveau prêt si le réseau s'est coupé entre les deux.
      await onDone();
    } catch (e) {
      setError(e);
    }
    setBusy(false);
  }

  const card = (point: string): [IconName, TextKey | undefined] =>
    CARTES[point] ?? ['accord', undefined];
  const wording = (point: string) => text.points?.[point] ?? point;
  const fullText = text.intro && (
    <details className="texte-complet">
      <summary>{t('consentement.lire_complet')}</summary>
      <p className="texte-long">{text.intro}</p>
    </details>
  );

  if (done) {
    return (
      <main className="page" key="fin">
        <EnTete titre={t('consentement.titre')} etape={1} humeur="bravo" />
        <p className="tout-accepte">
          <span className="sceau">
            <Icon name="valider" size={30} />
          </span>
          <strong>{t('consentement.acceptes', { n: total })}</strong>
        </p>
        <form className="formulaire" ref={missing.form} noValidate onSubmit={(e) => void submit(e)}>
          {firstVisit && (
            <>
              <div className={missing.tried && !name.trim() ? 'manque' : ''}>
                <label htmlFor="nom">{t('consentement.nom')}</label>
                <input
                  id="nom"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  maxLength={200}
                />
              </div>
              <div>
                <label htmlFor="contact">{t('consentement.contact')}</label>
                <input
                  id="contact"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  autoComplete="tel"
                  inputMode="tel"
                  maxLength={200}
                />
              </div>
              <p className="aide">{t('consentement.nom_a_part')}</p>
            </>
          )}
          <ErrorMessage error={error} />
          {missing.tried && firstVisit && !name.trim() && (
            <p className="message alerte" role="status">
              {t('consentement.manque_nom')}
            </p>
          )}
          <button type="submit" disabled={busy}>
            {t(busy ? 'enregistrement.traitement' : 'consentement.donner')}{' '}
            <Pastille icone="valider" />
          </button>
        </form>
        <details className="texte-complet points-acceptes" open={furthest.current < total}>
          <summary>{t('consentement.relire', { n: total })}</summary>
          <ol>
            {consent.points.map((point, i) => (
              <li key={point}>
                <Tuile icone={card(point)[0]} orange={i % 2 === 1} />
                <span>{wording(point)}</span>
              </li>
            ))}
          </ol>
          <button type="button" className="secondaire" onClick={() => setAccepted(0)}>
            <Icon name="recommencer" size={20} /> {t('consentement.une_par_une')}
          </button>
        </details>
        {fullText}
      </main>
    );
  }

  const point = consent.points[accepted]!;
  const [icon, title] = card(point);
  return (
    <main className="page ecran-accord" key="cartes">
      <EnTete titre={t('consentement.titre')} etape={1} />
      {!firstVisit && <p className="message alerte">{t('consentement.nouvelle_version')}</p>}
      <div className={`paquet reste-${Math.min(3, total - accepted)}`}>
        <section
          key={point}
          className={`carte-accord${accepted % 2 === 1 ? ' orange' : ''}${leaving ? ' acceptee' : ''}`}
          aria-live="polite"
        >
          <div className="carte-image">
            {accepted > 0 && (
              <button
                type="button"
                className="precedent"
                aria-label={t('consentement.precedent')}
                onClick={() => !leaving && setAccepted(accepted - 1)}
              >
                <Icon name="suivant" size={22} />
              </button>
            )}
            <span
              className="jeton"
              aria-label={t('consentement.compte', { n: accepted + 1, total })}
            >
              {accepted + 1} / {total}
            </span>
            <span className="medaillon">
              <Icon name={icon} size={44} />
            </span>
          </div>
          {title && <h2>{t(title)}</h2>}
          <p>{wording(point)}</p>
          <button type="button" onClick={accept}>
            {t('consentement.accepter')} <Pastille icone="valider" />
          </button>
          {leaving && (
            <span className="sceau">
              <Icon name="valider" size={46} />
            </span>
          )}
        </section>
      </div>
      {fullText}
      <div className="barre-fixe">
        <button type="button" className="secondaire" onClick={() => !leaving && setAccepted(total)}>
          <Icon name="tout" size={26} /> {t('consentement.tout')}
        </button>
      </div>
    </main>
  );
}
