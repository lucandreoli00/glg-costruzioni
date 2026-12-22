-- Nome utente nome.cognome per ogni profilo, admin e clienti compresi.
-- Chi ne ha già uno lo conserva; con gli omonimi si aggiunge un numero (mario.rossi2).

create or replace function public.assegna_username()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $function$
declare
  v_base text;
  v_username text;
  v_n int := 1;
begin
  -- Una volta assegnato non cambia più: è quello con cui la persona accede.
  -- 'Nome Cognome' è il segnaposto di handle_new_user: si aspetta il nome vero.
  if new.username is not null
     or (new.nome = 'Nome' and new.cognome = 'Cognome') then
    return new;
  end if;

  -- Stesse regole di suggerisciUsername in AdminOperai.tsx
  v_base := concat_ws('.',
    nullif(regexp_replace(lower(normalize(new.nome, NFD)), '[^a-z0-9]', '', 'g'), ''),
    nullif(regexp_replace(lower(normalize(new.cognome, NFD)), '[^a-z0-9]', '', 'g'), ''));
  if v_base = '' then
    return new;
  end if;

  -- Due omonimi creati nello stesso momento non devono scegliere lo stesso nome
  perform pg_advisory_xact_lock(hashtext('assegna_username'));
  v_username := v_base;
  while exists (select 1 from profiles where username = v_username and id <> new.id) loop
    v_n := v_n + 1;
    v_username := v_base || v_n;
  end loop;
  new.username := v_username;
  return new;
end;
$function$;

revoke execute on function public.assegna_username() from public, anon, authenticated;

-- I trigger scattano in ordine alfabetico: questo deve venire dopo
-- trg_prevent_role_self_escalation, che vieta di cambiarsi il nome utente da soli.
create trigger trg_username_automatico
  before insert or update of nome, cognome on public.profiles
  for each row execute function public.assegna_username();

-- Utenti già esistenti, dal più vecchio
do $$
declare
  r record;
begin
  for r in select id from public.profiles where username is null order by created_at, id loop
    update public.profiles set nome = nome where id = r.id;
  end loop;
end;
$$;
