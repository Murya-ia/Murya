-- =============================================================================
-- Export prêt pour l'entraînement (après l'analyse du premier export, 23 décembre 2026).
--
--   1. Voix « examen » : aucune avant 10 voix. La toute première voix était partie dans
--      « test » : la partie « train », celle qui sert à apprendre, était vide.
--   2. Mode de collecte gardé avec chaque version d'une phrase. Un prompt français qui devient
--      plus tard une phrase à lire (réimportée avec son texte) ne change rien à ses anciens
--      audios : la phrase française ne peut jamais passer pour leur texte.
--   3. Données transmises au worker : la phrase française, le bon mode (traduction à l'oral),
--      les phrases d'essai, et les mots décidés par l'équipe (règles d'écriture de l'export).
--   4. Textes écrits par l'équipe : plus de retour à la ligne ni d'espaces en trop.
--   5. Corriger le texte d'un audio déjà validé (responsable qualité, admin). Jusqu'ici, une
--      faute vue après coup restait pour toujours.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Voix « examen » : 10 % des voix, arrondis vers le bas (aucune avant 10 voix)
-- -----------------------------------------------------------------------------

-- (On repart de la version 20261031090000.) Seul l'arrondi change.
create or replace function acces.exam_overview(p_language text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_eligible integer;
  v_exam integer;
  v_target integer;
begin
  if not acces.has_role('admin') then
    perform acces.fail('acces_refuse');
  end if;
  select count(*), count(*) filter (where is_exam) into v_eligible, v_exam
  from public.speakers
  where language_code = p_language and acces.exportable_speaker(status);
  v_target := floor(v_eligible * 0.10);

  return jsonb_build_object(
    'voix_eligibles', v_eligible,
    'cible', v_target,
    'examen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'numero', s.number, 'sexe', s.gender, 'age', s.age_range,
        'region', s.region, 'figee', s.partition_fixed_at is not null) order by s.number)
      from public.speakers s
      where s.language_code = p_language and s.is_exam
    ), '[]'),
    'proposition', coalesce((
      with candidates as (
        select s.*,
          (row_number() over w - 0.5) / count(*) over (partition by s.gender, s.age_range, s.region)
            as rang
        from public.speakers s
        where s.language_code = p_language and acces.exportable_speaker(s.status)
          and not s.is_exam and s.partition_fixed_at is null
        window w as (partition by s.gender, s.age_range, s.region order by md5(s.id::text))
      ), chosen as (
        select * from candidates order by rang, md5(id::text)
        limit greatest(v_target - v_exam, 0)
      )
      select jsonb_agg(jsonb_build_object(
        'id', id, 'numero', number, 'sexe', gender, 'age', age_range, 'region', region)
        order by number)
      from chosen
    ), '[]')
  );
end $$;

-- Remise à niveau, une fois : dans une langue qui n'a pas encore 10 voix, les voix « examen »
-- repassent dans « train », même figées. Aucun modèle n'a encore été entraîné ni noté avec elles.
with counts as (
  select language_code, count(*) filter (where acces.exportable_speaker(status)) as voices
  from public.speakers group by language_code
), changed as (
  update public.speakers s set is_exam = false, partition_fixed_at = null
  from counts c
  where c.language_code = s.language_code and c.voices < 10 and s.is_exam
  returning s.language_code, s.number
)
insert into public.audit_log (actor_kind, action, details)
select 'systeme', 'voix_examen', jsonb_build_object(
  'langue', language_code, 'ajoutees', '[]'::jsonb,
  'retirees', jsonb_agg(number order by number), 'raison', 'moins de 10 voix')
from changed group by language_code;

-- -----------------------------------------------------------------------------
-- 2. Mode de collecte gardé avec chaque version d'une phrase
-- -----------------------------------------------------------------------------

alter table public.sentence_versions add column collection_mode text not null default 'lecture'
  check (collection_mode in ('lecture', 'traduction_orale'));

-- Un prompt oral n'a jamais de traduction à part (son texte EST le français).
update public.sentence_versions v set collection_mode = s.collection_mode
from public.sentences s
where s.id = v.sentence_id and s.collection_mode = 'traduction_orale'
  and (v.version = s.version or v.translation_fr is null);

-- (On repart de la version 20261027120000.) Changer de mode crée aussi une nouvelle version.
create or replace function public.sentences_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.text := normalize(btrim(new.text), nfc);
  new.translation_fr := normalize(btrim(new.translation_fr), nfc);
  if tg_op = 'UPDATE' then
    if (new.text, new.translation_fr, new.collection_mode)
       is distinct from (old.text, old.translation_fr, old.collection_mode) then
      new.version := old.version + 1;
    else
      new.version := old.version;
    end if;
    new.updated_at := now();
  end if;
  return new;
end $$;

create or replace function public.sentences_after_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.version <> old.version then
    insert into public.sentence_versions (sentence_id, version, text, translation_fr, collection_mode)
    values (new.id, new.version, new.text, new.translation_fr, new.collection_mode);
  end if;
  return null;
end $$;

-- (On repart de la version 20261219130000.) Écoute : le mode de la phrase telle qu'elle a été
-- montrée à la personne.
create or replace function acces.review_item(p_recording_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id,
    'statut', r.qc_status,
    'type', r.kind,
    'prise', r.take,
    'duree_ms', r.duration_ms,
    'frequence', r.sample_rate,
    'suspect', r.suspect,
    'verifications_serveur', r.server_checks,
    'mesures_navigateur', r.client_metrics,
    'recu_le', r.received_at,
    'reserve_jusqua', r.locked_until,
    'phrase', jsonb_build_object('id', t.id, 'code', t.code, 'texte', v.text,
                                 'traduction', v.translation_fr, 'mots', t.word_count,
                                 'mode', v.collection_mode),
    'voix', s.number,
    'avis', coalesce((
      select jsonb_agg(jsonb_build_object('decision', w.decision, 'motif', w.reject_reason,
                                          'commentaire', w.comment, 'le', w.created_at)
                       order by w.created_at)
      from public.reviews w where w.recording_id = r.id), '[]'::jsonb)
  )
  from public.recordings r
  join public.speakers s on s.id = r.speaker_id
  join public.sentences t on t.id = r.sentence_id
  join public.sentence_versions v on v.sentence_id = r.sentence_id and v.version = r.sentence_version
  where r.id = p_recording_id;
$$;

-- -----------------------------------------------------------------------------
-- 3. Données transmises au worker
-- -----------------------------------------------------------------------------

-- (On repart de la version 20261101100000.) Toujours aucune identité.
create or replace function public.worker_export_start(p_export_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_export public.exports;
begin
  update public.exports set status = 'en_cours'
  where id = p_export_id and status in ('en_attente', 'en_cours')
  returning * into v_export;
  if v_export is null then
    return null; -- déjà terminé ou inconnu : rien à faire
  end if;

  return jsonb_build_object(
    'id', v_export.id,
    'langue', v_export.language_code,
    'nom_langue', (select name_fr || coalesce(' (' || variety || ')', '')
                   from public.languages where code = v_export.language_code),
    'type', v_export.kind,
    'version', v_export.version,
    'date', now(),
    'precedent', (
      select jsonb_build_object('version', e.version, 'date', e.finished_at, 'stats', e.stats)
      from public.exports e
      where e.language_code = v_export.language_code and e.kind = v_export.kind
        and e.status = 'pret' and e.version < v_export.version
      order by e.version desc limit 1
    ),
    'retraits_depuis', coalesce((
      select jsonb_agg(w.speaker_number order by w.speaker_number)
      from public.withdrawals w
      where w.language_code = v_export.language_code
        and w.withdrawn_at > coalesce((
          select max(e.finished_at) from public.exports e
          where e.language_code = v_export.language_code and e.kind = v_export.kind
            and e.status = 'pret'
        ), '-infinity')
    ), '[]'),
    -- Mots décidés par l'équipe : l'export écrit chacun d'eux toujours pareil.
    'mots_decides', coalesce((
      select jsonb_agg(jsonb_build_object(
        'word', d.word, 'chosen_spelling', d.chosen_spelling,
        'rejected_variants', d.rejected_variants) order by d.word)
      from public.orthography_decisions d
      where d.language_code = v_export.language_code
    ), '[]'),
    'audios', coalesce((
      select jsonb_agg(jsonb_build_object(
        'cle', r.storage_key,
        'texte', coalesce(r.corrected_text, v.text),
        -- Traduction à l'oral : le texte montré à la personne était la phrase française.
        'francais', case when v.collection_mode = 'traduction_orale' then v.text
                         else v.translation_fr end,
        'phrase', t.code,
        'essai', t.is_test,
        'prise', r.take,
        'voix', s.number,
        'sexe', s.gender,
        'age', s.age_range,
        'region', s.region,
        'langue_maternelle', s.mother_tongue,
        'duree_ms', r.duration_ms,
        'partition', case when s.is_exam then 'test' else 'train' end,
        -- « traduction_orale » : la personne a lu le français et l'a dit dans sa langue.
        -- « repetition » : elle a écouté la phrase avant de la dire (ne lit pas).
        'mode', case when v.collection_mode = 'traduction_orale' then 'traduction_orale'
                     when s.assisted_reading then 'repetition' else 'lecture' end
      ) order by s.number, t.code, r.take)
      from public.recordings r
      join public.speakers s on s.id = r.speaker_id
      join public.sentences t on t.id = r.sentence_id
      join public.sentence_versions v
        on v.sentence_id = r.sentence_id and v.version = r.sentence_version
      where s.language_code = v_export.language_code
        and acces.exportable_speaker(s.status)
        and r.kind = v_export.kind
        and r.upload_status = 'recu'
        and r.qc_status in ('valide', 'corrige')
        -- Jamais la phrase française comme texte d'un audio qui n'est pas en français.
        and (v.collection_mode <> 'traduction_orale' or r.corrected_text is not null)
    ), '[]')
  );
end $$;

-- -----------------------------------------------------------------------------
-- 4. Textes écrits par l'équipe : une seule ligne, sans espaces en trop
-- -----------------------------------------------------------------------------

create function acces.clean_text(p_text text) returns text
language sql immutable set search_path = '' as $$
  select nullif(btrim(regexp_replace(normalize(coalesce(p_text, ''), nfc),
                                     '[\s\u00a0\u200b\u202f\ufeff]+', ' ', 'g')), '');
$$;

-- (On repart de la version 20261222120000.) Nouveautés : texte nettoyé, mode de la version.
create or replace function acces.review_submit(
  p_recording_id uuid,
  p_decision text,
  p_corrected_text text default null,
  p_reject_reason text default null,
  p_comment text default null
) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_rec public.recordings;
  v_speaker public.speakers;
  v_mode text;
  v_corrected text := acces.clean_text(p_corrected_text);
  v_accepted integer := case when p_decision in ('valide', 'corrige') then 1 else 0 end;
  v_freed integer;
begin
  select * into v_rec from public.recordings where id = p_recording_id for update;
  if not found or v_rec.upload_status <> 'recu' then
    perform acces.fail('enregistrement_inconnu');
  end if;
  select * into v_speaker from public.speakers where id = v_rec.speaker_id;
  -- Le mode de la phrase telle qu'elle a été montrée à la personne.
  select collection_mode into v_mode from public.sentence_versions
  where sentence_id = v_rec.sentence_id and version = v_rec.sentence_version;

  if not acces.is_reviewer() or not acces.can_review_speaker(v_speaker.recruiter_id) then
    perform acces.fail('acces_refuse');
  elsif v_rec.qc_status not in ('a_verifier', 'doute') then
    perform acces.fail('deja_verifie');
  elsif v_rec.qc_status = 'doute' and not (acces.has_role('qualite') or acces.has_role('admin')) then
    perform acces.fail('acces_refuse');
  elsif v_rec.locked_by is distinct from auth.uid() and v_rec.locked_until > now() then
    perform acces.fail('reserve_par_autre');
  elsif p_decision not in ('valide', 'corrige', 'rejete', 'doute') then
    perform acces.fail('decision_inconnue');
  elsif p_decision = 'doute' and v_rec.qc_status = 'doute' then
    perform acces.fail('decision_inconnue');
  elsif v_mode = 'traduction_orale' and p_decision = 'valide' then
    perform acces.fail('transcription_requise');
  elsif p_decision = 'corrige' and v_corrected is null then
    perform acces.fail('texte_corrige_obligatoire');
  elsif p_decision = 'rejete' and p_reject_reason is null then
    perform acces.fail('motif_obligatoire');
  end if;

  v_freed := acces.pending_place(v_rec.speaker_id, v_rec.sentence_id);
  update public.recordings set
    qc_status = p_decision,
    corrected_text = case when p_decision = 'corrige' then v_corrected end,
    reject_reason = case when p_decision = 'rejete' then p_reject_reason end,
    review_comment = nullif(btrim(coalesce(p_comment, '')), ''),
    reviewer_id = auth.uid(),
    reviewed_at = now(),
    locked_by = null,
    locked_until = null
  where id = p_recording_id;
  v_freed := v_freed - acces.pending_place(v_rec.speaker_id, v_rec.sentence_id);

  insert into public.reviews (recording_id, reviewer_id, kind, decision, corrected_text, reject_reason, comment)
  values (p_recording_id, auth.uid(),
          case when v_rec.qc_status = 'doute' then 'arbitrage' else 'premiere' end,
          p_decision, v_corrected, p_reject_reason, nullif(btrim(coalesce(p_comment, '')), ''));

  -- Compteurs de lectures (distribution des phrases, spec §7).
  if v_accepted > 0 or v_freed <> 0 then
    update public.sentences set
      validated_reads = validated_reads + v_accepted,
      pending_reads = greatest(pending_reads - v_freed, 0)
    where id = v_rec.sentence_id;
  end if;

  insert into public.audit_log (actor_id, actor_kind, action, target_type, target_id, details)
  values (auth.uid(), 'equipe', 'audio_' || p_decision, 'recording', p_recording_id::text,
          jsonb_build_object('texte_corrige', p_decision = 'corrige',
                             'propre_recrue', v_speaker.recruiter_id = auth.uid()));
end $$;

-- (On repart de la version 20261029090000.) Mêmes nouveautés ; et, comme à la première écoute,
-- un prompt oral se transcrit : le « valider » effacerait sa transcription.
create or replace function acces.double_review_submit(
  p_recording_id uuid,
  p_decision text,
  p_corrected_text text default null,
  p_reject_reason text default null,
  p_comment text default null
) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_double public.double_reviews;
  v_rec public.recordings;
  v_corrected text := acces.clean_text(p_corrected_text);
  v_mode text;
  v_agrees boolean;
  v_was_accepted boolean;
  v_now_accepted boolean := p_decision in ('valide', 'corrige');
begin
  select * into v_double from public.double_reviews where recording_id = p_recording_id for update;
  select * into v_rec from public.recordings where id = p_recording_id for update;
  select collection_mode into v_mode from public.sentence_versions
  where sentence_id = v_rec.sentence_id and version = v_rec.sentence_version;
  if v_double.recording_id is null or v_double.reviewer_id is not null then
    perform acces.fail('enregistrement_inconnu');
  elsif not (acces.has_role('qualite') or acces.has_role('admin'))
        or v_double.first_reviewer_id = auth.uid() then
    perform acces.fail('acces_refuse');
  elsif p_decision not in ('valide', 'corrige', 'rejete') then
    perform acces.fail('decision_inconnue');
  elsif v_mode = 'traduction_orale' and p_decision = 'valide' then
    perform acces.fail('transcription_requise');
  elsif p_decision = 'corrige' and v_corrected is null then
    perform acces.fail('texte_corrige_obligatoire');
  elsif p_decision = 'rejete' and p_reject_reason is null then
    perform acces.fail('motif_obligatoire');
  end if;

  v_agrees := p_decision = v_double.first_decision
    and (p_decision <> 'corrige' or v_corrected is not distinct from v_rec.corrected_text);
  update public.double_reviews set
    reviewer_id = auth.uid(), decision = p_decision, agrees = v_agrees, reviewed_at = now()
  where recording_id = p_recording_id;
  insert into public.reviews (recording_id, reviewer_id, kind, decision, corrected_text, reject_reason, comment)
  values (p_recording_id, auth.uid(), 'double', p_decision, v_corrected, p_reject_reason,
          nullif(btrim(coalesce(p_comment, '')), ''));

  v_was_accepted := v_rec.qc_status in ('valide', 'corrige');
  update public.recordings set
    qc_status = case when v_agrees then qc_status else p_decision end,
    corrected_text = case when v_agrees then corrected_text
                          when p_decision = 'corrige' then v_corrected end,
    reject_reason = case when v_agrees then reject_reason
                         when p_decision = 'rejete' then p_reject_reason end,
    locked_by = null, locked_until = null
  where id = p_recording_id;
  if v_was_accepted and not v_now_accepted then
    update public.sentences set validated_reads = greatest(validated_reads - 1, 0)
    where id = v_rec.sentence_id;
  end if;

  insert into public.audit_log (actor_id, actor_kind, action, target_type, target_id, details)
  values (auth.uid(), 'equipe', 'double_ecoute', 'recording', p_recording_id::text,
          jsonb_build_object('accord', v_agrees));
  return v_agrees;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Corriger le texte d'un audio déjà validé
-- -----------------------------------------------------------------------------

-- « reprise » : texte corrigé après la validation. L'ancien texte reste dans `reviews`, qui
-- s'efface avec la voix en cas de retrait (le journal, lui, ne contient jamais le texte).
alter table public.reviews drop constraint reviews_kind_check;
alter table public.reviews add constraint reviews_kind_check
  check (kind in ('premiere', 'double', 'arbitrage', 'test', 'reprise'));

-- Textes déjà validés, les plus récents d'abord. Recherche : tous les mots tapés doivent se
-- trouver dans le code de la phrase, le numéro de la voix, le texte ou le français.
create function acces.validated_texts(p_language text, p_search text, p_limit integer)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_words text[] := regexp_split_to_array(lower(coalesce(acces.clean_text(p_search), '')), ' ');
begin
  if not (acces.has_role('qualite') or acces.has_role('admin')) then
    perform acces.fail('acces_refuse');
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.verifie_le desc nulls last, x.id)
    from (
      select r.id, t.code as phrase, s.number as voix, r.duration_ms as duree_ms,
             r.reviewed_at as verifie_le,
             coalesce(r.corrected_text, v.text) as texte,
             case when v.collection_mode = 'traduction_orale' then v.text
                  else v.translation_fr end as francais
      from public.recordings r
      join public.speakers s on s.id = r.speaker_id
      join public.sentences t on t.id = r.sentence_id
      join public.sentence_versions v
        on v.sentence_id = r.sentence_id and v.version = r.sentence_version
      where s.language_code = p_language
        and r.upload_status = 'recu' and r.qc_status in ('valide', 'corrige')
        and acces.can_review_speaker(s.recruiter_id)
        and not exists (
          select 1 from unnest(v_words) as w
          where strpos(lower(concat_ws(' ', t.code, s.number, r.corrected_text, v.text,
                                       v.translation_fr)), w) = 0)
      order by r.reviewed_at desc nulls last, r.id
      limit least(greatest(coalesce(p_limit, 20), 1), 100)
    ) x
  ), '[]');
end $$;

create function public.validated_texts(
  p_language text,
  p_search text default null,
  p_limit integer default 20
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  perform acces.require_language(p_language);
  return acces.validated_texts(p_language, p_search, p_limit);
end $$;

-- Remplace le texte d'un audio validé. L'audio, lui, ne change pas.
create function acces.correct_validated_text(p_recording_id uuid, p_text text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_rec public.recordings;
  v_recruiter uuid;
  v_text text := acces.clean_text(p_text);
begin
  if not (acces.has_role('qualite') or acces.has_role('admin')) then
    perform acces.fail('acces_refuse');
  end if;
  select * into v_rec from public.recordings where id = p_recording_id for update;
  if not found or v_rec.upload_status <> 'recu' or v_rec.qc_status not in ('valide', 'corrige') then
    perform acces.fail('enregistrement_inconnu');
  end if;
  select recruiter_id into v_recruiter from public.speakers where id = v_rec.speaker_id;
  if not acces.can_review_speaker(v_recruiter) then
    perform acces.fail('acces_refuse');
  elsif v_text is null then
    perform acces.fail('texte_corrige_obligatoire');
  elsif v_text = v_rec.corrected_text then
    return; -- rien de nouveau
  end if;

  update public.recordings set qc_status = 'corrige', corrected_text = v_text
  where id = p_recording_id;
  insert into public.reviews (recording_id, reviewer_id, kind, decision, corrected_text)
  values (p_recording_id, auth.uid(), 'reprise', 'corrige', v_text);
  insert into public.audit_log (actor_id, actor_kind, action, target_type, target_id)
  values (auth.uid(), 'equipe', 'texte_repris', 'recording', p_recording_id::text);
end $$;

create function public.correct_validated_text(p_recording_id uuid, p_text text) returns void
language plpgsql volatile security invoker set search_path = '' as $$
declare
  v_language text := acces.recording_language(p_recording_id);
begin
  if v_language is not null then
    perform acces.require_language(v_language);
  end if;
  perform acces.correct_validated_text(p_recording_id, p_text);
end $$;

-- -----------------------------------------------------------------------------
-- Droits
-- -----------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'acces.clean_text(text)',
    'acces.validated_texts(text, text, integer)', 'public.validated_texts(text, text, integer)',
    'acces.correct_validated_text(uuid, text)', 'public.correct_validated_text(uuid, text)'
  ]
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
