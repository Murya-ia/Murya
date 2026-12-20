-- Test sans attente (collecte bénévole) : après les 5 phrases de test, une voix ordinaire
-- passe directement en « active » et enchaîne sur son lot, sans attendre qu'un membre de
-- l'équipe valide le test. La qualité audio est déjà vérifiée pendant l'enregistrement, et
-- la vraie relecture se fait à la transcription. La VOIX PRINCIPALE garde la vérification
-- manuelle (voix de référence, montée volontairement par l'équipe).
--
-- (On repart de la version 20261101090000, qui gère la voix principale.)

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
begin
  select * into v_recording from public.recordings where id = p_recording_id for update;
  if not found or v_recording.speaker_id <> v_speaker.id then
    raise exception 'enregistrement_inconnu';
  end if;
  if v_recording.upload_status = 'recu' then
    return jsonb_build_object('statut_voix', v_status, 'deja_recu', true);
  end if;

  update public.recordings set
    upload_status = 'recu', received_at = now(), size_bytes = p_size_bytes,
    duration_ms = p_duration_ms, sample_rate = p_sample_rate,
    client_metrics = p_client_metrics, mic_settings = p_mic_settings
  where id = p_recording_id;
  update public.assignments set status = 'enregistree'
  where speaker_id = v_speaker.id and sentence_id = v_recording.sentence_id and status <> 'enregistree';
  insert into public.jobs (kind, payload)
  values ('verifier_audio', jsonb_build_object('recording_id', p_recording_id));

  -- Test terminé : les 5 phrases de test ont une prise reçue depuis le dernier avis du recruteur.
  if v_status in ('inscrite', 'test_a_refaire') and not exists (
    select 1 from public.sentences s
    where s.language_code = v_speaker.language_code and s.is_test and s.active
      and not exists (
        select 1 from public.recordings r
        where r.speaker_id = v_speaker.id and r.sentence_id = s.id and r.upload_status = 'recu'
          and r.created_at > coalesce(v_speaker.test_reviewed_at, '-infinity'))
  ) then
    if v_speaker.is_principal then
      -- Voix principale : l'équipe vérifie le test avant d'ouvrir la collecte.
      v_status := 'test_en_attente';
      update public.speakers set status = v_status, test_submitted_at = now() where id = v_speaker.id;
      insert into public.audit_log (actor_kind, action, target_type, target_id)
      values ('voix', 'test_envoye', 'speaker', v_speaker.id::text);
    else
      -- Collecte bénévole : pas d'attente, la voix passe active et enchaîne sur son lot.
      v_status := 'active';
      update public.speakers
        set status = v_status, test_submitted_at = now(), test_reviewed_at = now()
      where id = v_speaker.id;
      insert into public.audit_log (actor_kind, action, target_type, target_id)
      values ('voix', 'test_valide_auto', 'speaker', v_speaker.id::text);
    end if;
  elsif v_status = 'active' and v_speaker.is_principal then
    -- Séance terminée : elle attend la vérification de l'équipe.
    update public.principal_sessions p set status = 'a_verifier', completed_at = now()
    where p.speaker_id = v_speaker.id and p.status = 'en_cours'
      and not exists (select 1 from public.assignments a
                      where a.session_id = p.id and a.status = 'attribuee');
  -- Lot terminé : plus aucune phrase attribuée à enregistrer.
  elsif v_status = 'active' and not exists (
    select 1 from public.assignments where speaker_id = v_speaker.id and status = 'attribuee'
  ) then
    v_status := 'terminee';
    update public.speakers set status = v_status, completed_at = now() where id = v_speaker.id;
  end if;

  update public.speakers set last_seen_at = now() where id = v_speaker.id;
  return jsonb_build_object('statut_voix', v_status, 'deja_recu', false);
end $$;
