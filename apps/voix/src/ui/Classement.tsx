// Classement des personnes qui enregistrent le plus : cette semaine ou depuis le début, dans son
// groupe ou parmi tout le monde. Jamais de vrai nom : un surnom, choisi ici, ou « Voix anonyme ».
// Rien ne s'affiche tant que le serveur n'a pas répondu : c'est un plus, jamais un obstacle.

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError, type Api } from '../data/api';
import { useT, type TextKey } from '../i18n/i18n';
import { errorKey } from './ErrorMessage';
import { Icon } from './icons';
import { Pastille, Tuile } from './Pastille';

interface Place {
  rang: number;
  surnom: string | null;
  phrases: number;
  moi: boolean;
}
interface Board {
  participants: number;
  premiers: Place[];
  /** Ma place ; null : rien d'enregistré sur la période. `manque` : phrases pour passer devant. */
  moi: { rang: number; phrases: number; manque: number | null; devant: string | null } | null;
}
type Period = 'semaine' | 'total';
type Scope = 'groupe' | 'tous';
interface Ranking {
  surnom: string | null;
  /** L'équipe a masqué ce surnom : la personne en choisit un autre. */
  masque: boolean;
  tableaux: Record<Period, { tous: Board; groupe?: Board }>;
}

/** Lignes montrées d'abord ; « Voir les 10 premiers » donne les autres. */
const SHORT = 5;
const NICKNAME_ERRORS = ['surnom_pris', 'surnom_invalide', 'surnom_vrai_nom', 'surnom_refuse'];

export function Classement({
  api,
  refresh = '',
}: {
  api: Api;
  /** Change quand il faut relire le classement (les dernières phrases viennent de partir). */
  refresh?: string;
}) {
  const t = useT();
  const [ranking, setRanking] = useState<Ranking | null>(null);
  const [period, setPeriod] = useState<Period>('semaine');
  const [scope, setScope] = useState<Scope>('groupe');
  const [all, setAll] = useState(false);

  const load = useCallback(
    () =>
      api
        .get<Ranking>('/voix/classement')
        .then(setRanking)
        .catch(() => {}),
    [api],
  );
  useEffect(() => void load(), [load, refresh]);

  if (!ranking) return null;
  const boards = ranking.tableaux[period];
  // Seul dans son groupe : le classement de tout le monde dit plus de choses.
  const withGroup = (ranking.tableaux.total.groupe?.participants ?? 0) > 1;
  const shown: Scope = withGroup ? scope : 'tous';
  const board = boards[shown] ?? boards.tous;
  const lines = board.premiers.slice(0, all ? undefined : SHORT);
  const me = board.moi;

  return (
    <section className="carte classement" aria-label={t('classement.titre')}>
      <div className="carte-tete">
        <Tuile icone="trophee" orange />
        <h2>{t('classement.titre')}</h2>
      </div>
      <Onglets
        choices={{ semaine: 'classement.semaine', total: 'classement.total' }}
        value={period}
        onChange={setPeriod}
      />
      {withGroup && (
        <Onglets
          choices={{ groupe: 'classement.groupe', tous: 'classement.tous' }}
          value={shown}
          onChange={setScope}
        />
      )}

      <p className="ma-place" aria-live="polite">
        {me ? (
          <>
            <strong>
              {t(me.rang === 1 ? 'classement.premier' : 'classement.rang', { rang: me.rang })}
            </strong>{' '}
            {me.manque === null
              ? t('classement.en_tete')
              : t(me.manque === 1 ? 'classement.manque_une' : 'classement.manque', {
                  n: me.manque,
                  nom: me.devant ?? t('classement.devant_anonyme'),
                })}
          </>
        ) : (
          t(period === 'semaine' ? 'classement.pas_encore_semaine' : 'classement.pas_encore')
        )}
      </p>

      {board.premiers.length > 0 && (
        <ol className="places">
          {lines.map((p, i) => (
            <Ligne key={i} {...p} surnom={p.moi ? ranking.surnom : p.surnom} />
          ))}
          {me && !lines.some((p) => p.moi) && (
            <Ligne rang={me.rang} phrases={me.phrases} surnom={ranking.surnom} moi loin />
          )}
        </ol>
      )}
      {!all && board.premiers.length > SHORT && (
        <button className="lien" onClick={() => setAll(true)}>
          {t('classement.voir_plus')}
        </button>
      )}
      <Surnom api={api} ranking={ranking} onSaved={load} />
      <p className="aide">{t('classement.regle')}</p>
    </section>
  );
}

function Ligne({ rang, surnom, phrases, moi, loin = false }: Place & { loin?: boolean }) {
  const t = useT();
  return (
    <li className={`${moi ? 'moi' : ''}${loin ? ' loin' : ''}`}>
      <span className={`rang rang-${rang}`}>{rang}</span>
      <span className="qui">
        {moi ? t('classement.vous') : (surnom ?? t('classement.anonyme'))}
        {moi && surnom && <small>{surnom}</small>}
      </span>
      <strong>{phrases}</strong>
    </li>
  );
}

function Onglets<V extends string>({
  choices,
  value,
  onChange,
}: {
  choices: Record<V, TextKey>;
  value: V;
  onChange: (value: V) => void;
}) {
  const t = useT();
  return (
    <div className="onglets" role="group">
      {(Object.keys(choices) as V[]).map((id) => (
        <button
          key={id}
          className={value === id ? 'actif' : ''}
          aria-pressed={value === id}
          onClick={() => onChange(id)}
        >
          {t(choices[id])}
        </button>
      ))}
    </div>
  );
}

/** Choisir, changer ou enlever son surnom. */
function Surnom({
  api,
  ranking,
  onSaved,
}: {
  api: Api;
  ranking: Ranking;
  onSaved: () => Promise<void>;
}) {
  const t = useT();
  const current = ranking.masque ? '' : (ranking.surnom ?? '');
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TextKey | null>(null);

  async function save(surnom: string) {
    setBusy(true);
    setError(null);
    try {
      await api.post('/voix/surnom', { surnom });
      await onSaved();
      setOpen(false);
    } catch (e) {
      const known = e instanceof ApiError && NICKNAME_ERRORS.includes(e.code);
      setError(known ? (`erreur.${e.code}` as TextKey) : errorKey(e));
    }
    setBusy(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (name.trim()) void save(name.trim());
  }

  if (!open) {
    return (
      <>
        {ranking.masque && <p className="message alerte">{t('classement.masque')}</p>}
        <button
          className={`${current ? 'lien' : 'secondaire'} avec-icone`}
          onClick={() => {
            setName(current);
            setOpen(true);
          }}
        >
          <Icon name="personne" size={20} />
          {t(current ? 'classement.changer' : 'classement.choisir')}
        </button>
      </>
    );
  }
  return (
    <form className="surnom" onSubmit={submit}>
      <label htmlFor="surnom">{t('classement.surnom')}</label>
      <input
        id="surnom"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={20}
        autoComplete="off"
        placeholder={t('classement.exemple')}
      />
      <p className="aide">{t('classement.visible')}</p>
      {error && (
        <p className="message erreur" role="alert">
          {t(error)}
        </p>
      )}
      <button type="submit" disabled={busy}>
        {t('classement.enregistrer')} <Pastille icone="valider" />
      </button>
      <button
        type="button"
        className="lien"
        disabled={busy}
        onClick={() => (current ? void save('') : setOpen(false))}
      >
        {t(current ? 'classement.enlever' : 'classement.rester_anonyme')}
      </button>
    </form>
  );
}
