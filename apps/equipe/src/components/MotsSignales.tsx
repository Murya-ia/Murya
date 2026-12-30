// Les mots que Murya ne connaît pas, partout où il en montre : la bonne écriture à toucher, et de
// quoi ajouter chaque mot au dictionnaire de l'équipe. Un mot où l'on entend du français est montré
// à part. Rien ne change tout seul : ce sont des propositions.

import { useEffect, useRef, useState } from 'react';
import type { Sorte, UnknownWord } from '@murya/commun';
import type { Decision } from '../lib/motsDecides';
import { useTeam } from '../lib/team';
import { addedMessage, AjoutMot } from './AjoutMot';

/** Ceux qui écoutent les audios peuvent ajouter un mot. */
export function useCanAddWord(): boolean {
  const { has } = useTeam();
  return has('verificateur') || has('qualite') || has('admin');
}

/** « mot français modifié, de « cuisine » » */
function frenchLabel({ francais }: UnknownWord): string {
  const origins = [...new Set(francais.filter((f) => f.modifie).map((f) => f.mot))];
  if (origins.length === 0) return 'mot français';
  return `mot français modifié, de «\u00a0${origins.join('\u00a0» ou «\u00a0')}\u00a0»`;
}

/** Mots montrés à la fois : au-delà, l'écran d'un téléphone ne suffit plus. */
const MAX_SHOWN = 4;

/** Pendant la transcription : une ligne par mot, avec les écritures à toucher. */
export function MotsSignales({
  inconnus,
  onChoose,
  onAdd,
}: {
  inconnus: UnknownWord[];
  onChoose: (word: string, spelling: string, french: boolean) => void;
  onAdd: (word: string) => void;
}) {
  const french = inconnus.filter((word) => word.francais.length > 0);
  const others = inconnus.filter((word) => word.francais.length === 0);
  const canAdd = useCanAddWord();
  return (
    <>
      {french.length > 0 && (
        <Liste
          titre="On dirait du français"
          mots={french}
          aide="Touchez l’écriture française pour la prendre : le mot sera marqué [fr]. C’est un autre mot ? Laissez-le."
          onChoose={onChoose}
          onAdd={onAdd}
        />
      )}
      {others.length > 0 && (
        <Liste
          titre="Mots que Murya ne connaît pas"
          mots={others}
          aide={
            (others.some((word) => word.propositions.length > 0)
              ? 'Touchez la bonne écriture pour la prendre. '
              : '') + `Le mot est juste ? Laissez-le${canAdd ? ', ou ajoutez-le' : ''}.`
          }
          onChoose={onChoose}
          onAdd={onAdd}
        />
      )}
    </>
  );
}

function Liste({
  titre,
  mots,
  aide,
  onChoose,
  onAdd,
}: {
  titre: string;
  mots: UnknownWord[];
  aide: string;
  onChoose: (word: string, spelling: string, french: boolean) => void;
  onAdd: (word: string) => void;
}) {
  const { langue } = useTeam();
  const canAdd = useCanAddWord();
  const [all, setAll] = useState(false);
  const hidden = mots.length - MAX_SHOWN;
  return (
    <div className="mots-inconnus">
      <p>{titre}</p>
      <ul>
        {(all ? mots : mots.slice(0, MAX_SHOWN)).map((word) => {
          const { mot, propositions, francais } = word;
          const choices = [
            ...francais.map((f) => [f.ecriture, true] as const),
            ...propositions.map((choice) => [choice, false] as const),
          ];
          return (
            <li key={mot} lang={langue.code}>
              <span>
                <strong>{mot}</strong>
                {choices.map(([choice, isFrench]) => (
                  <button
                    key={choice}
                    type="button"
                    className={isFrench ? 'proposition francais' : 'proposition'}
                    aria-label={`Écrire « ${choice} » au lieu de « ${mot} »`}
                    onClick={() => onChoose(mot, choice, isFrench)}
                  >
                    {choice}
                  </button>
                ))}
                {francais.length > 0 && <small lang="fr">{frenchLabel(word)}</small>}
              </span>
              {canAdd && (
                <button
                  type="button"
                  className="lien"
                  aria-label={`Ajouter « ${mot} » au dictionnaire`}
                  onClick={() => onAdd(mot)}
                >
                  + Ajouter
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {hidden > 0 && (
        <button type="button" className="lien voir-plus" onClick={() => setAll(!all)}>
          {all ? 'Voir moins' : `Voir ${hidden > 1 ? `les ${hidden} autres` : 'l’autre mot'}`}
        </button>
      )}
      <p className="aide">{aide}</p>
    </div>
  );
}

/** Ailleurs (textes validés, essai des règles) : les mots, à toucher pour les ajouter. */
export function MotsAAjouter({
  inconnus,
  french,
  decisions,
  onDecided,
}: {
  inconnus: UnknownWord[];
  french?: string | null;
  decisions: Decision[];
  onDecided: () => Promise<void>;
}) {
  const { langue } = useTeam();
  const canAdd = useCanAddWord();
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  function onAdded(spelling: string, sorte: Sorte) {
    setAdding(null);
    setAdded(addedMessage(spelling, sorte));
    void onDecided();
  }

  if (inconnus.length === 0 && !adding && !added) return null;
  return (
    <div className="mots-a-ajouter">
      {inconnus.length > 0 && (
        <p>
          <span>Mots que Murya ne connaît pas :</span>
          {inconnus.map(({ mot }) =>
            canAdd ? (
              <button
                key={mot}
                type="button"
                className="proposition"
                lang={langue.code}
                aria-label={`Ajouter « ${mot} » au dictionnaire`}
                aria-expanded={adding === mot}
                onClick={() => {
                  setAdded(null);
                  setAdding(adding === mot ? null : mot);
                }}
              >
                + {mot}
              </button>
            ) : (
              <strong key={mot} lang={langue.code}>
                {mot}
              </strong>
            ),
          )}
        </p>
      )}
      {adding && (
        <AjoutMot
          key={adding}
          mot={adding}
          french={french}
          decisions={decisions}
          onClose={() => setAdding(null)}
          onAdded={onAdded}
        />
      )}
      {added && (
        <p className="message succes" role="status">
          {added}
        </p>
      )}
    </div>
  );
}

/** Le titre d'une page, avec « + Ajouter un mot » toujours à portée de main. */
export function TitreAvecAjout({
  titre,
  bouton,
  decisions,
  onDecided,
}: {
  titre: string;
  /** Faux quand un texte s'écrit : le même bouton est alors sous la case du texte. */
  bouton: boolean;
  decisions: Decision[];
  onDecided: () => Promise<void>;
}) {
  const canAdd = useCanAddWord();
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!bouton) setAdded(null);
  }, [bouton]);

  function close() {
    setAdding(false);
    button.current?.focus();
  }

  return (
    <>
      <div className="titre-ligne">
        <h1>{titre}</h1>
        {canAdd && (bouton || adding) && (
          <button
            type="button"
            ref={button}
            className="petit secondaire"
            aria-expanded={adding}
            onClick={() => {
              setAdded(null);
              setAdding(!adding);
            }}
          >
            + Ajouter un mot
          </button>
        )}
      </div>
      {adding && (
        <div className="ajout-en-haut">
          <AjoutMot
            decisions={decisions}
            onClose={close}
            onAdded={(spelling, sorte) => {
              close();
              setAdded(addedMessage(spelling, sorte));
              void onDecided();
            }}
          />
        </div>
      )}
      {added && (
        <p className="message succes" role="status">
          {added}
        </p>
      )}
    </>
  );
}
