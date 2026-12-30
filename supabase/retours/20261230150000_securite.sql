-- Retour arrière de migrations/20261230150000_securite.sql. À lancer à la main, jamais tout seul.
-- Remet les fonctions d'avant ; aucune donnée n'est touchée.

create or replace function acces.count_available(p_language text, p_speaker_id uuid, p_max integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_count integer;
begin
  select count(*) into v_count
  from (select 1 from acces.available_sentences(p_language, p_speaker_id) limit p_max) x;
  if v_count < p_max and public.expire_assignments() > 0 then
    select count(*) into v_count
    from (select 1 from acces.available_sentences(p_language, p_speaker_id) limit p_max) x;
  end if;
  return v_count;
end $function$;

create or replace function public.assign_batch(p_speaker_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

create or replace function public.voice_prepare_upload(p_token_hash text, p_recording_id uuid, p_sentence_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

create or replace function public.voice_reminder(p_token_hash text, p_ui_language text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_invite public.invites := public.voice_invite(p_token_hash);
  v_speaker public.speakers;
begin
  select * into v_speaker from public.speakers where invite_id = v_invite.id;
  if not found or v_speaker.consent_version_id is distinct from (public.current_consent(v_invite.language_code)).id then
    raise exception 'consentement_requis';
  end if;
  insert into public.consent_reminders (speaker_id, consent_version_id, ui_language)
  values (v_speaker.id, v_speaker.consent_version_id, p_ui_language);
  update public.speakers set last_seen_at = now() where id = v_speaker.id;
end $function$;

create or replace function public.voice_set_nickname(p_token_hash text, p_nickname text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_speaker public.speakers := public.voice_ready_speaker(p_token_hash);
  v_nickname text := normalize(btrim(regexp_replace(coalesce(p_nickname, ''), '\s+', ' ', 'g')), nfc);
  v_old prive.nicknames;
  v_name text;
begin
  select * into v_old from prive.nicknames where speaker_id = v_speaker.id for update;
  if v_nickname = '' then
    -- Un surnom masqué reste noté : l'effacer puis le reprendre ne sert à rien.
    delete from prive.nicknames where speaker_id = v_speaker.id and hidden_at is null;
    return;
  elsif v_nickname = v_old.nickname and v_old.hidden_at is null then
    return;
  elsif lower(v_nickname) = lower(v_old.nickname) and v_old.hidden_at is not null then
    raise exception 'surnom_refuse';
  end if;

  select lower(normalize(btrim(regexp_replace(full_name, '\s+', ' ', 'g')), nfc)) into v_name
  from prive.identities where speaker_id = v_speaker.id;
  if v_name like '% %' and lower(v_nickname) = v_name then
    raise exception 'surnom_vrai_nom';
  end if;

  begin
    insert into prive.nicknames as n (speaker_id, language_code, nickname)
    values (v_speaker.id, v_speaker.language_code, v_nickname)
    on conflict (speaker_id) do update
      set nickname = excluded.nickname, hidden_at = null, hidden_by = null;
  exception
    when unique_violation then raise exception 'surnom_pris';
    when check_violation then raise exception 'surnom_invalide';
  end;
end $function$;

drop function acces.unread_sentences(text, uuid);
