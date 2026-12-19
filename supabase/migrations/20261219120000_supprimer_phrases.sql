-- Suppression définitive de phrases (spec §5.2) : un admin peut retirer des phrases importées
-- par erreur (ex. un lot d'essai). On ne supprime QUE les phrases sans aucun enregistrement :
-- une phrase déjà lue garde sa place et son historique (jamais de perte silencieuse d'audio).
-- Les attributions et signalements en attente de ces phrases partent avec elles ; les versions
-- de texte partent en cascade.

create function acces.delete_sentences(p_language text, p_codes text[]) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_ids bigint[];
  v_with_audio integer;
  v_deleted integer;
begin
  if not acces.has_role('admin') then
    perform acces.fail('acces_refuse');
  end if;

  -- Phrases visées sans aucun enregistrement : supprimables.
  select coalesce(array_agg(s.id), '{}')
    into v_ids
  from public.sentences s
  where s.language_code = p_language
    and s.code = any(p_codes)
    and not exists (select 1 from public.recordings r where r.sentence_id = s.id);

  -- Phrases visées ayant au moins un enregistrement : conservées, et comptées.
  select count(*)::int
    into v_with_audio
  from public.sentences s
  where s.language_code = p_language
    and s.code = any(p_codes)
    and exists (select 1 from public.recordings r where r.sentence_id = s.id);

  delete from public.assignments where sentence_id = any(v_ids);
  delete from public.sentence_flags where sentence_id = any(v_ids);
  delete from public.sentences where id = any(v_ids);
  get diagnostics v_deleted = row_count;

  insert into public.audit_log (actor_id, actor_kind, action, target_type, details)
  values (auth.uid(), 'equipe', 'supprimer_phrases', 'language', jsonb_build_object(
    'langue', p_language, 'supprimees', v_deleted, 'avec_audio_ignorees', v_with_audio));

  return jsonb_build_object('supprimees', v_deleted, 'ignorees_avec_audio', v_with_audio);
end $$;

create function public.delete_sentences(p_language text, p_codes text[]) returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select acces.delete_sentences(p_language, p_codes);
$$;

revoke execute on function acces.delete_sentences(text, text[]) from public, anon;
grant execute on function acces.delete_sentences(text, text[]) to authenticated, service_role;
revoke execute on function public.delete_sentences(text, text[]) from public, anon;
grant execute on function public.delete_sentences(text, text[]) to authenticated, service_role;
