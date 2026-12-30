-- =============================================================================
-- Classement des voix, avec des surnoms.
--
--   1. Une personne peut choisir un SURNOM pour apparaître dans le classement. C'est elle qui le
--      décide : sans surnom, elle est comptée, mais affichée « Voix anonyme ». Son vrai nom (gardé
--      dans prive.identities) n'est jamais lu ici, sauf pour refuser qu'il serve de surnom : l'accord
--      promet qu'il reste privé.
--   2. On compte les phrases reçues et non rejetées, chacune une fois par personne. Une phrase
--      rejetée ne compte plus ; refaite, elle compte de nouveau. Enregistrer n'importe quoi ne fait
--      donc pas monter.
--   3. Deux périodes : la semaine (elle repart de zéro le lundi, à l'heure de Niamey : un nouveau
--      venu a sa chance) et depuis le début. Et le groupe, pour qui vient par un lien de groupe.
--   4. L'équipe peut masquer un surnom déplacé ; la personne en choisit un autre.
--
-- N'ajoute qu'une table et des fonctions : aucune donnée existante ne change.
-- Retour arrière : supabase/retours/20261230090000_classement.sql
-- =============================================================================

create table prive.nicknames (
  speaker_id uuid primary key references public.speakers(id) on delete cascade,
  language_code text not null references public.languages(code),
  -- Les lettres permises sont vérifiées par l'API ; ici, ce qui ne doit jamais passer : un numéro
  -- de téléphone, une adresse.
  nickname text not null check (
    nickname is nfc normalized and nickname = btrim(nickname)
    and char_length(nickname) between 2 and 20
    and nickname !~ '[@/\\<>_#:]' and nickname !~ '[0-9].*[0-9].*[0-9].*[0-9]'
  ),
  hidden_at timestamptz,
  hidden_by uuid references public.team_members(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index nicknames_unique_idx on prive.nicknames (language_code, lower(nickname));
create trigger nicknames_updated_at before update on prive.nicknames
  for each row execute function public.set_updated_at();
alter table prive.nicknames enable row level security;
comment on table prive.nicknames is
  'Surnoms choisis pour le classement (jamais le vrai nom). Lus par les fonctions seulement.';

-- Début de la semaine en cours, à Niamey.
create function acces.week_start() returns timestamptz
language sql stable set search_path = '' as $$
  select date_trunc('week', now() at time zone 'Africa/Niamey') at time zone 'Africa/Niamey';
$$;

-- Phrases qui comptent, par voix. Pas de voix principale (elle a ses séances), ni de personne qui
-- a demandé à se retirer ou dont le lien a été retiré.
create function acces.ranking_scores(p_language text)
returns table (speaker_id uuid, group_link_id uuid, semaine integer, total integer)
language sql stable security definer set search_path = '' as $$
  select s.id, i.group_link_id,
         (count(*) filter (where p.le >= acces.week_start()))::integer, count(*)::integer
  from public.speakers s
  join public.invites i on i.id = s.invite_id and i.revoked_at is null
  join (
    -- La première prise encore bonne donne sa date à la phrase : la refaire ne la recompte pas.
    select r.speaker_id, r.sentence_id, min(r.received_at) as le
    from public.recordings r
    join public.sentences t on t.id = r.sentence_id and not t.is_test
    where t.language_code = p_language and r.upload_status = 'recu' and r.qc_status <> 'rejete'
    group by r.speaker_id, r.sentence_id
  ) p on p.speaker_id = s.id
  where s.language_code = p_language and not s.is_principal and not s.is_exam
    and not exists (select 1 from public.withdrawal_requests w where w.speaker_id = s.id)
  group by s.id, i.group_link_id;
$$;

-- -----------------------------------------------------------------------------
-- Appli des voix (fonctions réservées à l'API)
-- -----------------------------------------------------------------------------

-- Le classement vu par une voix. Rien n'y permet de reconnaître quelqu'un d'autre : ni numéro de
-- voix, ni identifiant, seulement le surnom choisi.
--   tableaux.semaine.tous   = {participants, premiers: [{rang, surnom, phrases, moi}], moi}
--   tableaux.semaine.groupe : absent si la voix n'est pas venue par un lien de groupe.
--   moi = {rang, phrases, manque, devant} ; null si elle n'a rien enregistré sur la période.
--   manque : phrases à enregistrer pour passer devant la personne juste au-dessus.
create function public.voice_ranking(p_token_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_speaker public.speakers := public.voice_ready_speaker(p_token_hash);
  v_group uuid;
  v_nickname prive.nicknames;
  v_boards jsonb;
begin
  select group_link_id into v_group from public.invites where id = v_speaker.invite_id;
  select * into v_nickname from prive.nicknames where speaker_id = v_speaker.id;

  with scores as materialized (
    select c.*, n.nickname from acces.ranking_scores(v_speaker.language_code) c
    left join prive.nicknames n on n.speaker_id = c.speaker_id and n.hidden_at is null
  ),
  lignes as (
    select x.periode, x.portee, s.speaker_id, s.nickname,
           case x.periode when 'semaine' then s.semaine else s.total end as phrases
    from scores s
    cross join (values ('semaine', 'tous'), ('semaine', 'groupe'),
                       ('total', 'tous'), ('total', 'groupe')) x (periode, portee)
    where x.portee = 'tous' or s.group_link_id = v_group
  ),
  places as (
    select l.*, l.speaker_id = v_speaker.id as moi,
           rank() over w as rang,
           -- À égalité : la personne qui regarde d'abord, puis ceux qui ont un surnom.
           row_number() over (partition by l.periode, l.portee
             order by l.phrases desc, (l.speaker_id = v_speaker.id) desc, l.nickname is null,
                      lower(l.nickname), l.speaker_id) as ordre
    from lignes l where l.phrases > 0
    window w as (partition by l.periode, l.portee order by l.phrases desc)
  ),
  tableaux as (
    select p.periode, p.portee, jsonb_build_object(
        'participants', count(*),
        'premiers', coalesce(jsonb_agg(jsonb_build_object(
            'rang', p.rang, 'surnom', p.nickname, 'phrases', p.phrases, 'moi', p.moi
          ) order by p.ordre) filter (where p.ordre <= 10), '[]'),
        'moi', (
          select jsonb_build_object('rang', m.rang, 'phrases', m.phrases,
                                    'manque', d.phrases - m.phrases + 1, 'devant', d.nickname)
          from places m
          left join lateral (
            select a.phrases, a.nickname from places a
            where a.periode = m.periode and a.portee = m.portee and a.phrases > m.phrases
            order by a.phrases, a.ordre limit 1
          ) d on true
          where m.periode = p.periode and m.portee = p.portee and m.moi)
      ) as tableau
    from places p group by p.periode, p.portee
  )
  select jsonb_object_agg(x.periode, x.tableaux) into v_boards
  from (
    select v.periode, jsonb_object_agg(v.portee, coalesce(t.tableau,
             jsonb_build_object('participants', 0, 'premiers', '[]'::jsonb, 'moi', null)))
             as tableaux
    from (values ('semaine', 'tous'), ('semaine', 'groupe'),
                 ('total', 'tous'), ('total', 'groupe')) v (periode, portee)
    left join tableaux t using (periode, portee)
    where v.portee = 'tous' or v_group is not null
    group by v.periode
  ) x;

  return jsonb_build_object(
    'surnom', v_nickname.nickname, 'masque', v_nickname.hidden_at is not null,
    'tableaux', v_boards);
end $$;

-- Choisir, changer ou enlever (vide) son surnom.
create function public.voice_set_nickname(p_token_hash text, p_nickname text) returns void
language plpgsql volatile security definer set search_path = '' as $$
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
end $$;

-- -----------------------------------------------------------------------------
-- Espace équipe : ceux qui invitent, et les admins
-- -----------------------------------------------------------------------------

-- Les cinquante premières voix de la semaine et depuis le début. Le numéro d'une voix ne se voit que
-- si on l'a invitée (ou admin) : un surnom à côté d'un numéro peut dire qui parle.
create function acces.ranking_overview(p_language text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_admin boolean := acces.has_role('admin');
begin
  if not (v_admin or acces.has_role('recruteur')) then
    perform acces.fail('acces_refuse');
  end if;
  perform acces.require_language(p_language);
  return (
    with places as (
      select c.speaker_id, c.semaine, c.total, n.nickname, n.hidden_at,
             case when v_admin or i.recruiter_id = auth.uid() then s.number end as numero,
             case when v_admin or i.recruiter_id = auth.uid() then g.label end as groupe,
             row_number() over (order by c.semaine desc, c.total desc, s.number) as ordre_semaine,
             row_number() over (order by c.total desc, s.number) as ordre_total
      from acces.ranking_scores(p_language) c
      join public.speakers s on s.id = c.speaker_id
      join public.invites i on i.id = s.invite_id
      left join public.group_links g on g.id = i.group_link_id
      left join prive.nicknames n on n.speaker_id = c.speaker_id
    )
    select jsonb_build_object(
      'participants', count(*),
      'surnoms', count(nickname) filter (where hidden_at is null),
      'lignes', coalesce(jsonb_agg(jsonb_build_object(
          'id', speaker_id, 'numero', numero, 'groupe', groupe, 'surnom', nickname,
          'masque', hidden_at is not null, 'semaine', semaine, 'total', total
        ) order by ordre_total) filter (where ordre_semaine <= 50 or ordre_total <= 50), '[]'))
    from places
  );
end $$;

create function public.ranking_overview(p_language text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select acces.ranking_overview(p_language);
$$;

create function acces.set_nickname_hidden(p_speaker_id uuid, p_hidden boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_nickname prive.nicknames;
begin
  if not (acces.has_role('admin') or acces.has_role('recruteur')) then
    perform acces.fail('acces_refuse');
  end if;
  select * into v_nickname from prive.nicknames where speaker_id = p_speaker_id for update;
  if not found then
    perform acces.fail('voix_inconnue');
  end if;
  perform acces.require_language(v_nickname.language_code);
  if (v_nickname.hidden_at is not null) = p_hidden then
    return;
  end if;
  update prive.nicknames
  set hidden_at = case when p_hidden then now() end,
      hidden_by = case when p_hidden then auth.uid() end
  where speaker_id = p_speaker_id;
  insert into public.audit_log (actor_id, actor_kind, action, target_type, target_id)
  values (auth.uid(), 'equipe', case when p_hidden then 'surnom_masque' else 'surnom_remis' end,
          'speaker', p_speaker_id::text);
end $$;

create function public.set_nickname_hidden(p_speaker_id uuid, p_hidden boolean) returns void
language sql volatile security invoker set search_path = '' as $$
  select acces.set_nickname_hidden(p_speaker_id, p_hidden);
$$;

-- -----------------------------------------------------------------------------
-- Droits
-- -----------------------------------------------------------------------------

do $$
declare
  f text;
begin
  revoke all on table prive.nicknames from public, anon, authenticated;
  foreach f in array array['acces.week_start()', 'acces.ranking_scores(text)']
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.voice_ranking(text)', 'public.voice_set_nickname(text, text)']
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array[
    'acces.ranking_overview(text)', 'public.ranking_overview(text)',
    'acces.set_nickname_hidden(uuid, boolean)', 'public.set_nickname_hidden(uuid, boolean)'
  ]
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
