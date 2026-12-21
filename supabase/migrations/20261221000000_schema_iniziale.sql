-- Schema iniziale GLG Costruzioni (fotografia della produzione al 21/12/2026).
-- Ricavato dal database di produzione: serve come base versionata e per
-- ricreare un progetto di prova. NON rieseguire sulla produzione.
-- Le modifiche successive vanno in nuovi file di questa cartella.

-- ============================================================
-- Tabelle
-- ============================================================

create table public.profiles (
  id uuid not null,
  nome text not null,
  cognome text not null,
  azienda text,
  ruolo text default 'cliente'::text not null,
  created_at timestamp with time zone default now(),
  constraint profiles_pkey primary key (id),
  constraint profiles_id_fkey foreign key (id) references auth.users(id) on delete cascade,
  constraint profiles_ruolo_check check (ruolo = any (array['admin'::text, 'cliente'::text]))
);

create table public.cantieri (
  id uuid default gen_random_uuid() not null,
  nome text not null,
  indirizzo text,
  stato text default 'attivo'::text not null,
  data_inizio date,
  note_interne text,
  created_at timestamp with time zone default now(),
  constraint cantieri_pkey primary key (id),
  constraint cantieri_stato_check check (stato = any (array['attivo'::text, 'completato'::text, 'sospeso'::text]))
);

create table public.cantieri_utenti (
  id uuid default gen_random_uuid() not null,
  cantiere_id uuid not null,
  user_id uuid not null,
  ruolo_cantiere text default 'cliente'::text,
  created_at timestamp with time zone default now(),
  constraint cantieri_utenti_pkey primary key (id),
  constraint cantieri_utenti_cantiere_id_user_id_key unique (cantiere_id, user_id),
  constraint cantieri_utenti_cantiere_id_fkey foreign key (cantiere_id) references public.cantieri(id) on delete cascade,
  constraint cantieri_utenti_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade
);

create table public.documenti (
  id uuid default gen_random_uuid() not null,
  cantiere_id uuid not null,
  nome text not null,
  tipo text not null,
  url text not null,
  visibile boolean default false,
  caricato_da uuid,
  created_at timestamp with time zone default now(),
  eliminato_da_cliente boolean default false not null,
  constraint documenti_pkey primary key (id),
  constraint documenti_cantiere_id_fkey foreign key (cantiere_id) references public.cantieri(id) on delete cascade,
  constraint documenti_caricato_da_fkey foreign key (caricato_da) references public.profiles(id),
  constraint documenti_tipo_check check (tipo = any (array['pdf'::text, 'dwg'::text, 'img'::text, 'excel'::text, 'altro'::text]))
);

create table public.log_accessi (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  documento_id uuid not null,
  azione text not null,
  created_at timestamp with time zone default now(),
  constraint log_accessi_pkey primary key (id),
  constraint log_accessi_documento_id_fkey foreign key (documento_id) references public.documenti(id) on delete cascade,
  constraint log_accessi_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade,
  constraint log_accessi_azione_check check (azione = any (array['visualizza'::text, 'scarica'::text]))
);

-- ============================================================
-- Funzioni
-- ============================================================

create or replace function public.get_my_role()
returns text
language sql stable security definer
set search_path to 'public'
as $function$
  select ruolo from profiles where id = auth.uid();
$function$;

-- Ogni nuovo utente Auth nasce come 'cliente' (il ruolo non arriva dai metadata)
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $function$
begin
  insert into public.profiles (id, nome, cognome, azienda, ruolo)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'nome', 'Nome'),
    coalesce(new.raw_user_meta_data->>'cognome', 'Cognome'),
    new.raw_user_meta_data->>'azienda',
    'cliente'
  );
  return new;
end;
$function$;

-- Un utente non admin non può cambiare il proprio ruolo
create or replace function public.prevent_role_self_escalation()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $function$
begin
  if new.ruolo is distinct from old.ruolo
     and auth.role() in ('authenticated','anon')
     and coalesce(public.get_my_role(),'cliente') <> 'admin' then
    raise exception 'Non autorizzato a modificare il ruolo';
  end if;
  return new;
end;
$function$;

-- Attiva automaticamente la RLS su ogni nuova tabella in public
create or replace function public.rls_auto_enable()
returns event_trigger
language plpgsql security definer
set search_path to 'pg_catalog'
as $function$
declare
  cmd record;
begin
  for cmd in
    select * from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and object_type in ('table','partitioned table')
  loop
    if cmd.schema_name is not null and cmd.schema_name in ('public')
       and cmd.schema_name not in ('pg_catalog','information_schema')
       and cmd.schema_name not like 'pg_toast%'
       and cmd.schema_name not like 'pg_temp%' then
      begin
        execute format('alter table if exists %s enable row level security', cmd.object_identity);
        raise log 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      exception when others then
        raise log 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      end;
    else
      raise log 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
    end if;
  end loop;
end;
$function$;

-- ============================================================
-- Trigger
-- ============================================================

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create trigger trg_prevent_role_self_escalation
  before update on public.profiles
  for each row execute function public.prevent_role_self_escalation();

create event trigger ensure_rls on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  execute function public.rls_auto_enable();

-- ============================================================
-- Row Level Security
-- ============================================================

alter table public.profiles enable row level security;
alter table public.cantieri enable row level security;
alter table public.cantieri_utenti enable row level security;
alter table public.documenti enable row level security;
alter table public.log_accessi enable row level security;

-- profiles
create policy "admin gestisce tutti i profili" on public.profiles
  for all to public using (get_my_role() = 'admin'::text);
create policy "admin vede tutti i profili" on public.profiles
  for select to public using (get_my_role() = 'admin'::text);
create policy "utente aggiorna il proprio profilo" on public.profiles
  for update to public using (auth.uid() = id);
create policy "utente vede il proprio profilo" on public.profiles
  for select to public using (auth.uid() = id);

-- cantieri
create policy "admin vede tutti i cantieri" on public.cantieri
  for all to public using (exists (
    select 1 from profiles where profiles.id = auth.uid() and profiles.ruolo = 'admin'::text));
create policy "cliente vede cantieri assegnati" on public.cantieri
  for select to public using (exists (
    select 1 from cantieri_utenti
    where cantieri_utenti.cantiere_id = cantieri.id and cantieri_utenti.user_id = auth.uid()));

-- cantieri_utenti
create policy "admin gestisce associazioni" on public.cantieri_utenti
  for all to public using (exists (
    select 1 from profiles where profiles.id = auth.uid() and profiles.ruolo = 'admin'::text));
create policy "cliente vede proprie associazioni" on public.cantieri_utenti
  for select to public using (user_id = auth.uid());

-- documenti
create policy "admin gestisce documenti" on public.documenti
  for all to public using (exists (
    select 1 from profiles where profiles.id = auth.uid() and profiles.ruolo = 'admin'::text));
create policy "cliente vede documenti visibili" on public.documenti
  for select to public using (visibile = true and exists (
    select 1 from cantieri_utenti
    where cantieri_utenti.cantiere_id = documenti.cantiere_id and cantieri_utenti.user_id = auth.uid()));
-- Il cliente può registrare solo file nella propria cartella clienti/<cantiere>/<utente>/
create policy clienti_insert_documenti on public.documenti
  for insert to authenticated with check (
    caricato_da = auth.uid()
    and cantiere_id in (select cantiere_id from cantieri_utenti where user_id = auth.uid())
    and url like 'clienti/' || cantiere_id::text || '/' || auth.uid()::text || '/%'
    and url not like '%..%');

-- log_accessi
create policy "admin vede tutti i log" on public.log_accessi
  for all to public using (exists (
    select 1 from profiles where profiles.id = auth.uid() and profiles.ruolo = 'admin'::text));
create policy "cliente inserisce log" on public.log_accessi
  for insert to public with check (user_id = auth.uid());
create policy "cliente vede propri log" on public.log_accessi
  for select to public using (user_id = auth.uid());

-- ============================================================
-- Storage: bucket privato 'documenti' (lettura solo via signed URL lato server)
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documenti', 'documenti', false, 20971520,
  array[
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/octet-stream'
  ]
)
on conflict (id) do nothing;

create policy "admin delete documenti" on storage.objects
  for delete to authenticated using (bucket_id = 'documenti'::text and get_my_role() = 'admin'::text);
create policy "admin upload documenti" on storage.objects
  for insert to authenticated with check (bucket_id = 'documenti'::text and get_my_role() = 'admin'::text);
create policy "clienti upload documenti" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'documenti'::text
    and (storage.foldername(name))[1] = 'clienti'::text
    and (storage.foldername(name))[3] = auth.uid()::text
    and (storage.foldername(name))[2] in (
      select cantiere_id::text from public.cantieri_utenti where user_id = auth.uid()));
