-- =============================================================================
-- Toute l'équipe écoute toutes les voix.
--
-- Jusqu'ici, un recruteur ne voyait que les voix de ses propres liens (et n'écoutait que leur
-- test), et un vérificateur n'entendait jamais celles qu'il avait invitées.
--
--   1. Chaque membre actif voit et écoute toutes les voix de ses langues, quel que soit son rôle
--      et quel que soit le lien. Admins : toutes les langues.
--   2. Le nom d'une personne ou d'un groupe reste visible seulement par celui qui l'a invité et
--      par les admins : la RLS de `invites` ne change pas.
--   3. Seule l'écoute s'ouvre. Décider d'un audio garde ses règles (rôle vérificateur, jamais ses
--      propres recrues), comme le test, la révocation, l'accord oral et le retrait.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Qui voit les voix et leurs audios
-- -----------------------------------------------------------------------------

-- `my_languages()` est vide pour un membre désactivé ou un compte hors de l'équipe.
drop policy team_read on public.speakers;
create policy team_read on public.speakers for select to authenticated
  using (
    (select acces.has_role('admin'))
    or language_code = any((select acces.my_languages())::text[])
    or (recruiter_id = (select auth.uid()) and (select acces.is_team_member()))
  );

drop policy team_read_not_own_recruits on public.recordings;
create policy team_read on public.recordings for select to authenticated
  using (
    (select acces.has_role('admin'))
    or speaker_id in (
      select s.id from public.speakers s
      where s.language_code = any((select acces.my_languages())::text[])
    )
  );

-- -----------------------------------------------------------------------------
-- 2. La liste des voix, pour toute l'équipe
-- -----------------------------------------------------------------------------

-- Fonction « invoker » : la RLS s'applique. Les voix de la langue sont visibles par tous ; la
-- ligne de leur lien (`invites`) seulement par celui qui a invité et par les admins. Pour les
-- autres, le libellé, les dates du lien et le groupe restent donc vides.
-- Une inscription libre ou par lien de groupe n'apparaît qu'une fois l'accord donné ; un lien
-- personnel pas encore ouvert, seulement chez celui qui l'a créé et chez les admins.
create or replace function public.voices_page(
  p_language text,
  p_filter text default 'toutes',
  p_limit integer default 50,
  p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with liste as (
    select coalesce(i.id, s.id) as id, i.label, s.created_at, i.expires_at, i.revoked_at,
           s.recruiter_id, i.group_link_id,
           i.recruiter_id is not null and i.group_link_id is null as personnel,
           s.id as speaker_id, s.number, s.status, s.test_feedback, s.assisted_reading
    from public.speakers s
    left join public.invites i on i.id = s.invite_id
    where s.language_code = p_language
    union all
    select i.id, i.label, i.created_at, i.expires_at, i.revoked_at,
           i.recruiter_id, null, true,
           null, null, null, null, null
    from public.invites i
    where i.language_code = p_language
      and i.recruiter_id is not null and i.group_link_id is null
      and not exists (select 1 from public.speakers s where s.invite_id = i.id)
  ),
  choisies as (
    select * from liste
    where case p_filter
      when 'miennes' then recruiter_id = (select auth.uid())
      when 'a_ecouter' then status = 'test_en_attente'
      when 'actives' then status = 'active'
      when 'personnels' then personnel
      else true end
  ),
  page as (
    select * from choisies
    order by created_at desc, id
    limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from choisies),
    'compteurs', (
      select jsonb_build_object(
        'toutes', count(*),
        'miennes', count(*) filter (where recruiter_id = (select auth.uid())),
        'a_ecouter', count(*) filter (where status = 'test_en_attente'),
        'actives', count(*) filter (where status = 'active'),
        'personnels', count(*) filter (where personnel))
      from liste),
    'lignes', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', p.id, 'label', p.label, 'created_at', p.created_at, 'expires_at', p.expires_at,
          'revoked_at', p.revoked_at, 'recruiter_id', p.recruiter_id,
          'group_link_id', p.group_link_id,
          'speaker', case when p.speaker_id is not null then jsonb_build_object(
            'id', p.speaker_id, 'number', p.number, 'status', p.status,
            'test_feedback', p.test_feedback, 'assisted_reading', p.assisted_reading) end,
          'progress', (
            select jsonb_build_object('total', x.total, 'enregistrees', x.enregistrees,
                                      'sautees', x.sautees)
            from public.speaker_progress x where x.speaker_id = p.speaker_id),
          'audios', (
            select count(*) from public.recordings r
            where r.speaker_id = p.speaker_id and r.upload_status = 'recu')
        ) order by p.created_at desc, p.id), '[]')
      from page p));
$$;

-- -----------------------------------------------------------------------------
-- 3. Les enregistrements d'une voix, à écouter
-- -----------------------------------------------------------------------------

-- Du plus récent au plus ancien, page par page (la voix principale en a des milliers), avec le
-- texte que la personne avait sous les yeux : `texte` est dans sa langue, ou en français quand
-- elle devait le dire dans sa langue (`oral`) ; `transcription` est ce que l'équipe a écrit en
-- l'écoutant. Fonction « invoker » : une voix qu'on ne peut pas écouter donne une liste vide.
create function public.voice_recordings(
  p_speaker_id uuid,
  p_limit integer default 50,
  p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with audios as (
    select r.id, r.sentence_id, r.sentence_version, r.take, r.duration_ms, r.qc_status,
           r.corrected_text, r.received_at
    from public.recordings r
    where r.speaker_id = p_speaker_id and r.upload_status = 'recu'
  ),
  page as (
    select * from audios
    order by received_at desc, id
    limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from audios),
    'lignes', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', p.id, 'phrase', t.code, 'test', t.is_test, 'prise', p.take,
          'oral', v.collection_mode = 'traduction_orale',
          'texte', v.text, 'traduction', v.translation_fr, 'transcription', p.corrected_text,
          'duree_ms', p.duration_ms, 'statut', p.qc_status, 'recu_le', p.received_at
        ) order by p.received_at desc, p.id), '[]')
      from page p
      join public.sentences t on t.id = p.sentence_id
      join public.sentence_versions v
        on v.sentence_id = p.sentence_id and v.version = p.sentence_version));
$$;

revoke execute on function public.voice_recordings(uuid, integer, integer) from public, anon;
grant execute on function public.voice_recordings(uuid, integer, integer)
  to authenticated, service_role;
