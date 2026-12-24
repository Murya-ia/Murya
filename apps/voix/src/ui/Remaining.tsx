// « Il vous reste 12 phrases » : affiché à chaque phrase, à la pause et au retour de la personne.

import { useT } from '../i18n/i18n';

export function Remaining({ count }: { count: number }) {
  const t = useT();
  return (
    <strong className="restantes">
      {count === 1 ? t('enregistrement.derniere') : t('enregistrement.restantes', { n: count })}
    </strong>
  );
}
