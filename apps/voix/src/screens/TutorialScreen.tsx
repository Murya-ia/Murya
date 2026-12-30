// Tutoriel (spec §3.4) : courte vidéo (1 min, sous-titrée) et conseils illustrés.
// La vidéo n'est jamais chargée toute seule : elle coûte des données mobiles (2 Mo). Un gros bouton
// l'ouvre ; les conseils et « J'ai compris » restent en vue sans elle.

import { useRef, useState } from 'react';
import type { Api } from '../data/api';
import { useLanguage, useT, type TextKey, type UiLanguage } from '../i18n/i18n';
import { EnTete } from '../ui/EnTete';
import { ErrorMessage } from '../ui/ErrorMessage';
import { Icon, type IconName } from '../ui/icons';
import { Pastille, Tuile } from '../ui/Pastille';

/** Vidéo du tutoriel par langue d'interface (fichiers de apps/voix/public, jamais mis en
 * cache d'avance). Sous-titres intégrés à l'image. Version zarma : à ajouter quand la voix off
 * aura été enregistrée par l'équipe ; en attendant, la version française. */
const VIDEOS: Partial<Record<UiLanguage, string>> = { fr: '/tutoriel-fr.mp4' };

const CONSEILS: [IconName, TextKey][] = [
  ['calme', 'tutoriel.conseil_calme'],
  ['autoriser', 'tutoriel.conseil_micro'],
  ['telephone', 'tutoriel.conseil_distance'],
  ['temps', 'tutoriel.conseil_attendre'],
  ['naturel', 'tutoriel.conseil_naturel'],
];

export function TutorialScreen({ api, onDone }: { api: Api; onDone: () => Promise<void> }) {
  const t = useT();
  const video = VIDEOS[useLanguage()] ?? VIDEOS.fr;
  const player = useRef<HTMLVideoElement>(null);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function watch() {
    setOpened(true);
    // Lancée dans le toucher lui-même : sinon, l'iPhone refuse le son. En cas de refus, la personne
    // a les boutons de la vidéo.
    void player.current?.play()?.catch(() => {});
  }

  async function done() {
    setBusy(true);
    try {
      await api.post('/voix/tutoriel');
      await onDone();
    } catch (e) {
      setError(e);
    }
    setBusy(false);
  }

  return (
    <main className="page">
      <EnTete titre={t('tutoriel.titre')} etape={3} humeur="ecoute" />
      {video ? (
        <>
          {!opened && (
            <button className="secondaire voir-video" onClick={watch}>
              <span className="rond">
                <Icon name="lecture" size={28} />
              </span>
              <span>
                {t('tutoriel.voir')}
                <small>{t('tutoriel.duree')}</small>
              </span>
            </button>
          )}
          <video
            ref={player}
            hidden={!opened}
            className="video"
            src={video}
            poster={opened ? '/tutoriel-affiche.jpg' : undefined}
            controls
            preload="none"
            playsInline
          ></video>
        </>
      ) : (
        <p className="aide">{t('tutoriel.video_absente')}</p>
      )}
      <ol className="fil conseils">
        {CONSEILS.map(([icon, text], i) => (
          <li key={text}>
            <Tuile icone={icon} orange={i % 2 === 1} /> <span>{t(text)}</span>
          </li>
        ))}
      </ol>
      <ErrorMessage error={error} />
      <button className="principal" onClick={() => void done()} disabled={busy}>
        {t('tutoriel.passer')} <Pastille />
      </button>
    </main>
  );
}
