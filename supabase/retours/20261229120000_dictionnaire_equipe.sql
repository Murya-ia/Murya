-- Retour arrière de migrations/20261229120000_dictionnaire_equipe.sql. À lancer à la main, jamais
-- tout seul. Aucun mot n'est effacé : seuls les droits et la fonction d'export reviennent comme avant.

do $$
declare
  v_def text := pg_get_functiondef('public.worker_export_start(bigint)'::regprocedure);
  v_old constant text := '''rejected_variants'', d.rejected_variants, ''note'', d.note)';
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'worker_export_start : passage à remettre introuvable';
  end if;
  execute replace(v_def, v_old, '''rejected_variants'', d.rejected_variants)');
end $$;

drop policy listener_insert on public.orthography_decisions;
drop policy listener_update on public.orthography_decisions;
create policy quality_insert on public.orthography_decisions for insert to authenticated
  with check (
    ((select acces.has_role('qualite')) or (select acces.has_role('admin')))
    and acces.has_language(language_code)
  );
create policy quality_update on public.orthography_decisions for update to authenticated
  using (
    ((select acces.has_role('qualite')) or (select acces.has_role('admin')))
    and acces.has_language(language_code)
  )
  with check (
    ((select acces.has_role('qualite')) or (select acces.has_role('admin')))
    and acces.has_language(language_code)
  );
