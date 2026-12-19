-- =============================================================================
-- Version de consentement ZARMA (dje) — à appliquer UNE FOIS au déploiement pour ouvrir la
-- collecte. Validée par le juriste (frère d'Ousmane). 8 points à cocher + texte complet, sans
-- audio (les personnes qui lisent peu passent par le consentement oral assisté du recruteur).
--
-- Ce fichier N'EST PAS une migration (il n'est pas dans supabase/migrations) : il ne tourne pas
-- dans les tests, et il ne se rejoue pas tout seul. Appliquer avec, par exemple :
--   psql "$DATABASE_URL" -f supabase/seed/consentement_dje.sql
-- ou en le collant dans l'éditeur SQL de Supabase.
--
-- On ne modifie jamais une version publiée : relancer ce fichier ne crée une nouvelle version
-- que si le texte a changé (sinon il ne fait rien).
-- =============================================================================

insert into public.consent_versions (language_code, version, points, texts, audio_keys, published_at)
select
  'dje',
  coalesce((select max(version) from public.consent_versions where language_code = 'dje'), 0) + 1,
  array['enregistrement', 'entrainement_ia', 'usage_commercial', 'cession',
        'paiement', 'retrait', 'donnees_personnelles', 'majeur'],
  jsonb_build_object('fr', jsonb_build_object(
    'intro',
      'Bonjour, et merci de vouloir aider à créer des outils en zarma. ' ||
      'Quand tu enregistres ta voix ici, tu nous aides à construire des programmes qui ' ||
      'comprennent et parlent le zarma. Avant de commencer, il faut que tu comprennes bien ce à ' ||
      'quoi tu acceptes. ' ||
      'Tes enregistrements serviront à entraîner des intelligences artificielles. Ils pourront ' ||
      'aussi être vendus ou prêtés à des entreprises (c''est ce qui permet de financer le ' ||
      'projet). En participant, tu donnes tes enregistrements à Murya, qui en devient ' ||
      'propriétaire et peut les utiliser et les confier à d''autres, partout et sans limite de ' ||
      'durée. ' ||
      'En échange, tu seras payé(e) comme convenu. Ton nom et ton téléphone restent privés, ne ' ||
      'sont jamais vendus, et servent seulement à l''équipe pour te contacter et te payer. ' ||
      'Tu es libre. Tu peux arrêter quand tu veux et demander qu''on efface tes enregistrements ' ||
      '— sauf les copies déjà remises à un client avant ta demande. ' ||
      'Si tu as bien compris et que tu es d''accord, coche chaque point ci-dessous.',
    'points', jsonb_build_object(
      'enregistrement',
        'J''accepte d''enregistrer ma voix pour aider à créer des outils en zarma.',
      'entrainement_ia',
        'J''accepte que mes enregistrements servent à entraîner des intelligences artificielles ' ||
        '(des programmes qui apprennent à comprendre et parler le zarma).',
      'usage_commercial',
        'J''accepte que mes enregistrements soient utilisés à des fins commerciales : Murya peut ' ||
        'les vendre ou les licencier à des entreprises.',
      'cession',
        'Je donne mes enregistrements à Murya. Murya en devient le propriétaire et peut les ' ||
        'utiliser, les copier et les confier à d''autres, partout, sans limite de durée.',
      'paiement',
        'Je serai payé(e) / récompensé(e) comme convenu pour ma participation.',
      'retrait',
        'Je peux demander à tout moment que Murya arrête d''utiliser mes enregistrements et les ' ||
        'efface. Je comprends que des copies déjà remises à un client avant ma demande peuvent ' ||
        'ne pas pouvoir être rappelées.',
      'donnees_personnelles',
        'Je comprends que mon nom et mon téléphone sont gardés à part, ne sont jamais vendus, ' ||
        'et servent seulement à l''équipe pour me contacter et me payer.',
      'majeur',
        'J''ai 18 ans ou plus.'
    )
  )),
  '{}'::jsonb,
  now()
where not exists (
  -- déjà publiée à l'identique : ne rien faire (idempotent sur le contenu)
  select 1 from public.consent_versions cv
  where cv.language_code = 'dje'
    and cv.points = array['enregistrement', 'entrainement_ia', 'usage_commercial', 'cession',
                          'paiement', 'retrait', 'donnees_personnelles', 'majeur']
    and cv.texts->'fr'->>'intro' like 'Bonjour, et merci de vouloir aider à créer des outils en zarma.%'
);
