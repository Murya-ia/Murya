-- Vide les anciennes phrases du zarma (dje) avant un nouvel import de prompts.
-- Opération manuelle, déclenchée par le workflow « Vider les phrases ».
--
-- Sécurité (comme la suppression de l'app, spec §5.2) :
--   * les phrases SANS aucun enregistrement sont supprimées DÉFINITIVEMENT ;
--   * les phrases AYANT au moins un enregistrement sont CONSERVÉES mais DÉSACTIVÉES
--     (retirées de l'app, jamais de perte silencieuse d'audio déjà collecté).
-- Les attributions et signalements partent avec les phrases supprimées ; les versions
-- de texte partent en cascade (sentence_versions ON DELETE CASCADE).

begin;

\echo '================ AVANT ================'
select collection_mode, is_test, active,
       count(*)                                                                      as n,
       count(*) filter (where exists (select 1 from public.recordings r
                                      where r.sentence_id = s.id))                    as avec_audio
from public.sentences s
where s.language_code = 'dje'
group by collection_mode, is_test, active
order by collection_mode, is_test, active;

-- Phrases dje sans enregistrement : supprimables.
create temporary table _a_supprimer on commit drop as
  select s.id
  from public.sentences s
  where s.language_code = 'dje'
    and not exists (select 1 from public.recordings r where r.sentence_id = s.id);

-- Phrases dje avec enregistrement : à désactiver (on garde l'audio).
create temporary table _a_desactiver on commit drop as
  select s.id
  from public.sentences s
  where s.language_code = 'dje'
    and exists (select 1 from public.recordings r where r.sentence_id = s.id);

-- Suppression définitive (dépendances d'abord, puis les phrases).
delete from public.assignments    where sentence_id in (select id from _a_supprimer);
delete from public.sentence_flags where sentence_id in (select id from _a_supprimer);
delete from public.sentences      where id          in (select id from _a_supprimer);

-- Phrases déjà enregistrées : retirées de l'app mais conservées.
update public.sentences
   set active = false
 where id in (select id from _a_desactiver) and active;

-- Journal des actions sensibles.
insert into public.audit_log (actor_id, actor_kind, action, target_type, details)
values (null, 'systeme', 'vider_phrases', 'language',
        jsonb_build_object(
          'langue', 'dje',
          'supprimees',             (select count(*) from _a_supprimer),
          'desactivees_avec_audio', (select count(*) from _a_desactiver)));

\echo '================ RESUME ================'
select (select count(*) from _a_supprimer)   as supprimees,
       (select count(*) from _a_desactiver)  as desactivees_avec_audio;

\echo '================ APRES ================'
select collection_mode, is_test, active, count(*) as n
from public.sentences
where language_code = 'dje'
group by collection_mode, is_test, active
order by collection_mode, is_test, active;

commit;
