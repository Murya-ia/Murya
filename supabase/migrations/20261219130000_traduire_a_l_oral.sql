-- =============================================================================
-- Collecte « traduire à l'oral » (pilote) : au lieu de lire une phrase en zarma, la
-- personne voit une phrase en FRANÇAIS et la dit à voix haute dans sa langue. L'équipe
-- écoute ensuite et écrit la transcription zarma (chemin « À corriger » existant).
--
-- Une phrase porte un mode :
--   * 'lecture'          : la personne lit `text` (en zarma) — comportement d'origine ;
--   * 'traduction_orale' : `text` contient le PROMPT FRANÇAIS montré à la personne, qui le
--                          traduit à l'oral ; `translation_fr` reste vide (le texte EST le
--                          français). La transcription zarma vit sur l'enregistrement.
-- Le mode voyage jusqu'à l'app des voix (instruction + langue d'affichage) et jusqu'à
-- l'écran d'écoute (transcription au lieu de simple correction).
-- =============================================================================

alter table public.sentences
  add column collection_mode text not null default 'lecture'
    check (collection_mode in ('lecture', 'traduction_orale'));

-- -----------------------------------------------------------------------------
-- Import : nouvelle colonne « mode » (facultative) dans le CSV. Pour un prompt oral, le
-- texte importé est le FRANÇAIS (la phrase montrée) ; la colonne zarma reste vide.
-- -----------------------------------------------------------------------------

-- (On repart de la version 20261103090000, multilingue : la colonne du texte est celle qui
-- porte le nom de la langue — `mother_tongue_code`.)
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
                                    is_test, collection_mode)
      values (p_language, v_code, v_text, v_translation, nullif(btrim(v_row->>'theme'), ''),
              nullif(btrim(v_row->>'auteur'), ''), nullif(btrim(v_row->>'relu_par'), ''),
              lower(btrim(coalesce(v_row->>'test', ''))) in ('oui', 'yes', '1', 'vrai'),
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

-- -----------------------------------------------------------------------------
-- Phrases envoyées à l'app des voix : on ajoute le mode à chaque phrase.
-- -----------------------------------------------------------------------------

-- (On repart de la version 20261101100000, qui gère la voix principale et le mode répétition.)
create or replace function public.voice_sentences(p_token_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_speaker public.speakers := public.voice_ready_speaker(p_token_hash);
  v_redo jsonb;
begin
  -- Phrases rejetées dont aucune prise plus récente n'est reçue ou en attente (spec §3.7).
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'code', s.code, 'texte', s.text, 'version', s.version,
      'mode', s.collection_mode) order by s.code), '[]')
  into v_redo
  from public.sentences s
  where exists (
      select 1 from public.recordings r
      where r.speaker_id = v_speaker.id and r.sentence_id = s.id and r.qc_status = 'rejete')
    and not exists (
      select 1 from public.recordings r
      where r.speaker_id = v_speaker.id and r.sentence_id = s.id and r.qc_status <> 'rejete');

  if v_speaker.status in ('inscrite', 'test_a_refaire') then
    return jsonb_build_object('etape', 'test', 'phrases', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', s.id, 'code', s.code, 'texte', s.text, 'version', s.version,
          'mode', s.collection_mode,
          'enregistree', exists (
            select 1 from public.recordings r
            where r.speaker_id = v_speaker.id and r.sentence_id = s.id and r.upload_status = 'recu'
              and r.created_at > coalesce(v_speaker.test_reviewed_at, '-infinity'))
        ) order by s.code), '[]')
      from public.sentences s
      where s.language_code = v_speaker.language_code and s.is_test and s.active));
  elsif v_speaker.status = 'test_en_attente' then
    return jsonb_build_object('etape', 'attente', 'phrases', '[]'::jsonb);
  elsif v_speaker.status = 'terminee' then
    return jsonb_build_object('etape', 'fin', 'phrases', '[]'::jsonb, 'a_refaire', v_redo,
      'total', (select count(*) from public.recordings where speaker_id = v_speaker.id and upload_status = 'recu'));
  end if;

  if v_speaker.is_principal then
    return acces.principal_sentences(v_speaker, v_redo);
  end if;

  if not exists (select 1 from public.assignments where speaker_id = v_speaker.id) then
    perform public.assign_batch(v_speaker.id);
  end if;
  -- Mode répétition : aucune phrase n'a encore d'audio modèle à faire écouter.
  if v_speaker.assisted_reading and not exists (
    select 1 from public.assignments where speaker_id = v_speaker.id and status <> 'expiree'
  ) then
    return jsonb_build_object('etape', 'sans_modele', 'phrases', '[]'::jsonb, 'a_refaire', v_redo);
  end if;
  return jsonb_build_object('etape', 'lot', 'a_refaire', v_redo, 'phrases', (
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'code', s.code, 'texte', s.text, 'version', s.version,
        'mode', s.collection_mode,
        'enregistree', a.status = 'enregistree', 'sautee', a.status = 'sautee'
      ) order by a.position), '[]')
    from public.assignments a join public.sentences s on s.id = a.sentence_id
    where a.speaker_id = v_speaker.id and a.status <> 'expiree'));
end $$;

-- -----------------------------------------------------------------------------
-- Écoute (équipe) : on ajoute le mode à la phrase pour que l'écran propose la
-- transcription zarma plutôt qu'une simple correction.
-- -----------------------------------------------------------------------------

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
                                 'mode', t.collection_mode),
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

-- Un prompt oral n'a pas de texte zarma d'origine : on ne peut pas le « valider » tel quel,
-- il faut écrire la transcription (décision « corrige »). Sinon l'export prendrait le prompt
-- français comme étiquette de l'audio zarma. Les autres décisions (rejet, doute) restent
-- possibles. (On repart de la version 20261028170000, qui autorise l'admin sur ses recrues.)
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
  v_corrected text := nullif(normalize(btrim(coalesce(p_corrected_text, '')), nfc), '');
begin
  select * into v_rec from public.recordings where id = p_recording_id for update;
  if not found or v_rec.upload_status <> 'recu' then
    perform acces.fail('enregistrement_inconnu');
  end if;
  select * into v_speaker from public.speakers where id = v_rec.speaker_id;
  select collection_mode into v_mode from public.sentences where id = v_rec.sentence_id;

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

  insert into public.reviews (recording_id, reviewer_id, kind, decision, corrected_text, reject_reason, comment)
  values (p_recording_id, auth.uid(),
          case when v_rec.qc_status = 'doute' then 'arbitrage' else 'premiere' end,
          p_decision, v_corrected, p_reject_reason, nullif(btrim(coalesce(p_comment, '')), ''));

  -- Compteurs de lectures (distribution des phrases, spec §7).
  if p_decision in ('valide', 'corrige') then
    update public.sentences set
      validated_reads = validated_reads + 1,
      pending_reads = case
        when exists (select 1 from public.assignments
                     where speaker_id = v_rec.speaker_id and sentence_id = v_rec.sentence_id)
        then greatest(pending_reads - 1, 0) else pending_reads end
    where id = v_rec.sentence_id;
  end if;

  insert into public.audit_log (actor_id, actor_kind, action, target_type, target_id, details)
  values (auth.uid(), 'equipe', 'audio_' || p_decision, 'recording', p_recording_id::text,
          jsonb_build_object('texte_corrige', p_decision = 'corrige',
                             'propre_recrue', v_speaker.recruiter_id = auth.uid()));
end $$;
