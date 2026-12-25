-- =============================================================================
-- Aide à l'écriture : une IA libre propose un premier texte de ce que dit la voix, et l'équipe
-- le corrige au lieu de tout taper.
--
--   * Le brouillon est gardé à part : il n'est jamais un texte validé, et ne part jamais dans un
--     export. Seul ce qu'une personne enregistre à l'écoute compte.
--   * Il est écrit par worker/murya_worker/brouillon.py, sur les machines de GitHub déjà
--     utilisées pour vérifier le son : aucune voix n'est envoyée à une autre entreprise.
--   * Réglage `ai_draft`, par langue : à éteindre là où l'IA n'aide pas.
-- =============================================================================

create table public.drafts (
  recording_id uuid primary key references public.recordings(id) on delete cascade,
  text text, -- vide : l'IA n'a rien proposé d'utilisable (on ne lui redemande pas)
  model text not null,
  created_at timestamptz not null default now()
);
comment on table public.drafts is
  'Textes proposés par une IA pour aider à la transcription. Jamais des textes validés.';
-- Aucune règle d'accès : on n'y touche que par les fonctions ci-dessous.
alter table public.drafts enable row level security;

insert into public.settings (scope, key, value, description) values
  ('*', 'ai_draft', 'true', 'Proposer un texte écrit par une IA à l''écoute (true ou false)');

-- Audios à transcrire qui n'ont pas encore de proposition, les plus anciens d'abord.
create function public.worker_drafts_todo(p_limit integer default 50) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'cle', x.storage_key)
                            order by x.received_at, x.id), '[]')
  from (
    select r.id, r.storage_key, r.received_at
    from public.recordings r
    join public.speakers s on s.id = r.speaker_id
    join public.sentence_versions v
      on v.sentence_id = r.sentence_id and v.version = r.sentence_version
    where r.upload_status = 'recu' and r.qc_status in ('a_verifier', 'doute')
      and v.collection_mode <> 'lecture'
      and coalesce((public.get_setting(s.language_code, 'ai_draft'))::boolean, false)
      and not exists (select 1 from public.drafts d where d.recording_id = r.id)
    order by r.received_at, r.id
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  ) x;
$$;

create function public.worker_save_draft(p_recording_id uuid, p_text text, p_model text)
returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.drafts (recording_id, text, model)
  select id, acces.clean_text(p_text), p_model from public.recordings where id = p_recording_id
  on conflict (recording_id) do update set text = excluded.text, model = excluded.model;
$$;

-- À l'écoute : la proposition, avec l'audio. (On repart de la version 20261225100000.)
do $$
declare
  v_def text := pg_get_functiondef('acces.review_item(uuid)'::regprocedure);
  v_old text := '''voix'', s.number,';
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'acces.review_item : endroit à modifier introuvable';
  end if;
  execute replace(v_def, v_old, v_old ||
    ' ''brouillon'', (select d.text from public.drafts d where d.recording_id = r.id),');
end $$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.worker_drafts_todo(integer)', 'public.worker_save_draft(uuid, text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
