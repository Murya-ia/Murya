-- =============================================================================
-- Accès ouvert : des milliers de bénévoles peuvent participer sans qu'on leur prépare un lien
-- chacun, et sans créer de compte.
--
--   1. Liens de groupe : un seul lien court (/g/<code>) par groupe WhatsApp, classe ou
--      association. Chaque personne qui l'ouvre reçoit sa propre participation (son jeton).
--      Les liens personnels restent, avec leur nombre de phrases (voix principale, personne
--      qui ne lit pas).
--   2. Séries : on enregistre une petite série (réglage `series_size`, 20 phrases, ou le nombre
--      choisi sur le lien de groupe), puis « Encore 20 » si on veut continuer.
--   3. Plafond : une phrase qui a déjà ses voix (réglage `target_reads`, 3) n'est plus donnée.
--      Un audio rejeté, une phrase sautée ou abandonnée libèrent leur place.
--   4. Espace équipe : suivi des liens de groupe et liste des voix page par page.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Schéma
-- -----------------------------------------------------------------------------

-- Lien de groupe. Le code est en clair : ce n'est pas un secret, il ne donne accès à rien
-- d'autre qu'à une nouvelle participation. Alphabet sans caractères qu'on confond (0/o, 1/l/i).
create table public.group_links (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-hjkmnp-z2-9]{7}$'),
  language_code text not null references public.languages(code),
  recruiter_id uuid not null references public.team_members(user_id),
  -- Nom interne (« Classe de Niamey »), visible seulement par le recruteur et les admins.
  label text not null check (btrim(label) <> ''),
  phrase_quota integer check (phrase_quota >= 1 and phrase_quota <= 5000),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index group_links_recruiter_idx on public.group_links (recruiter_id);
comment on column public.group_links.phrase_quota is
  'Nombre de phrases par série pour ce lien ; NULL = réglage series_size.';

alter table public.group_links enable row level security;
create policy own_or_admin_read on public.group_links for select to authenticated
  using (
    (select acces.has_role('admin'))
    or (recruiter_id = (select auth.uid()) and (select acces.is_team_member()))
  );
-- Lecture seule : on crée et on ferme un lien par les fonctions plus bas.
grant select on public.group_links to authenticated;
grant all on public.group_links to service_role;

alter table public.invites
  add column group_link_id uuid references public.group_links(id);
create index invites_group_link_idx on public.invites (group_link_id)
  where group_link_id is not null;

-- Série en cours de la voix, et série dans laquelle chaque phrase a été donnée.
alter table public.speakers add column series integer not null default 1 check (series >= 1);
alter table public.assignments add column series integer not null default 1 check (series >= 1);

insert into public.settings (scope, key, value, description) values
  ('*', 'series_size', '20',
   'Nombre de phrases par série (inscription libre, lien de groupe sans nombre, « Encore »)');

-- Voix sans recruteur (inscription libre) : `<>` avec NULL ne donnait rien, donc seuls les
-- admins pouvaient les écouter. Tous les vérificateurs de la langue le peuvent, comme prévu.
drop policy team_read_not_own_recruits on public.recordings;
create policy team_read_not_own_recruits on public.recordings for select to authenticated
  using (
    (select acces.has_role('admin'))
    or (
      (select acces.is_reviewer())
      and speaker_id in (
        select s.id from public.speakers s
        where s.language_code = any((select acces.my_languages())::text[])
          and s.recruiter_id is distinct from (select auth.uid())
      )
    )
    or (
      (select acces.has_role('recruteur'))
      and speaker_id in (select id from public.speakers where recruiter_id = (select auth.uid()))
      and sentence_id in (select id from public.sentences where is_test)
    )
  );

-- -----------------------------------------------------------------------------
-- 2. Places prises sur une phrase
--
--    validated_reads : audios acceptés ; pending_reads : places prises par une voix qui doit
--    encore dire la phrase, ou dont l'audio attend une décision. Le total ne dépasse pas
--    `target_reads` quand on donne une phrase.
-- -----------------------------------------------------------------------------

-- 1 si cette voix prend une place « en attente » sur cette phrase, sinon 0.
create function acces.pending_place(p_speaker_id uuid, p_sentence_id bigint) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer
  from public.assignments a
  where a.speaker_id = p_speaker_id and a.sentence_id = p_sentence_id
    and not exists (
      select 1 from public.recordings r
      where r.speaker_id = a.speaker_id and r.sentence_id = a.sentence_id
        and r.qc_status in ('valide', 'corrige'))
    and (a.status = 'attribuee' or (a.status = 'enregistree' and exists (
      select 1 from public.recordings r
      where r.speaker_id = a.speaker_id and r.sentence_id = a.sentence_id
        and r.upload_status = 'recu' and r.qc_status in ('a_verifier', 'doute'))));
$$;

-- Phrases qu'une voix peut recevoir (p_speaker_id null : une personne qui arrive). Une phrase
-- que la voix a laissée expirer peut lui être redonnée ; une phrase sautée, jamais.
create function acces.available_sentences(p_language text, p_speaker_id uuid)
returns table (sentence_id bigint)
language sql stable security definer set search_path = '' as $$
  select s.id
  from public.sentences s
  left join public.speakers v on v.id = p_speaker_id
  where s.language_code = p_language and s.active and not s.is_test
    and s.validated_reads + s.pending_reads
        < (select coalesce((public.get_setting(p_language, 'target_reads'))::integer, 3))
    and not exists (
      select 1 from public.assignments a
      where a.speaker_id = p_speaker_id and a.sentence_id = s.id and a.status <> 'expiree')
    -- Mode « écouter puis répéter » : seulement des phrases qui ont un audio modèle.
    and (not coalesce(v.assisted_reading, false)
         or acces.model_recording(s.id, p_speaker_id) is not null);
$$;

-- Nombre de phrases disponibles, compté jusqu'à p_max. S'il en manque, on reprend d'abord
-- celles que d'autres voix ont laissées trop longtemps, sans attendre le passage de la nuit.
create function acces.count_available(p_language text, p_speaker_id uuid, p_max integer)
returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from (select 1 from acces.available_sentences(p_language, p_speaker_id) limit p_max) x;
  if v_count < p_max and public.expire_assignments() > 0 then
    select count(*) into v_count
    from (select 1 from acces.available_sentences(p_language, p_speaker_id) limit p_max) x;
  end if;
  return v_count;
end $$;

-- Taille d'une série. Lien personnel : le nombre du lien (ou `batch_size`) pour la première
-- série, puis 20. Inscription libre et lien de groupe : 20, ou le nombre du lien de groupe.
create function acces.series_size(v_speaker public.speakers, p_series integer) returns integer
language sql stable security definer set search_path = '' as $$
  select case
    when v_speaker.recruiter_id is null or i.group_link_id is not null then
      coalesce(i.phrase_quota,
               (public.get_setting(v_speaker.language_code, 'series_size'))::integer, 20)
    when p_series = 1 then
      coalesce(i.phrase_quota,
               (public.get_setting(v_speaker.language_code, 'batch_size'))::integer, 150)
    else coalesce((public.get_setting(v_speaker.language_code, 'series_size'))::integer, 20)
  end
  from (select 1) une_ligne
  left join public.invites i on i.id = v_speaker.invite_id;
$$;

-- Complète la série en cours d'une voix : sa taille, moins les phrases déjà données et pas
-- expirées. Une voix qui revient après l'expiration reçoit donc de quoi finir sa série.
-- Les phrases les moins lues d'abord ; `skip locked` : si 200 voix demandent en même temps,
-- chacune prend des phrases différentes au lieu d'attendre les autres.
create or replace function public.assign_batch(p_speaker_id uuid) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_speaker public.speakers;
  v_size integer;
  v_target integer;
  v_given integer;
  v_last integer;
  v_count integer;
begin
  -- Verrou : un double appel (deux onglets, double appui) ne donne pas la série deux fois.
  select * into v_speaker from public.speakers where id = p_speaker_id for update;
  v_size := acces.series_size(v_speaker, v_speaker.series);
  select count(*) into v_given from public.assignments
  where speaker_id = p_speaker_id and series = v_speaker.series and status <> 'expiree';
  if v_given >= v_size then
    return 0;
  end if;

  -- S'il manque des phrases, celles laissées trop longtemps redeviennent libres, y compris
  -- celles de cette voix : on compte donc après.
  perform acces.count_available(v_speaker.language_code, p_speaker_id, v_size - v_given);
  select count(*) filter (where status <> 'expiree'), coalesce(max(position), 0)
  into v_given, v_last
  from public.assignments where speaker_id = p_speaker_id and series = v_speaker.series;

  v_target := coalesce((public.get_setting(v_speaker.language_code, 'target_reads'))::integer, 3);
  with chosen as (
    select s.id
    from public.sentences s
    join acces.available_sentences(v_speaker.language_code, p_speaker_id) d on d.sentence_id = s.id
    -- Revérifié ici : la ligne a pu changer juste avant d'être verrouillée.
    where s.validated_reads + s.pending_reads < v_target
    order by s.validated_reads + s.pending_reads, random()
    limit v_size - v_given
    for update of s skip locked
  ),
  counted as (
    update public.sentences s set pending_reads = s.pending_reads + 1
    from chosen where s.id = chosen.id
    returning s.id
  )
  insert into public.assignments (speaker_id, sentence_id, position, series)
  select p_speaker_id, id, v_last + row_number() over (order by random()), v_speaker.series
  from counted
  on conflict (speaker_id, sentence_id) do update set
    status = 'attribuee', position = excluded.position, series = excluded.series,
    assigned_at = now();

  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- -----------------------------------------------------------------------------
-- 3. Parcours des voix
-- -----------------------------------------------------------------------------

-- Test terminé : chaque phrase de test active a une prise reçue depuis le dernier avis de
-- l'équipe. Vrai aussi pour une langue sans phrase de test : il n'y a rien à tester.
create function acces.test_done(v_speaker public.speakers) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.sentences s
    where s.language_code = v_speaker.language_code and s.is_test and s.active
      and not exists (
        select 1 from public.recordings r
        where r.speaker_id = v_speaker.id and r.sentence_id = s.id and r.upload_status = 'recu'
          and r.created_at > coalesce(v_speaker.test_reviewed_at, '-infinity')));
$$;

-- Collecte bénévole : une voix ordinaire passe du test à ses phrases sans attendre personne.
create function acces.open_collection(p_speaker_id uuid) returns public.speakers
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_speaker public.speakers;
begin
  update public.speakers
  set status = 'active', test_submitted_at = now(), test_reviewed_at = now()
  where id = p_speaker_id
  returning * into v_speaker;
  insert into public.audit_log (actor_kind, action, target_type, target_id)
  values ('voix', 'test_valide_auto', 'speaker', p_speaker_id::text);
  return v_speaker;
end $$;

-- Phrases dites par la voix, chacune comptée une fois (test compris).
create function acces.total_recorded(p_speaker_id uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(distinct sentence_id)::integer from public.recordings
  where speaker_id = p_speaker_id and upload_status = 'recu';
$$;

-- Nombre de phrases que donnerait « Encore » (0 : toutes les phrases ont assez de voix).
create function acces.next_series(v_speaker public.speakers) returns integer
language sql volatile security definer set search_path = '' as $$
  select case when v_speaker.is_principal then 0
    else acces.count_available(v_speaker.language_code, v_speaker.id,
                               acces.series_size(v_speaker, v_speaker.series + 1)) end;
$$;

-- Étape « fin » : la même pour une série finie et quand il n'y a plus rien à donner
-- (`encore` = 0). Une appli restée en cache affiche son écran de fin habituel.
create function acces.end_step(v_speaker public.speakers, v_redo jsonb) returns jsonb
language sql volatile security definer set search_path = '' as $$
  select jsonb_build_object(
    'etape', 'fin', 'phrases', '[]'::jsonb, 'a_refaire', v_redo, 'serie', v_speaker.series,
    'total', acces.total_recorded(v_speaker.id), 'encore', acces.next_series(v_speaker));
$$;

-- Inscription libre, ou par un lien de groupe : la langue, le recruteur et le nombre de phrases
-- viennent alors du lien. Renvoie le jeton EN CLAIR, une seule fois (seule son empreinte est
-- gardée). L'ancienne signature est supprimée : l'API ne saurait pas laquelle appeler.
drop function public.voice_self_register(text);

create function public.voice_self_register(p_language text default 'dje',
                                           p_group_code text default null)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_code text := lower(btrim(coalesce(p_group_code, '')));
  v_link public.group_links;
  v_language text := p_language;
  v_token text;
  v_days integer;
begin
  if v_code <> '' then
    select * into v_link from public.group_links where code = v_code;
    if not found then
      raise exception 'groupe_inconnu';
    elsif v_link.closed_at is not null then
      raise exception 'groupe_ferme';
    end if;
    v_language := v_link.language_code;
  end if;
  if not exists (select 1 from public.languages where code = v_language and active) then
    raise exception 'langue_inconnue';
  end if;
  -- Rien à lire : on le dit tout de suite, plutôt qu'après l'accord, la fiche et le test.
  if acces.count_available(v_language, null, 1) = 0 then
    raise exception 'plus_de_phrases';
  end if;

  v_days := coalesce((public.get_setting(v_language, 'invite_validity_days'))::integer, 90);
  -- 32 octets aléatoires (deux UUID v4 du générateur sûr de Postgres), en base64 « URL ».
  v_token := rtrim(translate(encode(
    uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=');
  insert into public.invites (token_hash, language_code, recruiter_id, label, phrase_quota,
                              group_link_id, expires_at)
  values (sha256(convert_to(v_token, 'UTF8')), v_language, v_link.recruiter_id,
          coalesce(v_link.label, 'Auto-inscription'), v_link.phrase_quota, v_link.id,
          now() + make_interval(days => v_days));
  return jsonb_build_object('jeton', v_token);
end $$;

-- Phrases à enregistrer. (On repart de la version 20261219130000.) Nouveautés : seulement la
-- série en cours, complétée si des phrases ont expiré ; langue sans phrase de test ; rien à
-- donner = étape « fin » ; validité du lien prolongée à chaque visite.
create or replace function public.voice_sentences(p_token_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_speaker public.speakers := public.voice_ready_speaker(p_token_hash);
  v_days integer := coalesce(
    (public.get_setting(v_speaker.language_code, 'invite_validity_days'))::integer, 90);
  v_redo jsonb;
begin
  -- « Garder ma place » : sans lien personnel préparé par un recruteur, la validité repart à
  -- chaque visite (une écriture par jour au plus).
  update public.invites set expires_at = now() + make_interval(days => v_days)
  where id = v_speaker.invite_id and (recruiter_id is null or group_link_id is not null)
    and expires_at < now() + make_interval(days => v_days - 1);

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

  -- Voix ordinaire qui n'a plus rien à tester : langue sans phrase de test, ou test envoyé
  -- avant la suppression de l'attente (20261220130000). Elle continue sans attendre personne.
  if not v_speaker.is_principal and (
    v_speaker.status = 'test_en_attente'
    or (v_speaker.status in ('inscrite', 'test_a_refaire') and acces.test_done(v_speaker))
  ) then
    v_speaker := acces.open_collection(v_speaker.id);
  end if;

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
    return acces.end_step(v_speaker, v_redo);
  end if;

  if v_speaker.is_principal then
    return acces.principal_sentences(v_speaker, v_redo);
  end if;

  perform public.assign_batch(v_speaker.id);
  if not exists (
    select 1 from public.assignments where speaker_id = v_speaker.id and status = 'attribuee'
  ) then
    -- Mode répétition : aucune phrase n'a encore d'audio modèle à faire écouter.
    if v_speaker.assisted_reading
      and not exists (select 1 from public.assignments
                      where speaker_id = v_speaker.id and status <> 'expiree')
      and acces.count_available(v_speaker.language_code, null, 1) > 0
    then
      return jsonb_build_object('etape', 'sans_modele', 'phrases', '[]'::jsonb, 'a_refaire', v_redo);
    end if;
    -- Plus rien à enregistrer : toutes les phrases ont assez de voix.
    update public.speakers set status = 'terminee', completed_at = now() where id = v_speaker.id;
    return acces.end_step(v_speaker, v_redo);
  end if;

  return jsonb_build_object(
    'etape', 'lot', 'a_refaire', v_redo, 'serie', v_speaker.series,
    'total', acces.total_recorded(v_speaker.id), 'encore', acces.next_series(v_speaker),
    'phrases', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', s.id, 'code', s.code, 'texte', s.text, 'version', s.version,
          'mode', s.collection_mode,
          'enregistree', a.status = 'enregistree', 'sautee', a.status = 'sautee'
        ) order by a.position), '[]')
      from public.assignments a join public.sentences s on s.id = a.sentence_id
      where a.speaker_id = v_speaker.id and a.series = v_speaker.series
        and a.status <> 'expiree'));
end $$;

-- « Encore 20 phrases » : ouvre la série suivante. Sans effet si la série en cours n'est pas
-- finie (double appui) ou s'il n'y a plus rien à donner. Pas pour la voix principale, qui a ses
-- séances. Même réponse que `voice_sentences`.
create function public.voice_more(p_token_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_speaker public.speakers := public.voice_ready_speaker(p_token_hash, true);
begin
  if v_speaker.status = 'terminee' and not v_speaker.is_principal
    and acces.count_available(v_speaker.language_code, v_speaker.id, 1) > 0
  then
    update public.speakers set
      status = 'active',
      completed_at = null,
      -- Série restée vide (il n'y avait rien à donner) : on la remplit, on n'en saute pas une.
      series = series + case when exists (
        select 1 from public.assignments a
        where a.speaker_id = v_speaker.id and a.series = v_speaker.series
          and a.status <> 'expiree') then 1 else 0 end
    where id = v_speaker.id;
  end if;
  return public.voice_sentences(p_token_hash);
end $$;

-- Confirmation d'un envoi. (On repart de la version 20261220130000.) Nouveauté : une phrase
-- refaite après un rejet, ou envoyée après avoir expiré, reprend sa place.
create or replace function public.voice_confirm_upload(
  p_token_hash text,
  p_recording_id uuid,
  p_size_bytes integer,
  p_duration_ms integer,
  p_sample_rate integer,
  p_client_metrics jsonb default null,
  p_mic_settings jsonb default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_speaker public.speakers := public.voice_ready_speaker(p_token_hash, true);
  v_recording public.recordings;
  v_status text := v_speaker.status;
  v_place integer;
begin
  select * into v_recording from public.recordings where id = p_recording_id for update;
  if not found or v_recording.speaker_id <> v_speaker.id then
    raise exception 'enregistrement_inconnu';
  end if;
  if v_recording.upload_status = 'recu' then
    return jsonb_build_object('statut_voix', v_status, 'deja_recu', true);
  end if;

  v_place := acces.pending_place(v_speaker.id, v_recording.sentence_id);
  update public.recordings set
    upload_status = 'recu', received_at = now(), size_bytes = p_size_bytes,
    duration_ms = p_duration_ms, sample_rate = p_sample_rate,
    client_metrics = p_client_metrics, mic_settings = p_mic_settings
  where id = p_recording_id;
  update public.assignments set status = 'enregistree'
  where speaker_id = v_speaker.id and sentence_id = v_recording.sentence_id and status <> 'enregistree';
  if v_place = 0 and acces.pending_place(v_speaker.id, v_recording.sentence_id) = 1 then
    update public.sentences set pending_reads = pending_reads + 1
    where id = v_recording.sentence_id;
  end if;
  insert into public.jobs (kind, payload)
  values ('verifier_audio', jsonb_build_object('recording_id', p_recording_id));

  if v_status in ('inscrite', 'test_a_refaire') and acces.test_done(v_speaker) then
    if v_speaker.is_principal then
      -- Voix principale : l'équipe vérifie le test avant d'ouvrir la collecte.
      v_status := 'test_en_attente';
      update public.speakers set status = v_status, test_submitted_at = now() where id = v_speaker.id;
      insert into public.audit_log (actor_kind, action, target_type, target_id)
      values ('voix', 'test_envoye', 'speaker', v_speaker.id::text);
    else
      v_status := (acces.open_collection(v_speaker.id)).status;
    end if;
  elsif v_status = 'active' and v_speaker.is_principal then
    -- Séance terminée : elle attend la vérification de l'équipe.
    update public.principal_sessions p set status = 'a_verifier', completed_at = now()
    where p.speaker_id = v_speaker.id and p.status = 'en_cours'
      and not exists (select 1 from public.assignments a
                      where a.session_id = p.id and a.status = 'attribuee');
  -- Série terminée : plus aucune phrase attribuée à enregistrer.
  elsif v_status = 'active' and not exists (
    select 1 from public.assignments where speaker_id = v_speaker.id and status = 'attribuee'
  ) then
    v_status := 'terminee';
    update public.speakers set status = v_status, completed_at = now() where id = v_speaker.id;
  end if;

  update public.speakers set last_seen_at = now() where id = v_speaker.id;
  return jsonb_build_object('statut_voix', v_status, 'deja_recu', false);
end $$;

-- -----------------------------------------------------------------------------
-- 4. Vérification et retrait : les places suivent la même règle
-- -----------------------------------------------------------------------------

-- (On repart de la version 20261219130000.) Nouveauté : un rejet rend la place.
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
  v_accepted integer := case when p_decision in ('valide', 'corrige') then 1 else 0 end;
  v_freed integer;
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

-- (On repart de la version 20261030090000.)
create or replace function acces.erase_speaker(v_speaker public.speakers) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  -- Compteurs de lectures (spec §7) : on enlève ce que cette voix y avait ajouté.
  update public.sentences t set validated_reads = greatest(t.validated_reads - x.n, 0)
  from (select sentence_id, count(*)::integer as n from public.recordings
        where speaker_id = v_speaker.id and qc_status in ('valide', 'corrige')
        group by sentence_id) x
  where t.id = x.sentence_id;
  update public.sentences t set pending_reads = greatest(t.pending_reads - 1, 0)
  from public.assignments a
  where a.speaker_id = v_speaker.id and t.id = a.sentence_id
    and acces.pending_place(a.speaker_id, a.sentence_id) = 1;

  delete from public.speakers where id = v_speaker.id;
  delete from public.invites where id = v_speaker.invite_id;
end $$;

-- Remise à niveau des compteurs, une fois, avec la nouvelle règle : jusqu'ici, un audio rejeté
-- gardait sa place pour toujours.
update public.sentences t set validated_reads = x.validated, pending_reads = x.pending
from (
  select s.id, coalesce(v.n, 0) as validated, coalesce(p.n, 0) as pending
  from public.sentences s
  left join (select sentence_id, count(*)::integer as n from public.recordings
             where qc_status in ('valide', 'corrige') group by sentence_id) v on v.sentence_id = s.id
  left join (select sentence_id, sum(acces.pending_place(speaker_id, sentence_id))::integer as n
             from public.assignments group by sentence_id) p on p.sentence_id = s.id
) x
where t.id = x.id
  and (t.validated_reads, t.pending_reads) is distinct from (x.validated, x.pending);

-- -----------------------------------------------------------------------------
-- 5. Espace équipe
-- -----------------------------------------------------------------------------

-- Crée un lien de groupe. Le code est tiré au hasard, jamais du libellé (qui est interne).
create function acces.create_group_link(p_label text, p_language text, p_quota integer)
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
  end if;

  loop
    -- Octets aléatoires d'un UUID v4 (sauf les octets 6 et 8, en partie fixes).
    v_bytes := uuid_send(gen_random_uuid());
    select string_agg(substr(v_alphabet, 1 + get_byte(v_bytes, n) % length(v_alphabet), 1), '')
    into v_code from unnest(array[0, 1, 2, 3, 4, 5, 9]) as n;
    insert into public.group_links (code, language_code, recruiter_id, label, phrase_quota)
    values (v_code, p_language, auth.uid(), btrim(p_label), p_quota)
    on conflict (code) do nothing
    returning * into v_link;
    exit when v_link.id is not null; -- code déjà pris : on en tire un autre
  end loop;

  insert into public.audit_log (actor_id, actor_kind, action, target_type, target_id, details)
  values (auth.uid(), 'equipe', 'lien_groupe_cree', 'group_link', v_link.code,
          jsonb_build_object('langue', p_language, 'phrases', p_quota));
  return jsonb_build_object('id', v_link.id, 'code', v_link.code);
end $$;

create function public.create_group_link(p_label text, p_language text, p_quota integer default null)
returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select acces.create_group_link(p_label, p_language, p_quota);
$$;

-- Ferme (ou rouvre) un lien de groupe : plus aucune nouvelle inscription. Les personnes déjà
-- inscrites continuent normalement.
create function acces.close_group_link(p_id uuid, p_closed boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_link public.group_links;
  v_close boolean := coalesce(p_closed, true);
begin
  select * into v_link from public.group_links where id = p_id for update;
  if not found or not (acces.has_role('admin')
                       or (v_link.recruiter_id = auth.uid() and acces.has_role('recruteur'))) then
    perform acces.fail('acces_refuse');
  end if;
  if (v_link.closed_at is not null) = v_close then
    return;
  end if;
  update public.group_links set closed_at = case when v_close then now() end where id = p_id;
  insert into public.audit_log (actor_id, actor_kind, action, target_type, target_id)
  values (auth.uid(), 'equipe', case when v_close then 'lien_groupe_ferme' else 'lien_groupe_rouvert' end,
          'group_link', v_link.code);
end $$;

create function public.close_group_link(p_id uuid, p_closed boolean default true) returns void
language sql volatile security invoker set search_path = '' as $$
  select acces.close_group_link(p_id, p_closed);
$$;

-- Suivi des liens de groupe : les siens pour un recruteur, tous pour un admin, avec en plus le
-- lien public (inscription libre, sans lien de groupe). « Inscrits » = accord donné ;
-- « actifs » = au moins une phrase enregistrée après le test.
create function acces.group_links_overview(p_language text) returns jsonb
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

create function public.group_links_overview(p_language text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select acces.group_links_overview(p_language);
$$;

-- Liste des voix, page par page, avec le nombre de voix de chaque filtre. Fonction « invoker » :
-- la RLS s'applique (ses voix pour un recruteur, toutes pour un admin). Une inscription libre
-- ou par lien de groupe n'apparaît qu'une fois l'accord donné : avant, c'est une simple visite.
create function public.voices_page(
  p_language text,
  p_filter text default 'toutes',
  p_limit integer default 50,
  p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with liste as (
    select i.id, i.label, i.created_at, i.expires_at, i.revoked_at, i.recruiter_id,
           i.group_link_id, i.recruiter_id is not null and i.group_link_id is null as personnel,
           s.id as speaker_id, s.number, s.status, s.test_feedback, s.assisted_reading
    from public.invites i
    left join public.speakers s on s.invite_id = i.id
    where i.language_code = p_language
      and (s.id is not null or (i.recruiter_id is not null and i.group_link_id is null))
  ),
  choisies as (
    select * from liste
    where case p_filter
      when 'a_ecouter' then status = 'test_en_attente'
      when 'actives' then status = 'active'
      when 'personnels' then personnel
      else true end
  ),
  page as (
    select * from choisies
    order by created_at desc, id
    limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from choisies),
    'compteurs', (
      select jsonb_build_object(
        'toutes', count(*),
        'a_ecouter', count(*) filter (where status = 'test_en_attente'),
        'actives', count(*) filter (where status = 'active'),
        'personnels', count(*) filter (where personnel))
      from liste),
    'lignes', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', p.id, 'label', p.label, 'created_at', p.created_at, 'expires_at', p.expires_at,
          'revoked_at', p.revoked_at, 'recruiter_id', p.recruiter_id,
          'group_link_id', p.group_link_id,
          'speaker', case when p.speaker_id is not null then jsonb_build_object(
            'id', p.speaker_id, 'number', p.number, 'status', p.status,
            'test_feedback', p.test_feedback, 'assisted_reading', p.assisted_reading) end,
          'progress', (
            select jsonb_build_object('total', x.total, 'enregistrees', x.enregistrees,
                                      'sautees', x.sautees)
            from public.speaker_progress x where x.speaker_id = p.speaker_id)
        ) order by p.created_at desc, p.id), '[]')
      from page p));
$$;

-- Voix principale : candidates seulement parmi les liens personnels, sinon la liste
-- contiendrait des centaines de bénévoles. (On repart de la version 20261101090000.)
create or replace function acces.principal_overview(p_language text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_admin boolean := acces.has_role('admin');
begin
  if not (v_admin or acces.has_role('qualite')) then
    perform acces.fail('acces_refuse');
  end if;
  return jsonb_build_object(
    'phrases_total', (select count(*) from public.sentences
                      where language_code = p_language and active and not is_test),
    'voix', (
      select jsonb_build_object(
        'id', s.id, 'numero', s.number, 'statut', s.status,
        'libelle', case when v_admin then i.label end,
        'reference', (
          select jsonb_build_object('id', r.id, 'code', t.code, 'texte', t.text)
          from public.recordings r join public.sentences t on t.id = r.sentence_id
          where r.id = s.reference_recording_id),
        'phrases_validees', (
          select count(distinct r.sentence_id) from public.recordings r
          where r.speaker_id = s.id and r.kind = 'principale' and r.qc_status in ('valide', 'corrige')),
        'seances', coalesce((
          select jsonb_agg(jsonb_build_object(
            'numero', p.number, 'statut', p.status, 'ouverte_le', p.opened_at,
            'terminee_le', p.completed_at, 'verifiee_le', p.verified_at,
            'phrases', (select count(*) from public.assignments a where a.session_id = p.id),
            'enregistrees', (select count(*) from public.assignments a
                             where a.session_id = p.id and a.status = 'enregistree'),
            'a_verifier', (
              select count(*) from public.assignments a
              join public.recordings r on r.speaker_id = a.speaker_id and r.sentence_id = a.sentence_id
              where a.session_id = p.id and r.upload_status = 'recu'
                and r.qc_status in ('a_verifier', 'doute')),
            'rejetees', (
              select count(*) from public.assignments a
              join public.recordings r on r.speaker_id = a.speaker_id and r.sentence_id = a.sentence_id
              where a.session_id = p.id and r.qc_status = 'rejete')
          ) order by p.number)
          from public.principal_sessions p where p.speaker_id = s.id), '[]'),
        'candidats_reference', coalesce((
          select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'texte', c.text)
                           order by c.code)
          from (
            select r.id, t.code, t.text from public.recordings r
            join public.sentences t on t.id = r.sentence_id
            where r.speaker_id = s.id and r.kind = 'principale' and r.qc_status in ('valide', 'corrige')
            order by r.received_at limit 30
          ) c), '[]'))
      from public.speakers s left join public.invites i on i.id = s.invite_id
      where s.language_code = p_language and s.is_principal),
    'candidats', case when v_admin then coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'numero', s.number, 'statut', s.status,
                                          'libelle', i.label) order by s.number)
      from public.speakers s left join public.invites i on i.id = s.invite_id
      where s.language_code = p_language and not s.is_principal and s.status <> 'terminee'
        and s.recruiter_id is not null and i.group_link_id is null
        and not exists (select 1 from public.assignments a where a.speaker_id = s.id)
    ), '[]') else '[]'::jsonb end
  );
end $$;

-- Tableau de bord : une visite sans accord n'est pas une personne invitée.
-- (On repart de la version 20261029100000 ; seul le compte « invitee » change.)
create or replace function public.compute_dashboard(p_language text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with
  speakers as (select * from public.speakers where language_code = p_language),
  recs as (
    select r.*, s.recruiter_id
    from public.recordings r join speakers s on s.id = r.speaker_id
    where r.upload_status = 'recu'
  ),
  reviewed as (
    select speaker_id, qc_status,
           row_number() over (partition by speaker_id order by reviewed_at desc) as rang
    from recs where qc_status in ('valide', 'corrige', 'rejete')
  ),
  alert_cfg as (select public.get_setting(p_language, 'alert_rejections') as cfg),
  waiting_cfg as (
    select coalesce((public.get_setting(p_language, 'alert_waiting_days'))::integer, 3) as days)
  select jsonb_build_object(
    'voix_par_statut', jsonb_build_object(
      'invitee', (select count(*) from public.invites i
                  where i.language_code = p_language and i.revoked_at is null and i.expires_at > now()
                    and i.recruiter_id is not null and i.group_link_id is null
                    and not exists (select 1 from speakers s where s.invite_id = i.id)),
      'inscrite', (select count(*) from speakers where status = 'inscrite'),
      'test_en_attente', (select count(*) from speakers where status = 'test_en_attente'),
      'test_a_refaire', (select count(*) from speakers where status = 'test_a_refaire'),
      'active', (select count(*) from speakers where status = 'active'),
      'terminee', (select count(*) from speakers where status = 'terminee'),
      'retiree', (select count(*) from public.withdrawals where language_code = p_language)),
    'heures', jsonb_build_object(
      'enregistrees', round((select coalesce(sum(duration_ms), 0) from recs where kind = 'varie') / 3600000.0, 4),
      'validees', round((select coalesce(sum(duration_ms), 0) from recs
                         where kind = 'varie' and qc_status in ('valide', 'corrige')) / 3600000.0, 4)),
    'par_semaine', (
      select coalesce(jsonb_agg(w order by w->>'semaine'), '[]') from (
        select jsonb_build_object(
          'semaine', to_char(date_trunc('week', received_at), 'YYYY-MM-DD'),
          'enregistrees', round(sum(duration_ms) / 3600000.0, 4),
          'validees', round(coalesce(sum(duration_ms) filter (where qc_status in ('valide', 'corrige')), 0) / 3600000.0, 4)) as w
        from recs where kind = 'varie' and received_at >= now() - interval '12 weeks'
        group by date_trunc('week', received_at)) weeks),
    'audios', jsonb_build_object(
      'recus', (select count(*) from recs),
      'a_verifier', (select count(*) from recs where qc_status = 'a_verifier'),
      'doutes', (select count(*) from recs where qc_status = 'doute'),
      'valides', (select count(*) from recs where qc_status in ('valide', 'corrige')),
      'rejetes', (select count(*) from recs where qc_status = 'rejete'),
      'suspects', (select count(*) from recs where suspect)),
    'taux_rejet', (select case when count(*) = 0 then null else
                     round(count(*) filter (where qc_status = 'rejete')::numeric / count(*), 3) end
                   from recs where qc_status in ('valide', 'corrige', 'rejete')),
    'repartition', jsonb_build_object(
      'total', (select count(*) from speakers where profile_completed_at is not null),
      'sexe', (select coalesce(jsonb_object_agg(k, n), '{}') from (
                 select coalesce(gender, 'inconnu') as k, count(*) as n from speakers
                 where profile_completed_at is not null group by 1) x),
      'age', (select coalesce(jsonb_object_agg(k, n), '{}') from (
                select coalesce(age_range, 'inconnu') as k, count(*) as n from speakers
                where profile_completed_at is not null group by 1) x),
      'region', (select coalesce(jsonb_object_agg(k, n), '{}') from (
                   select coalesce(region, 'inconnue') as k, count(*) as n from speakers
                   where profile_completed_at is not null group by 1) x),
      'langue_maternelle', (select coalesce(jsonb_object_agg(k, n), '{}') from (
                   select coalesce(mother_tongue, 'inconnue') as k, count(*) as n from speakers
                   where profile_completed_at is not null group by 1) x)),
    'quotas', public.get_setting(p_language, 'quotas'),
    'langue_maternelle_code', (select mother_tongue_code from public.languages where code = p_language),
    'par_recruteur', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'recruteur', m.display_name, 'voix', x.voix, 'actives', x.actives, 'terminees', x.terminees,
        'audios', x.audios) order by m.display_name), '[]')
      from (select s.recruiter_id, count(distinct s.id) as voix,
                   count(distinct s.id) filter (where s.status = 'active') as actives,
                   count(distinct s.id) filter (where s.status = 'terminee') as terminees,
                   count(r.id) as audios
            from speakers s left join recs r on r.speaker_id = s.id
            group by s.recruiter_id) x
      join public.team_members m on m.user_id = x.recruiter_id),
    'phrases_lectures', (
      select jsonb_build_object(
        'zero', count(*) filter (where validated_reads = 0),
        'une', count(*) filter (where validated_reads = 1),
        'deux', count(*) filter (where validated_reads = 2),
        'trois_ou_plus', count(*) filter (where validated_reads >= 3),
        'total', count(*))
      from public.sentences where language_code = p_language and active and not is_test),
    'voix_principale', (
      select jsonb_build_object(
        'numero', min(s.number),
        'validees', (select count(distinct r.sentence_id) from recs r
                     where r.kind = 'principale' and r.qc_status in ('valide', 'corrige')),
        'total', (select count(*) from public.sentences
                  where language_code = p_language and active and not is_test))
      from speakers s where s.is_principal),
    'alertes', jsonb_build_object(
      'voix_trop_de_rejets', (
        select coalesce(jsonb_agg(jsonb_build_object('numero', s.number, 'rejets', x.rejets, 'sur', x.notes)
                                  order by x.rejets desc), '[]')
        from (select speaker_id,
                     count(*) filter (where qc_status = 'rejete') as rejets, count(*) as notes
              from reviewed where rang <= (select (cfg->>'sur')::integer from alert_cfg)
              group by speaker_id) x
        join speakers s on s.id = x.speaker_id
        where x.rejets > (select (cfg->>'max_rejets')::integer from alert_cfg)),
      'audios_en_attente', (
        select jsonb_build_object('nombre', count(*), 'plus_ancien', min(received_at),
                                  'jours', (select days from waiting_cfg))
        from recs where qc_status = 'a_verifier'
          and received_at < now() - make_interval(days => (select days from waiting_cfg)))),
    'double_ecoute', (
      select jsonb_build_object(
        'part', coalesce((public.get_setting(p_language, 'double_review_ratio'))::numeric, 0.1),
        'a_faire', count(*) filter (where d.reviewer_id is null),
        'faites', count(*) filter (where d.reviewer_id is not null),
        'desaccords', count(*) filter (where d.agrees = false),
        'par_verificateur', coalesce((
          select jsonb_agg(jsonb_build_object('verificateur', m.display_name, 'faites', y.faites,
                                              'desaccords', y.desaccords) order by m.display_name)
          from (select dd.first_reviewer_id, count(*) filter (where dd.reviewer_id is not null) as faites,
                       count(*) filter (where dd.agrees = false) as desaccords
                from public.double_reviews dd
                join public.recordings rr on rr.id = dd.recording_id
                join speakers ss on ss.id = rr.speaker_id
                group by dd.first_reviewer_id) y
          join public.team_members m on m.user_id = y.first_reviewer_id), '[]'))
      from public.double_reviews d
      join public.recordings r on r.id = d.recording_id
      join speakers s on s.id = r.speaker_id),
    'taches', (
      select jsonb_build_object(
        'en_attente', count(*) filter (where status in ('en_attente', 'en_cours')),
        'en_echec', count(*) filter (where status = 'echec'),
        'derniere_terminee', max(finished_at))
      from public.jobs)
  );
$$;

-- -----------------------------------------------------------------------------
-- 6. Droits
-- -----------------------------------------------------------------------------

do $$
declare
  f text;
begin
  -- Fonctions des voix : l'API seulement.
  foreach f in array array['public.voice_self_register(text, text)', 'public.voice_more(text)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  -- Fonctions internes : appelées seulement par d'autres fonctions de la base.
  foreach f in array array[
    'acces.pending_place(uuid, bigint)', 'acces.available_sentences(text, uuid)',
    'acces.count_available(text, uuid, integer)', 'acces.series_size(public.speakers, integer)',
    'acces.test_done(public.speakers)', 'acces.open_collection(uuid)',
    'acces.total_recorded(uuid)', 'acces.next_series(public.speakers)',
    'acces.end_step(public.speakers, jsonb)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  -- Espace équipe : les rôles sont vérifiés dans les fonctions (ou par la RLS).
  foreach f in array array[
    'acces.create_group_link(text, text, integer)', 'public.create_group_link(text, text, integer)',
    'acces.close_group_link(uuid, boolean)', 'public.close_group_link(uuid, boolean)',
    'acces.group_links_overview(text)', 'public.group_links_overview(text)',
    'public.voices_page(text, text, integer, integer)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
