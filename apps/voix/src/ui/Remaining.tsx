// « Il vous reste 12 phrases » : affiché à chaque phrase, à la pause et au retour de la personne.

import { useT } from '../i18n/i18n';
import { Icon } from './icons';

export function Remaining({ count, badge = false }: { count: number; badge?: boolean }) {
  const t = useT();
  return (
    <strong className={`restantes${badge ? ' restantes-jeton' : ''}`}>
      {badge && <Icon name="drapeau" size={20} />}
      {count === 1 ? t('enregistrement.derniere') : t('enregistrement.restantes', { n: count })}
    </strong>
  );
}
