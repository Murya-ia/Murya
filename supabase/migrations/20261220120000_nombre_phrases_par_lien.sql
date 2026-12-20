-- Nombre de phrases défini par lien d'invitation (spec §5.3 / §7).
-- Jusqu'ici, chaque voix recevait un lot de taille fixe (réglage global `batch_size`, 150).
-- Désormais, le recruteur peut fixer ce nombre au moment de créer le lien : chaque personne
-- enregistre exactement ce nombre de phrases du lot (en plus des 5 phrases du test).
-- Un lien sans quota (NULL) garde le comportement global.

-- 1) Colonne quota sur l'invitation.
alter table public.invites
  add column phrase_quota integer
  check (phrase_quota is null or (phrase_quota >= 1 and phrase_quota <= 5000));

comment on column public.invites.phrase_quota is
  'Nombre de phrases du lot pour cette invitation ; NULL = réglage global batch_size.';

-- Autoriser l'écriture de la colonne (cohérent avec les grants d'insert existants sur invites).
grant insert (token_hash, language_code, recruiter_id, label, expires_at, phrase_quota)
  on public.invites to authenticated;

-- 2) create_invite : nouveau paramètre p_quota (optionnel). On remplace la version à 2 arguments ;
--    un appel à 2 arguments continue de fonctionner (p_quota prend sa valeur par défaut NULL).
drop function public.create_invite(text, text);

create function public.create_invite(p_label text, p_language text default 'dje',
                                     p_quota integer default null)
returns table (invite_id uuid, token text, expires_at timestamptz)
language plpgsql volatile security invoker set search_path = '' as $$
declare
  v_token text;
  v_days integer := coalesce((public.get_setting(p_language, 'invite_validity_days'))::integer, 90);
begin
  perform acces.require_language(p_language);
  if btrim(coalesce(p_label, '')) = '' then
    raise exception 'libelle_obligatoire';
  end if;
  if p_quota is not null and (p_quota < 1 or p_quota > 5000) then
    raise exception 'quota_invalide';
  end if;
  -- 32 octets aléatoires (deux UUID v4 tirés par le générateur sûr de Postgres), en base64 « URL ».
  v_token := rtrim(translate(encode(
    uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=');
  return query
    insert into public.invites (token_hash, language_code, recruiter_id, label, expires_at, phrase_quota)
    values (sha256(convert_to(v_token, 'UTF8')), p_language, auth.uid(), btrim(p_label),
            now() + make_interval(days => v_days), p_quota)
    returning invites.id, v_token, invites.expires_at;
end $$;

revoke execute on function public.create_invite(text, text, integer) from public, anon;
grant execute on function public.create_invite(text, text, integer) to authenticated;

-- 3) assign_batch : le lot utilise le quota du lien s'il est défini, sinon le réglage global.
--    (On repart de la version 20261101100000, qui gère le mode répétition.)
create or replace function public.assign_batch(p_speaker_id uuid) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_speaker public.speakers;
  v_size integer;
  v_count integer;
begin
  select * into v_speaker from public.speakers where id = p_speaker_id;
  -- Quota du lien de la voix en priorité, puis le réglage global, puis 150.
  v_size := coalesce(
    (select i.phrase_quota from public.invites i where i.id = v_speaker.invite_id),
    (public.get_setting(v_speaker.language_code, 'batch_size'))::integer,
    150);

  with chosen as (
    select s.id
    from public.sentences s
    where s.language_code = v_speaker.language_code
      and s.active
      and not s.is_test
      and not exists (
        select 1 from public.assignments a where a.speaker_id = p_speaker_id and a.sentence_id = s.id
      )
      and (not v_speaker.assisted_reading or acces.model_recording(s.id, p_speaker_id) is not null)
    order by s.validated_reads + s.pending_reads, random()
    limit v_size
    for update of s skip locked
  ),
  counted as (
    update public.sentences s set pending_reads = s.pending_reads + 1
    from chosen where s.id = chosen.id
    returning s.id
  )
  insert into public.assignments (speaker_id, sentence_id, position)
  select p_speaker_id, id, row_number() over (order by random()) from counted;

  get diagnostics v_count = row_count;
  return v_count;
end $$;
