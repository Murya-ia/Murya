// « Votre groupe a enregistré 240 phrases sur 500 » : ce que tout le monde a fait ensemble.

import type { Group } from '../data/session';
import { useT } from '../i18n/i18n';
import { Tuile } from './Pastille';

const count = (n: number) => n.toLocaleString('fr-FR');

export function GroupProgress({ group }: { group: Group }) {
  const t = useT();
  if (!group.objectif) return null;
  const done = group.phrases >= group.objectif;
  return (
    <section className="carte groupe">
      <div className="carte-tete">
        <Tuile icone={done ? 'trophee' : 'groupe'} orange={done} />
        <strong>
          {done
            ? t('groupe.atteint', { n: count(group.phrases) })
            : t('groupe.avancee', { n: count(group.phrases), total: count(group.objectif) })}
        </strong>
      </div>
      <div
        className="jauge"
        role="progressbar"
        aria-label={t('groupe.titre')}
        aria-valuemin={0}
        aria-valuemax={group.objectif}
        aria-valuenow={Math.min(group.phrases, group.objectif)}
      >
        <span style={{ width: `${Math.min(100, (100 * group.phrases) / group.objectif)}%` }} />
      </div>
      {!done && <p className="aide">{t('groupe.merci')}</p>}
    </section>
  );
}
