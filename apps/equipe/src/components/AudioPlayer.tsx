// Lecteur d'un audio de la collecte, avec sa forme d'onde (spec §5.4). L'audio est téléchargé
// dès que le lecteur s'affiche ; pour une longue liste, voir `lib/lecteur.ts`.

import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { loadSound, type Sound } from '../lib/audio';
import { useTeam } from '../lib/team';
import { IconeLecture, IconePause } from './Icones';
import { Onde } from './Onde';

export interface PlayerControl {
  toggle(): void;
}

export function AudioPlayer({
  recordingId,
  controlRef,
  compact = false,
}: {
  recordingId: string;
  controlRef?: MutableRefObject<PlayerControl | null>;
  compact?: boolean;
}) {
  const { session } = useTeam();
  const audio = useRef<HTMLAudioElement | null>(null);
  const [sound, setSound] = useState<Sound | null>(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let loaded: Sound | null = null;
    setSound(null);
    setPlaying(false);
    setError(false);
    loadSound(session, recordingId).then(
      (result) => {
        if (cancelled) return URL.revokeObjectURL(result.url);
        loaded = result;
        setSound(result);
      },
      () => {
        if (!cancelled) setError(true);
      },
    );
    return () => {
      cancelled = true;
      if (loaded) URL.revokeObjectURL(loaded.url);
    };
  }, [recordingId, session]);

  function toggle() {
    const a = audio.current;
    if (!a) return;
    if (a.paused) void a.play();
    else a.pause();
  }

  if (controlRef) controlRef.current = { toggle };

  if (error) return <p className="message erreur">Impossible de charger cet audio.</p>;

  return (
    <div className={`lecteur ${compact ? 'compact' : ''}`}>
      <button
        className="lecture"
        onClick={toggle}
        disabled={!sound}
        aria-label={playing ? 'Pause' : 'Lecture'}
      >
        {playing ? <IconePause /> : <IconeLecture />}
      </button>
      {sound ? (
        <Onde peaks={sound.peaks} audio={audio} playing={playing} height={compact ? 48 : 96} />
      ) : (
        <div className="onde chargement">Chargement…</div>
      )}
      {sound && sound.gain > 1.05 && !compact && (
        <span className="gain" title="Le fichier d'origine n'est pas modifié">
          Volume ×{Math.round(sound.gain)} pour l'écoute (niveau d'origine{' '}
          {sound.gain > 10 ? 'très ' : ''}bas)
        </span>
      )}
      {sound && sound.cutSeconds >= 1 && !compact && (
        <span className="gain" title="Le fichier d'origine n'est pas modifié">
          {Math.round(sound.cutSeconds)} s de blanc retirées pour l'écoute
        </span>
      )}
      {sound && (
        <audio
          ref={audio}
          src={sound.url}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
        />
      )}
    </div>
  );
}
