// Première arrivée par un lien personnel : la page de bienvenue, avec les langues d'interface
// proposées à cette voix (spec §3.1) : la sienne, puis le français.

import { useState } from 'react';
import { LanguageProvider, useT, type UiLanguage } from '../i18n/i18n';
import { Bienvenue } from '../ui/Bienvenue';

interface LanguageScreenProps {
  options: UiLanguage[];
  onChoose: (language: UiLanguage) => void;
}

export function LanguageScreen(props: LanguageScreenProps) {
  const [language, setLanguage] = useState<UiLanguage>('fr');
  return (
    <LanguageProvider language={language}>
      <Welcome {...props} language={language} onLanguage={setLanguage} />
    </LanguageProvider>
  );
}

function Welcome({
  options,
  onChoose,
  language,
  onLanguage,
}: LanguageScreenProps & {
  language: UiLanguage;
  onLanguage: (language: UiLanguage) => void;
}) {
  const t = useT();
  return (
    <Bienvenue
      langues={options}
      langue={language}
      onLangue={onLanguage}
      bouton={t('commun.continuer')}
      onContinue={() => onChoose(language)}
    />
  );
}
