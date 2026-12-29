-- Le dictionnaire de l'équipe.
--   1. L'export reçoit la note de chaque mot décidé : sa sorte, et ce mot en français.
--   2. Ceux qui écoutent peuvent ajouter un mot en transcrivant, dans leurs langues. Retirer un mot
--      reste réservé au responsable qualité et aux admins.
-- Aucune donnée n'est modifiée. Retour arrière : remettre la même fonction sans « note », et les
-- deux règles de 20261104090000_droits_audios.sql.

do $$
declare
  v_def text := pg_get_functiondef('public.worker_export_start(bigint)'::regprocedure);
  v_old constant text := '''rejected_variants'', d.rejected_variants)';
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'worker_export_start : passage à changer introuvable';
  end if;
  execute replace(v_def, v_old, '''rejected_variants'', d.rejected_variants, ''note'', d.note)');
end $$;

drop policy quality_insert on public.orthography_decisions;
drop policy quality_update on public.orthography_decisions;
create policy listener_insert on public.orthography_decisions for insert to authenticated
  with check (
    ((select acces.has_role('verificateur')) or (select acces.has_role('qualite'))
      or (select acces.has_role('admin')))
    and acces.has_language(language_code)
    -- Chacun signe les mots qu'il ajoute.
    and decided_by = (select auth.uid())
  );
create policy listener_update on public.orthography_decisions for update to authenticated
  using (
    ((select acces.has_role('verificateur')) or (select acces.has_role('qualite'))
      or (select acces.has_role('admin')))
    and acces.has_language(language_code)
  )
  with check (
    ((select acces.has_role('verificateur')) or (select acces.has_role('qualite'))
      or (select acces.has_role('admin')))
    and acces.has_language(language_code)
    and decided_by = (select auth.uid())
  );
