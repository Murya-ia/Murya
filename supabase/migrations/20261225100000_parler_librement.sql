-- =============================================================================
-- « Parler librement » : répondre à une question ou décrire une image, avec ses propres mots.
--
--   * Une question est une phrase de mode 'libre' : `text` est la question, en français, avec une
--     image facultative. L'équipe écrit ce qu'elle entend, comme pour une traduction à l'oral.
--   * ÉTEINT PAR DÉFAUT : aucune langue ne pose de question tant qu'un admin ne l'a pas décidé,
--     en confirmant que l'accord des participants couvre la parole libre.
--   * Les questions s'ajoutent à la fin d'une série : elles ne remplacent pas de phrases. Beaucoup
--     de voix répondent à la même question (chaque réponse est différente) ; la voix principale
--     n'en reçoit pas.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Données
-- -----------------------------------------------------------------------------

alter table public.sentences drop constraint sentences_collection_mode_check;
alter table public.sentences add constraint sentences_collection_mode_check
  check (collection_mode in ('lecture', 'traduction_orale', 'libre'));
alter table public.sentence_versions drop constraint sentence_versions_collection_mode_check;
alter table public.sentence_versions add constraint sentence_versions_collection_mode_check
  check (collection_mode in ('lecture', 'traduction_orale', 'libre'));

-- Image à décrire, rangée avec les audios (bucket privé) sous « questions/ ».
alter table public.sentences add column image_key text
  check (image_key is null or (image_key like 'questions/%' and collection_mode = 'libre'));

-- En parlant librement, une personne peut dire un nom ou un numéro : l'équipe rejette l'audio.
alter table public.recordings drop constraint recordings_reject_reason_check;
alter table public.recordings add constraint recordings_reject_reason_check
  check (reject_reason in ('inaudible', 'bruit_fort', 'autre_voix', 'coupe', 'mauvaise_phrase',
                           'rire_toux', 'infos_personnelles', 'autre'));

insert into public.settings (scope, key, value, description) values
  ('*', 'free_questions', '0', 'Questions « Parler librement » par série (0 = aucune)'),
  ('*', 'free_target_reads', '30', 'Nombre de voix visé par question « Parler librement »'),
  ('*', 'free_max_seconds', '35', 'Arrêt automatique d''une réponse libre (l''IA s''arrête à 40 s)');

-- -----------------------------------------------------------------------------
-- 2. Distribution
-- -----------------------------------------------------------------------------

-- Questions qu'une voix peut recevoir. Une personne qui ne lit pas : seulement les images.
create function acces.available_questions(v_speaker public.speakers) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select s.id
  from public.sentences s
  where s.language_code = v_speaker.language_code and s.active and s.collection_mode = 'libre'
    and s.validated_reads + s.pending_reads
        < coalesce((public.get_setting(s.language_code, 'free_target_reads'))::integer, 30)
    and (not v_speaker.assisted_reading or s.image_key is not null)
    and not exists (
      select 1 from public.assignments a
      where a.speaker_id = v_speaker.id and a.sentence_id = s.id and a.status <> 'expiree');
$$;

-- Ajoute à la série en cours ses questions, à la fin. Rien si le réglage est à 0.
create function acces.assign_questions(v_speaker public.speakers) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_missing integer;
  v_last integer;
  v_count integer;
begin
  select coalesce((public.get_setting(v_speaker.language_code, 'free_questions'))::integer, 0)
           - count(*) filter (where s.collection_mode = 'libre'),
         max(a.position)
  into v_missing, v_last
  from public.assignments a join public.sentences s on s.id = a.sentence_id
  where a.speaker_id = v_speaker.id and a.series = v_speaker.series and a.status <> 'expiree';
  -- Une série sans phrase (il n'en reste plus à donner) reste finie : pas de question seule.
  if v_missing <= 0 or v_last is null then
    return 0;
  end if;

  with chosen as (
    select s.id from public.sentences s
    where s.id in (select acces.available_questions(v_speaker))
    order by s.validated_reads + s.pending_reads, random()
    limit v_missing
    for update of s skip locked
  ),
  counted as (
    update public.sentences s set pending_reads = s.pending_reads + 1
    from chosen where s.id = chosen.id
    returning s.id
  )
  insert into public.assignments (speaker_id, sentence_id, position, series)
  select v_speaker.id, id, v_last + row_number() over (order by random()), v_speaker.series
  from counted
  on conflict (speaker_id, sentence_id) do update set
    status = 'attribuee', position = excluded.position, series = excluded.series,
    assigned_at = now();
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- (On repart de la version 20261222120000.) Les phrases d'abord, comptées sans les questions ;
-- puis les questions. Les places déjà prises par la série : `acces.series_count`.
create function acces.series_count(v_speaker public.speakers) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer
  from public.assignments a join public.sentences s on s.id = a.sentence_id
  where a.speaker_id = v_speaker.id and a.series = v_speaker.series and a.status <> 'expiree'
    and s.collection_mode <> 'libre';
$$;

create or replace function public.assign_batch(p_speaker_id uuid) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_speaker public.speakers;
  v_missing integer;
  v_target integer;
  v_last integer;
  v_count integer := 0;
begin
  -- Verrou : un double appel (deux onglets, double appui) ne donne pas la série deux fois.
  select * into v_speaker from public.speakers where id = p_speaker_id for update;
  v_missing := acces.series_size(v_speaker, v_speaker.series) - acces.series_count(v_speaker);
  if v_missing > 0 then
    -- S'il manque des phrases, celles laissées trop longtemps redeviennent libres, y compris
    -- celles de cette voix : on compte donc après.
    perform acces.count_available(v_speaker.language_code, p_speaker_id, v_missing);
    v_missing := acces.series_size(v_speaker, v_speaker.series) - acces.series_count(v_speaker);
    select coalesce(max(position), 0) into v_last
    from public.assignments where speaker_id = p_speaker_id and series = v_speaker.series;

    v_target := coalesce((public.get_setting(v_speaker.language_code, 'target_reads'))::integer, 3);
    with chosen as (
      select s.id
      from public.sentences s
      join acces.available_sentences(v_speaker.language_code, p_speaker_id) d on d.sentence_id = s.id
      -- Revérifié ici : la ligne a pu changer juste avant d'être verrouillée.
      where s.validated_reads + s.pending_reads < v_target
      order by s.validated_reads + s.pending_reads, random()
      limit v_missing
      for update of s skip locked
    ),
    counted as (
      update public.sentences s set pending_reads = s.pending_reads + 1
      from chosen where s.id = chosen.id
      returning s.id
    )
    insert into public.assignments (speaker_id, sentence_id, position, series)
    select p_speaker_id, id, v_last + row_number() over (order by random()), v_speaker.series
    from counted
    on conflict (speaker_id, sentence_id) do update set
      status = 'attribuee', position = excluded.position, series = excluded.series,
      assigned_at = now();
    get diagnostics v_count = row_count;
  end if;
  return v_count + acces.assign_questions(v_speaker);
end $$;

-- Image d'une question que la voix doit traiter (l'API en fait une adresse signée).
create function public.voice_image_key(p_token_hash text, p_sentence_id bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_speaker public.speakers := public.voice_ready_speaker(p_token_hash);
begin
  return (
    select s.image_key from public.sentences s
    where s.id = p_sentence_id and exists (
      select 1 from public.assignments a
      where a.speaker_id = v_speaker.id and a.sentence_id = s.id));
end $$;

-- -----------------------------------------------------------------------------
-- 3. Espace équipe
-- -----------------------------------------------------------------------------

-- Combien de questions par série dans une langue. Allumer demande de confirmer l'accord.
create function acces.set_free_questions(p_language text, p_count integer, p_confirmed boolean)
returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not acces.has_role('admin') then
    perform acces.fail('acces_refuse');
  end if;
  perform acces.require_language(p_language);
  if p_count is null or p_count < 0 or p_count > 5 then
    perform acces.fail('nombre_invalide');
  elsif p_count > 0 and not coalesce(p_confirmed, false) then
    perform acces.fail('accord_a_confirmer');
  elsif p_count > 0 and not exists (
    select 1 from public.sentences
    where language_code = p_language and active and collection_mode = 'libre')
  then
    perform acces.fail('aucune_question');
  end if;
  insert into public.settings (scope, key, value, updated_by)
  values (p_language, 'free_questions', to_jsonb(p_count), auth.uid())
  on conflict (scope, key) do update set value = excluded.value, updated_by = excluded.updated_by;
  insert into public.audit_log (actor_id, actor_kind, action, target_type, target_id, details)
  values (auth.uid(), 'equipe', 'parler_librement', 'language', p_language,
          jsonb_build_object('par_serie', p_count, 'accord_confirme', coalesce(p_confirmed, false)));
end $$;

create function public.set_free_questions(
  p_language text, p_count integer, p_confirmed boolean default false
) returns void
language sql volatile security invoker set search_path = '' as $$
  select acces.set_free_questions(p_language, p_count, p_confirmed);
$$;

-- Pose, remplace ou enlève (null) l'image d'une question. Renvoie l'ancienne, que l'API efface.
create function acces.set_question_image(p_sentence_id bigint, p_key text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_sentence public.sentences;
begin
  if not acces.has_role('admin') then
    perform acces.fail('acces_refuse');
  end if;
  select * into v_sentence from public.sentences where id = p_sentence_id for update;
  if not found or v_sentence.collection_mode <> 'libre' then
    perform acces.fail('phrase_inconnue');
  end if;
  perform acces.require_language(v_sentence.language_code);
  update public.sentences set image_key = p_key where id = p_sentence_id;
  insert into public.audit_log (actor_id, actor_kind, action, target_type, target_id, details)
  values (auth.uid(), 'equipe', 'image_question', 'sentence', v_sentence.code,
          jsonb_build_object('presente', p_key is not null));
  return v_sentence.image_key;
end $$;

create function public.set_question_image(p_sentence_id bigint, p_key text default null) returns text
language sql volatile security invoker set search_path = '' as $$
  select acces.set_question_image(p_sentence_id, p_key);
$$;

-- Clé de l'image d'une question, pour l'équipe. « invoker » : seulement ses langues.
create function public.question_image_key(p_sentence_id bigint) returns text
language sql stable security invoker set search_path = '' as $$
  select image_key from public.sentences where id = p_sentence_id;
$$;

-- -----------------------------------------------------------------------------
-- 4. Fonctions où seule une condition change
-- -----------------------------------------------------------------------------

-- Remplace un bout de texte dans une fonction existante, et refuse de continuer s'il ne s'y
-- trouve pas exactement le nombre de fois attendu.
create function pg_temp.remplace(p_fn regprocedure, p_old text, p_new text, p_times integer default 1)
returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_found integer := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
begin
  if v_found <> p_times then
    raise exception '% : « % » trouvé % fois au lieu de %', p_fn, p_old, v_found, p_times;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- a. Les questions ne sont ni des phrases à lire, ni comptées avec elles.
select pg_temp.remplace('acces.available_sentences(text, uuid)', 's.active and not s.is_test',
                        's.active and not s.is_test and s.collection_mode <> ''libre''');
select pg_temp.remplace('acces.open_principal_session(uuid)', 's.active and not s.is_test',
                        's.active and not s.is_test and s.collection_mode <> ''libre''', 2);
select pg_temp.remplace('acces.principal_overview(text)', 'active and not is_test',
                        'active and not is_test and collection_mode <> ''libre''');
select pg_temp.remplace('public.compute_dashboard(text)', 'active and not is_test',
                        'active and not is_test and collection_mode <> ''libre''', 2);
-- Jamais la réponse d'une personne comme modèle à répéter.
select pg_temp.remplace('acces.model_recording(bigint, uuid)', 'where r.sentence_id = p_sentence_id',
  'where r.sentence_id = p_sentence_id and not exists (select 1 from public.sentences t
     where t.id = p_sentence_id and t.collection_mode = ''libre'')');

-- b. L'appli des voix sait qu'une question a une image et combien de temps dure une réponse.
select pg_temp.remplace('public.voice_sentences(text)', '''mode'', s.collection_mode',
  '''mode'', s.collection_mode, ''image'', s.image_key is not null,
      ''duree_max_s'', case when s.collection_mode = ''libre''
        then public.get_setting(s.language_code, ''free_max_seconds'') end', 2);
-- Passer une question n'est pas « je n'arrive pas à lire cette phrase ».
select pg_temp.remplace('public.voice_skip_sentence(text, bigint)',
  'values (p_sentence_id, v_speaker.id)',
  'select id, v_speaker.id from public.sentences where id = p_sentence_id and collection_mode <> ''libre''');

-- c. À l'écoute : une réponse libre se transcrit, comme une traduction à l'oral.
select pg_temp.remplace('acces.review_submit(uuid, text, text, text, text)',
                        'v_mode = ''traduction_orale''', 'v_mode <> ''lecture''');
select pg_temp.remplace('acces.double_review_submit(uuid, text, text, text, text)',
                        'v_mode = ''traduction_orale''', 'v_mode <> ''lecture''');
select pg_temp.remplace('acces.review_item(uuid)', '''mode'', v.collection_mode',
  '''mode'', v.collection_mode, ''id_image'', case when t.image_key is not null then t.id end');
-- La question à part : ce n'est pas la version française de ce qui est dit.
select pg_temp.remplace('acces.validated_texts(text, text, integer)', 'v.translation_fr end as francais',
  'v.translation_fr end as francais,
             case when v.collection_mode = ''libre'' then v.text end as question');
select pg_temp.remplace('public.voice_recordings(uuid, integer, integer)',
                        'v.collection_mode = ''traduction_orale''', 'v.collection_mode <> ''lecture''');

-- d. Import : mode « libre » (ou « question »), la question dans la colonne « francais ».
select pg_temp.remplace('acces.import_sentences(text, jsonb)',
  'v_mode in (''oral'', ''traduction_orale'', ''traduction'', ''prompt'')',
  'v_mode in (''oral'', ''traduction_orale'', ''traduction'', ''prompt'', ''libre'', ''question'')');
select pg_temp.remplace('acces.import_sentences(text, jsonb)',
  'case when v_is_prompt then ''traduction_orale'' else ''lecture'' end',
  'case when v_mode in (''libre'', ''question'') then ''libre''
                         when v_is_prompt then ''traduction_orale'' else ''lecture'' end');
-- Une question avec image qui redevient une phrase perd son image.
select pg_temp.remplace('acces.import_sentences(text, jsonb)', 'collection_mode = v_collection',
  'collection_mode = v_collection,
        image_key = case when v_collection = ''libre'' then image_key end');

-- e. Vérification du son : pas de débit de lecture à comparer, et une durée plus longue.
select pg_temp.remplace('public.worker_recording(uuid)', '''mots'', t.word_count',
  '''mots'', case when t.collection_mode <> ''libre'' then t.word_count end');
select pg_temp.remplace('public.worker_recording(uuid)',
  'public.get_setting(s.language_code, ''server_checks'')',
  'case when t.collection_mode = ''libre'' then
      coalesce(public.get_setting(s.language_code, ''server_checks''), ''{}''::jsonb)
        || jsonb_build_object(''max_duration_ms'',
             1000 * (public.get_setting(s.language_code, ''free_max_seconds''))::integer + 500)
      else public.get_setting(s.language_code, ''server_checks'') end');

-- f. Export : la question à part (ce n'est pas la traduction de ce qui est dit).
select pg_temp.remplace('public.worker_export_start(bigint)',
  '''francais'', case when v.collection_mode = ''traduction_orale'' then v.text',
  '''question'', case when v.collection_mode = ''libre'' then v.text end,
        ''francais'', case when v.collection_mode = ''libre'' then null
                         when v.collection_mode = ''traduction_orale'' then v.text');
select pg_temp.remplace('public.worker_export_start(bigint)',
  'case when v.collection_mode = ''traduction_orale'' then ''traduction_orale''',
  'case when v.collection_mode <> ''lecture'' then v.collection_mode');
select pg_temp.remplace('public.worker_export_start(bigint)',
  '(v.collection_mode <> ''traduction_orale'' or', '(v.collection_mode = ''lecture'' or');

-- -----------------------------------------------------------------------------
-- 5. Droits
-- -----------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'acces.available_questions(public.speakers)', 'acces.assign_questions(public.speakers)',
    'acces.series_count(public.speakers)', 'public.voice_image_key(text, bigint)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  grant execute on function public.voice_image_key(text, bigint) to service_role;
  foreach f in array array[
    'acces.set_free_questions(text, integer, boolean)',
    'public.set_free_questions(text, integer, boolean)',
    'acces.set_question_image(bigint, text)', 'public.set_question_image(bigint, text)',
    'public.question_image_key(bigint)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
