-- =============================================================================
-- Objectif du groupe, et « Inviter un proche ».
--
--   1. Un lien de groupe peut avoir un objectif (« 500 phrases »), fixé à sa création ou plus tard
--      par la personne qui l'a créé, ou par un admin.
--   2. À la fin d'une série, l'appli des voix montre l'avancée du groupe (« 240 phrases sur
--      500 ») et sait quel lien partager à un proche : celui du groupe s'il est encore ouvert.
--      Le nom interne du groupe n'est jamais envoyé à l'appli des voix.
-- =============================================================================

alter table public.group_links add column goal integer check (goal >= 1 and goal <= 1000000);
comment on column public.group_links.goal is
  'Objectif du groupe, en phrases enregistrées ; NULL = pas d''objectif.';

-- Le groupe d'une voix, vu par elle ; null si elle n'est pas venue par un lien de groupe. Les
-- phrases sont comptées comme dans le suivi de l'équipe : chaque phrase une fois par personne, sans
-- les anciennes phrases d'essai.
create function acces.group_progress(p_invite_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'code', g.code, 'ouvert', g.closed_at is null, 'objectif', g.goal,
    'phrases', (
      select count(distinct (r.speaker_id, r.sentence_id))
      from public.invites i
      join public.speakers s on s.invite_id = i.id
      join public.recordings r on r.speaker_id = s.id and r.upload_status = 'recu'
      join public.sentences t on t.id = r.sentence_id and not t.is_test
      where i.group_link_id = g.id))
  from public.invites mine join public.group_links g on g.id = mine.group_link_id
  where mine.id = p_invite_id;
$$;
revoke execute on function acces.group_progress(uuid) from public, anon, authenticated;

-- (On repart de la version 20261222120000.) Nouveauté : le groupe.
create or replace function acces.end_step(v_speaker public.speakers, v_redo jsonb) returns jsonb
language sql volatile security definer set search_path = '' as $$
  select jsonb_build_object(
    'etape', 'fin', 'phrases', '[]'::jsonb, 'a_refaire', v_redo, 'serie', v_speaker.series,
    'total', acces.total_recorded(v_speaker.id), 'encore', acces.next_series(v_speaker),
    'groupe', acces.group_progress(v_speaker.invite_id));
$$;

-- -----------------------------------------------------------------------------
-- Espace équipe
-- -----------------------------------------------------------------------------

-- (On repart de la version 20261222120000.) L'objectif est facultatif : l'espace équipe déjà
-- ouvert dans un navigateur, qui ne l'envoie pas, continue de marcher.
drop function public.create_group_link(text, text, integer);
drop function acces.create_group_link(text, text, integer);

create function acces.create_group_link(p_label text, p_language text, p_quota integer, p_goal integer)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  v_bytes bytea;
  v_code text;
  v_link public.group_links;
begin
  if not (acces.has_role('recruteur') or acces.has_role('admin')) then
    perform acces.fail('acces_refuse');
  end if;
  perform acces.require_language(p_language);
  if btrim(coalesce(p_label, '')) = '' then
    perform acces.fail('libelle_obligatoire');
  elsif p_quota < 1 or p_quota > 5000 then
    perform acces.fail('quota_invalide');
  elsif p_goal < 1 or p_goal > 1000000 then
    perform acces.fail('objectif_invalide');
  end if;

  loop
    -- Octets aléatoires d'un UUID v4 (sauf les octets 6 et 8, en partie fixes).
    v_bytes := uuid_send(gen_random_uuid());
    select string_agg(substr(v_alphabet, 1 + get_byte(v_bytes, n) % length(v_alphabet), 1), '')
    into v_code from unnest(array[0, 1, 2, 3, 4, 5, 9]) as n;
    insert into public.group_links (code, language_code, recruiter_id, label, phrase_quota, goal)
    values (v_code, p_language, auth.uid(), btrim(p_label), p_quota, p_goal)
    on conflict (code) do nothing
    returning * into v_link;
    exit when v_link.id is not null; -- code déjà pris : on en tire un autre
  end loop;

  insert into public.audit_log (actor_id, actor_kind, action, target_type, target_id, details)
  values (auth.uid(), 'equipe', 'lien_groupe_cree', 'group_link', v_link.code,
          jsonb_build_object('langue', p_language, 'phrases', p_quota, 'objectif', p_goal));
  return jsonb_build_object('id', v_link.id, 'code', v_link.code);
end $$;

create function public.create_group_link(
  p_label text, p_language text, p_quota integer default null, p_goal integer default null
) returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select acces.create_group_link(p_label, p_language, p_quota, p_goal);
$$;

-- Fixer, changer ou enlever (null) l'objectif d'un lien qui existe déjà.
create function acces.set_group_goal(p_id uuid, p_goal integer) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_link public.group_links;
begin
  select * into v_link from public.group_links where id = p_id for update;
  if not found or not (acces.has_role('admin')
                       or (v_link.recruiter_id = auth.uid() and acces.has_role('recruteur'))) then
    perform acces.fail('acces_refuse');
  elsif p_goal < 1 or p_goal > 1000000 then
    perform acces.fail('objectif_invalide');
  elsif p_goal is not distinct from v_link.goal then
    return;
  end if;
  update public.group_links set goal = p_goal where id = p_id;
  insert into public.audit_log (actor_id, actor_kind, action, target_type, target_id, details)
  values (auth.uid(), 'equipe', 'objectif_groupe', 'group_link', v_link.code,
          jsonb_build_object('objectif', p_goal));
end $$;

create function public.set_group_goal(p_id uuid, p_goal integer default null) returns void
language sql volatile security invoker set search_path = '' as $$
  select acces.set_group_goal(p_id, p_goal);
$$;

-- (On repart de la version 20261222120000.) Nouveauté : l'objectif de chaque lien.
create or replace function acces.group_links_overview(p_language text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_admin boolean := acces.has_role('admin');
begin
  if not (v_admin or acces.has_role('recruteur')) then
    perform acces.fail('acces_refuse');
  end if;
  perform acces.require_language(p_language);
  return (
    with voix as (
      select s.id, i.group_link_id
      from public.invites i join public.speakers s on s.invite_id = i.id
      where i.language_code = p_language
        and (i.group_link_id is not null or i.recruiter_id is null)
    ),
    audios as (
      select v.id, count(distinct r.sentence_id) as phrases, max(r.received_at) as dernier
      from voix v
      join public.recordings r on r.speaker_id = v.id and r.upload_status = 'recu'
      join public.sentences t on t.id = r.sentence_id and not t.is_test
      group by v.id
    ),
    bilan as (
      select v.group_link_id, count(*) as inscrits, count(a.id) as actifs,
             coalesce(sum(a.phrases), 0) as phrases, max(a.dernier) as dernier
      from voix v left join audios a on a.id = v.id
      group by v.group_link_id
    )
    select jsonb_build_object(
      'serie_par_defaut',
        coalesce((public.get_setting(p_language, 'series_size'))::integer, 20),
      'liens', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', g.id, 'code', g.code, 'libelle', g.label, 'phrases_par_serie', g.phrase_quota,
            'objectif', g.goal,
            'recruteur', m.display_name, 'cree_le', g.created_at, 'ferme_le', g.closed_at,
            'inscrits', coalesce(b.inscrits, 0), 'actifs', coalesce(b.actifs, 0),
            'phrases', coalesce(b.phrases, 0), 'dernier_audio', b.dernier
          ) order by g.closed_at is not null, g.created_at desc)
        from public.group_links g
        join public.team_members m on m.user_id = g.recruiter_id
        left join bilan b on b.group_link_id = g.id
        where g.language_code = p_language and (v_admin or g.recruiter_id = auth.uid())), '[]'),
      'public', case when v_admin then coalesce((
        select jsonb_build_object('inscrits', b.inscrits, 'actifs', b.actifs,
                                  'phrases', b.phrases, 'dernier_audio', b.dernier)
        from bilan b where b.group_link_id is null),
        jsonb_build_object('inscrits', 0, 'actifs', 0, 'phrases', 0, 'dernier_audio', null)) end)
  );
end $$;

-- -----------------------------------------------------------------------------
-- Droits
-- -----------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'acces.create_group_link(text, text, integer, integer)',
    'public.create_group_link(text, text, integer, integer)',
    'acces.set_group_goal(uuid, integer)', 'public.set_group_goal(uuid, integer)'
  ]
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
