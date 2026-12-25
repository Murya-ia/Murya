// « Votre groupe a enregistré 240 phrases sur 500 » : ce que tout le monde a fait ensemble.

import type { Group } from '../data/session';
import { useT } from '../i18n/i18n';

const count = (n: number) => n.toLocaleString('fr-FR');

export function GroupProgress({ group }: { group: Group }) {
  const t = useT();
  if (!group.objectif) return null;
  const done = group.phrases >= group.objectif;
  return (
    <section className="carte progression groupe">
      <strong className="restantes">
        {done
          ? t('groupe.atteint', { n: count(group.phrases) })
          : t('groupe.avancee', { n: count(group.phrases), total: count(group.objectif) })}
      </strong>
      <progress
        value={Math.min(group.phrases, group.objectif)}
        max={group.objectif}
        aria-label={t('groupe.titre')}
      />
      {!done && <p className="gris">{t('groupe.merci')}</p>}
    </section>
  );
}
