-- =============================================================================
-- Texte d'accord ZARMA (dje) en vigueur : 8 points à cocher + texte complet, sans audio (les
-- personnes qui lisent peu passent par le consentement oral assisté du recruteur).
-- Validé par le juriste (frère d'Ousmane) :
--   - 19/12/2026 : première version ;
--   - 23/12/2026 : participation BÉNÉVOLE (l'introduction, le point « benevolat » à la place de
--     « paiement », et les données personnelles). Le reste n'a pas changé.
--
-- Ce fichier N'EST PAS une migration (il n'est pas dans supabase/migrations) : il ne se rejoue
-- pas tout seul. L'appliquer avec GitHub > Actions > « Seed du consentement », ou :
--   psql "$DATABASE_URL" -f supabase/seed/consentement_dje.sql
--
-- On ne modifie jamais une version publiée. Pour changer l'accord : modifier le texte ici, le
-- faire valider, puis relancer. Une nouvelle version est publiée si le texte diffère de celui en
-- vigueur, et chaque voix doit alors l'accepter avant de continuer. S'il est identique, le
-- fichier ne fait rien.
-- =============================================================================

with nouveau as (
  select
    array['enregistrement', 'entrainement_ia', 'usage_commercial', 'cession',
          'benevolat', 'retrait', 'donnees_personnelles', 'majeur'] as points,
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
        'Ta participation est bénévole : tu ne reçois aucune rémunération pour tes ' ||
        'enregistrements. Ton nom et ton téléphone restent privés, ne sont jamais vendus, et ' ||
        'servent seulement à l''équipe pour te contacter si besoin. ' ||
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
        'benevolat',
          'Je participe bénévolement : je comprends que je ne reçois aucune rémunération pour mes ' ||
          'enregistrements.',
        'retrait',
          'Je peux demander à tout moment que Murya arrête d''utiliser mes enregistrements et les ' ||
          'efface. Je comprends que des copies déjà remises à un client avant ma demande peuvent ' ||
          'ne pas pouvoir être rappelées.',
        'donnees_personnelles',
          'Je comprends que mon nom et mon téléphone sont gardés à part, ne sont jamais vendus, ' ||
          'et servent seulement à l''équipe pour me contacter.',
        'majeur',
          'J''ai 18 ans ou plus.'
      )
    )) as texts
),
en_vigueur as (
  -- La même version que public.current_consent('dje') : celle que voient les participants.
  select points, texts from public.consent_versions
  where language_code = 'dje' and published_at is not null and published_at <= now()
  order by version desc
  limit 1
)
insert into public.consent_versions (language_code, version, points, texts, audio_keys, published_at)
select
  'dje',
  coalesce((select max(version) from public.consent_versions where language_code = 'dje'), 0) + 1,
  n.points,
  n.texts,
  '{}'::jsonb,
  now()
from nouveau n
where not exists (
  select 1 from en_vigueur v where v.points = n.points and v.texts = n.texts
);
