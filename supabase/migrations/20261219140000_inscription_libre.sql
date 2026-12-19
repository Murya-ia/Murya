-- =============================================================================
-- Inscription libre (auto-inscription) : une personne peut participer sans lien d'invitation
-- d'un recruteur. L'API crée alors une invitation « auto » (sans recruteur) et renvoie son
-- jeton ; la personne suit ensuite le même parcours que par un lien (consentement → fiche →
-- test → lot). Le consentement écrit (cases à cocher + lien vers le texte complet) fait foi.
--
-- Comme il n'y a pas de recruteur :
--   * tous les vérificateurs peuvent écouter ses audios (personne ne l'a « recrutée ») ;
--   * seul un admin valide son test (acces.review_speaker_test exige admin OU le recruteur).
-- =============================================================================

-- Une invitation / voix « auto » n'a pas de recruteur.
alter table public.invites alter column recruiter_id drop not null;
alter table public.speakers alter column recruiter_id drop not null;

-- Crée une invitation d'auto-inscription et renvoie son jeton EN CLAIR (une seule fois : seule
-- son empreinte est stockée). Réservée à l'API (service_role) : appelée par la route publique
-- POST /inscription, limitée par adresse IP.
create function public.voice_self_register(p_language text default 'dje') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_token text;
  v_days integer := coalesce((public.get_setting(p_language, 'invite_validity_days'))::integer, 90);
begin
  if not exists (select 1 from public.languages where code = p_language and active) then
    raise exception 'langue_inconnue';
  end if;
  -- 32 octets aléatoires (deux UUID v4 du générateur sûr de Postgres), en base64 « URL ».
  v_token := rtrim(translate(encode(
    uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=');
  insert into public.invites (token_hash, language_code, recruiter_id, label, expires_at)
  values (sha256(convert_to(v_token, 'UTF8')), p_language, null, 'Auto-inscription',
          now() + make_interval(days => v_days));
  return jsonb_build_object('jeton', v_token);
end $$;

revoke execute on function public.voice_self_register(text) from public, anon, authenticated;
grant execute on function public.voice_self_register(text) to service_role;
