// Fiche de la voix (spec §3.3) : sexe, âge, région, langue maternelle. Le modèle du téléphone part
// avec, quand le navigateur le donne : on ne le demande pas à la personne.

import { useState, type FormEvent } from 'react';
import type { Api } from '../data/api';
import { useT, type TextKey } from '../i18n/i18n';
import { Choix } from '../ui/Choix';
import { EnTete } from '../ui/EnTete';
import { phoneKind } from '../phone';
import { ErrorMessage } from '../ui/ErrorMessage';
import type { IconName } from '../ui/icons';
import { useMissing } from '../ui/manque';
import { Pastille } from '../ui/Pastille';

const GENDERS = ['femme', 'homme', 'non_precise'] as const;
const GENDER_ICONS: Record<(typeof GENDERS)[number], IconName> = {
  femme: 'femme',
  homme: 'homme',
  non_precise: 'personne',
};
const AGES = ['18-25', '26-40', '41-60', '60+'] as const;
const REGIONS = [
  'agadez',
  'diffa',
  'dosso',
  'maradi',
  'niamey',
  'tahoua',
  'tillaberi',
  'zinder',
  'autre_pays',
] as const;
const LANGUAGES = [
  'zarma',
  'haoussa',
  'peul',
  'tamasheq',
  'kanouri',
  'gourmantche',
  'toubou',
  'arabe',
  'tagdal',
  'tasawaq',
  'boudouma',
  'francais',
  'autre',
] as const;

/** Chrome sur Android peut donner le modèle du téléphone ; un iPhone dit seulement « iPhone ». */
async function detectPhoneModel(): Promise<string | undefined> {
  if (phoneKind() === 'iphone') return 'iPhone';
  const data = (
    navigator as Navigator & {
      userAgentData?: { getHighEntropyValues(h: string[]): Promise<{ model?: string }> };
    }
  ).userAgentData;
  try {
    return (await data?.getHighEntropyValues(['model']))?.model?.slice(0, 100) || undefined;
  } catch {
    return undefined;
  }
}

export function ProfileScreen({ api, onDone }: { api: Api; onDone: () => Promise<void> }) {
  const t = useT();
  const [gender, setGender] = useState('');
  const [age, setAge] = useState('');
  const [region, setRegion] = useState('');
  const [motherTongue, setMotherTongue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const missing = useMissing(Boolean(gender && age && region && motherTongue));
  const empty = (value: string) => missing.tried && !value;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !missing.check()) return;
    setBusy(true);
    setError(null);
    try {
      await api.post('/voix/fiche', {
        sexe: gender,
        tranche_age: age,
        region,
        langue_maternelle: motherTongue,
        telephone: await detectPhoneModel(),
      });
      // Écran suivant, ou bouton de nouveau prêt si le réseau s'est coupé entre les deux.
      await onDone();
    } catch (e) {
      setError(e);
    }
    setBusy(false);
  }

  return (
    <main className="page">
      <EnTete titre={t('fiche.titre')} etape={2} />
      <p>{t('fiche.intro')}</p>
      <form className="formulaire" ref={missing.form} noValidate onSubmit={(e) => void submit(e)}>
        <Choix
          name="sexe"
          title={t('fiche.sexe')}
          options={GENDERS.map((g) => ({
            value: g,
            label: t(`fiche.sexe.${g}` as TextKey),
            icon: GENDER_ICONS[g],
          }))}
          value={gender}
          onChange={setGender}
          manque={empty(gender)}
        />
        <Choix
          name="age"
          title={t('fiche.age')}
          options={AGES.map((a) => ({ value: a, label: t(`fiche.age.${a}` as TextKey) }))}
          value={age}
          onChange={setAge}
          manque={empty(age)}
        />

        <div className={empty(region) ? 'manque' : ''}>
          <label htmlFor="region">{t('fiche.region')}</label>
          <select id="region" value={region} onChange={(e) => setRegion(e.target.value)}>
            <option value="">{t('fiche.choisir')}</option>
            {REGIONS.map((r) => (
              <option key={r} value={r}>
                {t(`region.${r}` as TextKey)}
              </option>
            ))}
          </select>
        </div>

        <div className={empty(motherTongue) ? 'manque' : ''}>
          <label htmlFor="langue">{t('fiche.langue_maternelle')}</label>
          <select
            id="langue"
            value={motherTongue}
            onChange={(e) => setMotherTongue(e.target.value)}
          >
            <option value="">{t('fiche.choisir')}</option>
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {t(`langues.${l}` as TextKey)}
              </option>
            ))}
          </select>
        </div>

        <ErrorMessage error={error} />
        {[gender, age, region, motherTongue].some(empty) && (
          <p className="message alerte" role="status">
            {t('fiche.manque')}
          </p>
        )}
        <button type="submit" disabled={busy}>
          {t('fiche.enregistrer')} <Pastille />
        </button>
      </form>
    </main>
  );
}
