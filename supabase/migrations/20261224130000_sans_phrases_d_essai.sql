-- =============================================================================
-- Plus de phrases d'essai : une nouvelle personne enregistre tout de suite ses vraies phrases.
--
-- Demande des participants (24/12/2026) : les cinq phrases du test, les mêmes pour tout le monde,
-- retardaient chacun, alors que l'équipe écoute de toute façon chaque audio.
--
--   1. La première visite ouvre la collecte, pour toutes les voix (voix principale comprise).
--   2. Les voix arrêtées au test reprennent directement avec leurs phrases.
--   3. Rien n'est effacé : les phrases d'essai (`is_test`) et leurs audios restent en base et
--      dans les exports. Les audios d'essai encore dans un téléphone sont toujours acceptés.
--   4. La voix principale se choisit tant qu'elle n'a encore enregistré aucune phrase : elle
--      reçoit maintenant une série dès sa première visite.
--
-- `speakers.test_*` et les chiffres « test » de l'activité et du tableau de bord ne bougent plus :
-- ils racontent le passé.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Une voix : d'accord (`inscrite`), en cours (`active`), série finie (`terminee`)
-- -----------------------------------------------------------------------------

-- `inscrite` : la prochaine visite leur ouvre leurs phrases.
update public.speakers set status = 'inscrite'
where status in ('test_en_attente', 'test_a_refaire');

alter table public.speakers drop constraint speakers_status_check;
alter table public.speakers add constraint speakers_status_check
  check (status in ('inscrite', 'active', 'terminee'));

create or replace function acces.open_collection(p_speaker_id uuid) returns public.speakers
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_speaker public.speakers;
begin
  update public.speakers set status = 'active' where id = p_speaker_id returning * into v_speaker;
  insert into public.audit_log (actor_kind, action, target_type, target_id)
  values ('voix', 'collecte_ouverte', 'speaker', p_speaker_id::text);
  return v_speaker;
end $$;

create or replace function public.voice_sentences(p_token_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_speaker public.speakers := public.voice_ready_speaker(p_token_hash);
  v_days integer := coalesce(
    (public.get_setting(v_speaker.language_code, 'invite_validity_days'))::integer, 90);
  v_redo jsonb;
begin
  -- « Garder ma place » : sans lien personnel préparé par un recruteur, la validité repart à
  -- chaque visite (une écriture par jour au plus).
  update public.invites set expires_at = now() + make_interval(days => v_days)
  where id = v_speaker.invite_id and (recruiter_id is null or group_link_id is not null)
    and expires_at < now() + make_interval(days => v_days - 1);

  -- Phrases rejetées dont aucune prise plus récente n'est reçue ou en attente (spec §3.7).
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'code', s.code, 'texte', s.text, 'version', s.version,
      'mode', s.collection_mode) order by s.code), '[]')
  into v_redo
  from public.sentences s
  where not s.is_test
    and exists (
      select 1 from public.recordings r
      where r.speaker_id = v_speaker.id and r.sentence_id = s.id and r.qc_status = 'rejete')
    and not exists (
      select 1 from public.recordings r
      where r.speaker_id = v_speaker.id and r.sentence_id = s.id and r.qc_status <> 'rejete');

  -- Aucune phrase d'essai : la première visite ouvre la collecte et donne les phrases.
  if v_speaker.status = 'inscrite' then
    v_speaker := acces.open_collection(v_speaker.id);
  elsif v_speaker.status = 'terminee' then
    return acces.end_step(v_speaker, v_redo);
  end if;

  if v_speaker.is_principal then
    return acces.principal_sentences(v_speaker, v_redo);
  end if;

  perform public.assign_batch(v_speaker.id);
  if not exists (
    select 1 from public.assignments where speaker_id = v_speaker.id and status = 'attribuee'
  ) then
    -- Mode répétition : aucune phrase n'a encore d'audio modèle à faire écouter.
    if v_speaker.assisted_reading
      and not exists (select 1 from public.assignments
                      where speaker_id = v_speaker.id and status <> 'expiree')
      and acces.count_available(v_speaker.language_code, null, 1) > 0
    then
      return jsonb_build_object('etape', 'sans_modele', 'phrases', '[]'::jsonb, 'a_refaire', v_redo);
    end if;
    -- Plus rien à enregistrer : toutes les phrases ont assez de voix.
    update public.speakers set status = 'terminee', completed_at = now() where id = v_speaker.id;
    return acces.end_step(v_speaker, v_redo);
  end if;

  return jsonb_build_object(
    'etape', 'lot', 'a_refaire', v_redo, 'serie', v_speaker.series,
    'total', acces.total_recorded(v_speaker.id), 'encore', acces.next_series(v_speaker),
    'phrases', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', s.id, 'code', s.code, 'texte', s.text, 'version', s.version,
          'mode', s.collection_mode,
          'enregistree', a.status = 'enregistree', 'sautee', a.status = 'sautee'
        ) order by a.position), '[]')
      from public.assignments a join public.sentences s on s.id = a.sentence_id
      where a.speaker_id = v_speaker.id and a.series = v_speaker.series
        and a.status <> 'expiree'));
end $$;

create or replace function public.voice_prepare_upload(p_token_hash text, p_recording_id uuid, p_sentence_id bigint)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_speaker public.speakers := public.voice_ready_speaker(p_token_hash, true);
  v_existing public.recordings;
  v_sentence public.sentences;
  v_kind text := case when v_speaker.is_principal then 'principale' else 'varie' end;
  v_take integer;
  v_key text;
begin
  select * into v_existing from public.recordings where id = p_recording_id;
  if found then
    if v_existing.speaker_id <> v_speaker.id then
      raise exception 'enregistrement_inconnu';
    end if;
    return jsonb_build_object('cle', v_existing.storage_key, 'prise', v_existing.take,
                              'statut', v_existing.upload_status);
  end if;

  select * into v_sentence from public.sentences where id = p_sentence_id;
  if not found or v_sentence.language_code <> v_speaker.language_code then
    raise exception 'phrase_inconnue';
  end if;
  -- La phrase doit faire partie de ce que la voix a le droit d'enregistrer maintenant.
  -- Phrase d'essai : plus proposée, mais on garde celles déjà lues sans réseau sur un téléphone.
  if not v_sentence.is_test
     and not exists (select 1 from public.assignments
                     where speaker_id = v_speaker.id and sentence_id = p_sentence_id)
     and not exists (select 1 from public.recordings
                     where speaker_id = v_speaker.id and sentence_id = p_sentence_id and qc_status = 'rejete') then
    raise exception 'phrase_non_attribuee';
  end if;

  select coalesce(max(take), 0) + 1 into v_take
  from public.recordings where speaker_id = v_speaker.id and sentence_id = p_sentence_id;
  -- Spec §4.3 : {langue}/{type}/{numéro_voix}/{langue}_{numéro_voix}_{id_phrase}_{prise}.wav
  v_key := format('%s/%s/%s/%s_%s_%s_%s.wav', v_speaker.language_code, v_kind, v_speaker.number,
                  v_speaker.language_code, v_speaker.number, v_sentence.code, v_take);

  insert into public.recordings (id, speaker_id, sentence_id, sentence_version, take, kind, storage_key)
  values (p_recording_id, v_speaker.id, p_sentence_id, v_sentence.version, v_take, v_kind, v_key);
  return jsonb_build_object('cle', v_key, 'prise', v_take, 'statut', 'en_envoi');
end $$;

create or replace function public.voice_confirm_upload(
  p_token_hash text,
  p_recording_id uuid,
  p_size_bytes integer,
  p_duration_ms integer,
  p_sample_rate integer,
  p_client_metrics jsonb default null,
  p_mic_settings jsonb default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_speaker public.speakers := public.voice_ready_speaker(p_token_hash, true);
  v_recording public.recordings;
  v_status text := v_speaker.status;
  v_place integer;
begin
  select * into v_recording from public.recordings where id = p_recording_id for update;
  if not found or v_recording.speaker_id <> v_speaker.id then
    raise exception 'enregistrement_inconnu';
  end if;
  if v_recording.upload_status = 'recu' then
    return jsonb_build_object('statut_voix', v_status, 'deja_recu', true);
  end if;

  v_place := acces.pending_place(v_speaker.id, v_recording.sentence_id);
  update public.recordings set
    upload_status = 'recu', received_at = now(), size_bytes = p_size_bytes,
    duration_ms = p_duration_ms, sample_rate = p_sample_rate,
    client_metrics = p_client_metrics, mic_settings = p_mic_settings
  where id = p_recording_id;
  update public.assignments set status = 'enregistree'
  where speaker_id = v_speaker.id and sentence_id = v_recording.sentence_id and status <> 'enregistree';
  if v_place = 0 and acces.pending_place(v_speaker.id, v_recording.sentence_id) = 1 then
    update public.sentences set pending_reads = pending_reads + 1
    where id = v_recording.sentence_id;
  end if;
  insert into public.jobs (kind, payload)
  values ('verifier_audio', jsonb_build_object('recording_id', p_recording_id));

  if v_status = 'active' and v_speaker.is_principal then
    -- Séance terminée : elle attend la vérification de l'équipe.
    update public.principal_sessions p set status = 'a_verifier', completed_at = now()
    where p.speaker_id = v_speaker.id and p.status = 'en_cours'
      and not exists (select 1 from public.assignments a
                      where a.session_id = p.id and a.status = 'attribuee');
  -- Série terminée : plus aucune phrase attribuée à enregistrer.
  elsif v_status = 'active' and not exists (
    select 1 from public.assignments where speaker_id = v_speaker.id and status = 'attribuee'
  ) then
    v_status := 'terminee';
    update public.speakers set status = v_status, completed_at = now() where id = v_speaker.id;
  end if;

  update public.speakers set last_seen_at = now() where id = v_speaker.id;
  return jsonb_build_object('statut_voix', v_status, 'deja_recu', false);
end $$;

drop function public.review_speaker_test(uuid, boolean, text);
drop function acces.review_speaker_test(uuid, boolean, text);
drop function acces.test_done(public.speakers);

-- -----------------------------------------------------------------------------
-- 2. Choisir la voix principale
-- -----------------------------------------------------------------------------

-- A-t-elle déjà enregistré une phrase (hors anciennes phrases d'essai) ?
create function acces.has_started(p_speaker_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.recordings r join public.sentences t on t.id = r.sentence_id
    where r.speaker_id = p_speaker_id and not t.is_test);
$$;
revoke execute on function acces.has_started(uuid) from public, anon, authenticated;

create or replace function acces.set_principal(p_speaker_id uuid, p_value boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_speaker public.speakers;
begin
  if not acces.has_role('admin') then
    perform acces.fail('acces_refuse');
  end if;
  select * into v_speaker from public.speakers where id = p_speaker_id for update;
  if not found then
    perform acces.fail('voix_inconnue');
  end if;
  if p_value then
    if exists (select 1 from public.speakers
               where language_code = v_speaker.language_code and is_principal and id <> p_speaker_id) then
      perform acces.fail('principale_existe');
    end if;
    if acces.has_started(p_speaker_id) then
      perform acces.fail('deja_en_lot');
    end if;
    -- Sa série de phrases, encore intacte, retourne aux autres voix.
    with rendues as (
      delete from public.assignments where speaker_id = p_speaker_id
      returning sentence_id, status
    )
    update public.sentences t set pending_reads = greatest(t.pending_reads - 1, 0)
    from rendues r where t.id = r.sentence_id and r.status = 'attribuee';
  elsif exists (select 1 from public.principal_sessions where speaker_id = p_speaker_id) then
    perform acces.fail('seances_commencees');
  end if;
  update public.speakers set is_principal = p_value where id = p_speaker_id;
  insert into public.audit_log (actor_id, actor_kind, action, target_type, target_id, details)
  values (auth.uid(), 'equipe', 'voix_principale', 'speaker', p_speaker_id::text,
          jsonb_build_object('principale', p_value));
end $$;

create or replace function acces.principal_overview(p_language text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_admin boolean := acces.has_role('admin');
begin
  if not (v_admin or acces.has_role('qualite')) then
    perform acces.fail('acces_refuse');
  end if;
  return jsonb_build_object(
    'phrases_total', (select count(*) from public.sentences
                      where language_code = p_language and active and not is_test),
    'voix', (
      select jsonb_build_object(
        'id', s.id, 'numero', s.number, 'statut', s.status,
        'libelle', case when v_admin then i.label end,
        'reference', (
          select jsonb_build_object('id', r.id, 'code', t.code, 'texte', t.text)
          from public.recordings r join public.sentences t on t.id = r.sentence_id
          where r.id = s.reference_recording_id),
        'phrases_validees', (
          select count(distinct r.sentence_id) from public.recordings r
          where r.speaker_id = s.id and r.kind = 'principale' and r.qc_status in ('valide', 'corrige')),
        'seances', coalesce((
          select jsonb_agg(jsonb_build_object(
            'numero', p.number, 'statut', p.status, 'ouverte_le', p.opened_at,
            'terminee_le', p.completed_at, 'verifiee_le', p.verified_at,
            'phrases', (select count(*) from public.assignments a where a.session_id = p.id),
            'enregistrees', (select count(*) from public.assignments a
                             where a.session_id = p.id and a.status = 'enregistree'),
            'a_verifier', (
              select count(*) from public.assignments a
              join public.recordings r on r.speaker_id = a.speaker_id and r.sentence_id = a.sentence_id
              where a.session_id = p.id and r.upload_status = 'recu'
                and r.qc_status in ('a_verifier', 'doute')),
            'rejetees', (
              select count(*) from public.assignments a
              join public.recordings r on r.speaker_id = a.speaker_id and r.sentence_id = a.sentence_id
              where a.session_id = p.id and r.qc_status = 'rejete')
          ) order by p.number)
          from public.principal_sessions p where p.speaker_id = s.id), '[]'),
        'candidats_reference', coalesce((
          select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'texte', c.text)
                           order by c.code)
          from (
            select r.id, t.code, t.text from public.recordings r
            join public.sentences t on t.id = r.sentence_id
            where r.speaker_id = s.id and r.kind = 'principale' and r.qc_status in ('valide', 'corrige')
            order by r.received_at limit 30
          ) c), '[]'))
      from public.speakers s left join public.invites i on i.id = s.invite_id
      where s.language_code = p_language and s.is_principal),
    'candidats', case when v_admin then coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'numero', s.number, 'statut', s.status,
                                          'libelle', i.label) order by s.number)
      from public.speakers s left join public.invites i on i.id = s.invite_id
      where s.language_code = p_language and not s.is_principal and s.status <> 'terminee'
        and s.recruiter_id is not null and i.group_link_id is null
        and not acces.has_started(s.id)
    ), '[]') else '[]'::jsonb end
  );
end $$;

-- -----------------------------------------------------------------------------
-- 3. Import des phrases : la colonne « test » des anciens fichiers est ignorée
-- -----------------------------------------------------------------------------

create or replace function acces.import_sentences(p_language text, p_rows jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_column text;
  v_row jsonb;
  v_line integer := 1;
  v_code text;
  v_mode text;
  v_is_prompt boolean;
  v_collection text;
  v_text text;
  v_translation text;
  v_existing public.sentences;
  v_added integer := 0;
  v_updated integer := 0;
  v_new_versions integer := 0;
  v_unchanged integer := 0;
  v_ignored integer := 0;
  v_errors jsonb := '[]';
begin
  if not acces.has_role('admin') then
    perform acces.fail('acces_refuse');
  end if;
  select mother_tongue_code into v_column from public.languages where code = p_language;
  if v_column is null then
    perform acces.fail('langue_inconnue');
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_line := v_line + 1; -- ligne 1 = en-têtes du CSV
    v_code := btrim(coalesce(v_row->>'id', ''));
    v_mode := lower(btrim(coalesce(v_row->>'mode', '')));
    v_is_prompt := v_mode in ('oral', 'traduction_orale', 'traduction', 'prompt');
    v_collection := case when v_is_prompt then 'traduction_orale' else 'lecture' end;

    if translate(lower(btrim(coalesce(v_row->>'statut', ''))), 'éè', 'ee') not in ('validee', 'valide') then
      v_ignored := v_ignored + 1;
      continue;
    end if;
    if v_code !~ '^[A-Za-z0-9_-]+$' then
      v_errors := v_errors || jsonb_build_object('ligne', v_line, 'id', v_code, 'erreur', 'id_invalide');
      continue;
    end if;

    if v_is_prompt then
      -- Prompt oral : la phrase montrée est le français ; pas de traduction séparée.
      v_text := normalize(btrim(coalesce(v_row->>'francais', '')), nfc);
      v_translation := null;
    else
      v_text := normalize(btrim(coalesce(v_row->>v_column, '')), nfc);
      v_translation := nullif(normalize(btrim(coalesce(v_row->>'francais', '')), nfc), '');
    end if;
    if v_text = '' then
      v_errors := v_errors || jsonb_build_object('ligne', v_line, 'id', v_code, 'erreur', 'texte_vide');
      continue;
    end if;

    select * into v_existing from public.sentences where language_code = p_language and code = v_code;
    if not found then
      insert into public.sentences (language_code, code, text, translation_fr, theme, author, reviewed_by,
                                    collection_mode)
      values (p_language, v_code, v_text, v_translation, nullif(btrim(v_row->>'theme'), ''),
              nullif(btrim(v_row->>'auteur'), ''), nullif(btrim(v_row->>'relu_par'), ''),
              v_collection);
      v_added := v_added + 1;
    elsif (v_existing.text, v_existing.translation_fr, v_existing.theme, v_existing.author,
           v_existing.reviewed_by, v_existing.collection_mode)
          is not distinct from (v_text, v_translation, nullif(btrim(v_row->>'theme'), ''),
                                nullif(btrim(v_row->>'auteur'), ''), nullif(btrim(v_row->>'relu_par'), ''),
                                v_collection) then
      v_unchanged := v_unchanged + 1;
    else
      if (v_existing.text, v_existing.translation_fr) is distinct from (v_text, v_translation) then
        v_new_versions := v_new_versions + 1;
      end if;
      update public.sentences set
        text = v_text, translation_fr = v_translation, theme = nullif(btrim(v_row->>'theme'), ''),
        author = nullif(btrim(v_row->>'auteur'), ''), reviewed_by = nullif(btrim(v_row->>'relu_par'), ''),
        collection_mode = v_collection
      where id = v_existing.id;
      v_updated := v_updated + 1;
    end if;
  end loop;

  insert into public.audit_log (actor_id, actor_kind, action, target_type, details)
  values (auth.uid(), 'equipe', 'import_phrases', 'language', jsonb_build_object(
    'langue', p_language, 'ajoutees', v_added, 'modifiees', v_updated, 'erreurs', jsonb_array_length(v_errors)));

  return jsonb_build_object('ajoutees', v_added, 'modifiees', v_updated,
    'nouvelles_versions', v_new_versions, 'inchangees', v_unchanged, 'ignorees', v_ignored,
    'erreurs', v_errors);
end $$;
