// Ouvrir le même lien dans un navigateur où le micro marche : un seul toucher sur Android ; sur
// iPhone, copier le lien (aucune application n'a le droit d'ouvrir Safari).

import { useState } from 'react';
import { copyText } from '@murya/commun/copy';
import { useT } from '../i18n/i18n';
import { goodBrowser, openInChrome, phoneKind } from '../phone';
import { Icon } from './icons';
import { Pastille } from './Pastille';

export function OpenElsewhere({ link }: { link: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const kind = phoneKind();

  async function copy() {
    if (await copyText(link)) setCopied(true);
    else window.prompt(t('place.copier'), link);
  }

  return (
    <div className="ailleurs">
      {kind === 'android' && (
        <a className="bouton" href={openInChrome(link)}>
          {t('navigateur.ouvrir_chrome')} <Pastille icone="ouvrir" />
        </a>
      )}
      {kind === 'iphone' && <p>{t('navigateur.ouvrir_safari')}</p>}
      <button className="secondaire avec-icone" onClick={() => void copy()}>
        <Icon name={copied ? 'valider' : 'copier'} size={22} />
        {t(copied ? 'place.copie' : 'navigateur.copier')}
      </button>
      {copied && (
        <p className="aide">{t('navigateur.coller', { navigateur: goodBrowser(kind) })}</p>
      )}
    </div>
  );
}
