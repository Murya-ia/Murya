// Un seul lecteur pour toute une liste d'audios : un son à la fois, téléchargé seulement quand on
// l'écoute (les données mobiles coûtent cher), puis gardé tant que la liste est ouverte.

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Session } from '@supabase/supabase-js';
import { loadSound, type Sound } from './audio';

export type EtatLecteur = 'arret' | 'chargement' | 'lecture' | 'pause' | 'erreur';

export interface Lecteur {
  /** À poser sur l'unique <audio> de la liste, avec `onPlay` et `onPause` = `suivre`. */
  audio: RefObject<HTMLAudioElement | null>;
  suivre: () => void;
  /** Audio choisi (null : aucun), et son contenu une fois téléchargé. */
  choisi: string | null;
  son: Sound | null;
  etat: EtatLecteur;
  /** Lance un audio. À appeler pendant un toucher la première fois (voir plus bas). */
  jouer: (id: string) => Promise<void>;
  pause: () => void;
  reprendre: () => void;
  /** Télécharge un audio à l'avance, pour l'enchaîner sans attente. */
  preparer: (id: string) => void;
}

export function useLecteur(session: Session): Lecteur {
  const audio = useRef<HTMLAudioElement | null>(null);
  const sounds = useRef(new Map<string, Promise<Sound>>());
  /** Audio qu'on attend : si on en touche un autre pendant le téléchargement, il est oublié. */
  const awaited = useRef<string | null>(null);
  const unlocked = useRef(false);
  const [choisi, setChoisi] = useState<string | null>(null);
  const [son, setSon] = useState<Sound | null>(null);
  const [etat, setEtat] = useState<EtatLecteur>('arret');

  // En fermant la liste : plus de son, et la mémoire est rendue.
  useEffect(() => {
    const kept = sounds.current;
    return () => {
      awaited.current = null;
      for (const sound of kept.values()) {
        sound.then(
          (s) => URL.revokeObjectURL(s.url),
          () => {},
        );
      }
      kept.clear();
    };
  }, []);

  const load = useCallback(
    (id: string): Promise<Sound> => {
      const known = sounds.current.get(id);
      if (known) return known;
      const loading = loadSound(session, id);
      sounds.current.set(id, loading);
      // Échec (réseau coupé) : on l'oublie, pour pouvoir réessayer.
      loading.catch(() => sounds.current.delete(id));
      return loading;
    },
    [session],
  );

  /** L'état suit le vrai lecteur : casque débranché, bouton du téléphone… */
  const suivre = useCallback(() => {
    const a = audio.current;
    if (!a || awaited.current) return;
    setEtat(a.paused ? 'pause' : 'lecture');
  }, []);

  const jouer = useCallback(
    async (id: string) => {
      const a = audio.current;
      if (!a) return;
      awaited.current = id;
      setChoisi(id);
      setSon(null);
      setEtat('chargement');
      // iPhone : hors d'un toucher (audio qu'on télécharge encore, phrase suivante), un son ne part
      // que si ce lecteur a déjà été lancé pendant un toucher. On le lance donc tout de suite, à vide.
      if (!unlocked.current) {
        unlocked.current = true;
        a.play().catch(() => {});
      }
      a.pause();
      try {
        const sound = await load(id);
        if (awaited.current !== id) return;
        awaited.current = null;
        setSon(sound);
        a.src = sound.url;
        await a.play();
      } catch (error) {
        const name = (error as Error).name;
        // Arrêté aussitôt lancé, ou le téléphone veut un toucher : le son est prêt, en pause.
        if (name === 'AbortError' || name === 'NotAllowedError') return suivre();
        if (awaited.current && awaited.current !== id) return;
        awaited.current = null;
        setEtat('erreur');
      }
    },
    [load, suivre],
  );

  const pause = useCallback(() => {
    // Un audio encore en téléchargement ne partira pas tout seul.
    awaited.current = null;
    audio.current?.pause();
    setEtat('pause');
  }, []);

  const reprendre = useCallback(() => {
    if (son) audio.current?.play().catch(suivre);
    else if (choisi) void jouer(choisi);
  }, [son, choisi, jouer, suivre]);

  const preparer = useCallback((id: string) => void load(id).catch(() => {}), [load]);

  return { audio, suivre, choisi, son, etat, jouer, pause, reprendre, preparer };
}
