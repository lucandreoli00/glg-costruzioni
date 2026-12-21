-- App operai, Fase 1: ruolo operaio, registro ore, assenze, chiusure,
-- iscrizioni push e registro promemoria.

create extension if not exists btree_gist with schema extensions;

-- ============================================================
-- Profili: ruolo operaio, nome utente, stato attivo
-- ============================================================

alter table public.profiles drop constraint profiles_ruolo_check;
alter table public.profiles add constraint profiles_ruolo_check
  check (ruolo in ('admin', 'cliente', 'operaio'));

alter table public.profiles
  add column username text unique,
  add column attivo boolean not null default true;

-- minuscolo, senza accenti né spazi (es. mario.rossi)
alter table public.profiles add constraint profiles_username_check
  check (username ~ '^[a-z0-9]+([._-][a-z0-9]+)*$');

-- Ruolo, stato e nome utente li cambia solo l'admin (o il server)
create or replace function public.prevent_role_self_escalation()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $function$
begin
  if (new.ruolo is distinct from old.ruolo
      or new.attivo is distinct from old.attivo
      or new.username is distinct from old.username)
     and auth.role() in ('authenticated', 'anon')
     and coalesce(public.get_my_role(), 'cliente') <> 'admin' then
    raise exception 'Non autorizzato a modificare ruolo, stato o nome utente';
  end if;
  return new;
end;
$function$;

-- Vero solo per un operaio non disattivato: un token già emesso
-- smette di dare accesso ai dati appena l'ufficio lo disattiva.
create or replace function public.is_operaio_attivo()
returns boolean
language sql stable security definer
set search_path to 'public'
as $function$
  select exists (
    select 1 from profiles
    where id = auth.uid() and ruolo = 'operaio' and attivo
  );
$function$;

-- ============================================================
-- Tabelle
-- ============================================================

create table public.categorie_lavorazione (
  id int generated always as identity primary key,
  nome text not null unique,
  ordine int not null default 0,
  attiva boolean not null default true
);

insert into public.categorie_lavorazione (nome, ordine) values
  ('Approntamento cantiere', 10),
  ('Demolizioni', 20),
  ('Rimozioni', 30),
  ('Murature e tavolati', 40),
  ('Intonaci', 50),
  ('Massetti e sottofondi', 60),
  ('Pavimenti e rivestimenti', 70),
  ('Impermeabilizzazioni', 80),
  ('Tinteggiature', 90),
  ('Impianti', 100),
  ('Assistenza impianti', 110),
  ('Trasporti e discarica', 120),
  ('Pulizie', 130),
  ('Manutenzione sede', 140),
  ('Altro', 1000);

create table public.registro_ore (
  id uuid primary key default gen_random_uuid(), -- generato dal telefono: niente doppioni
  user_id uuid not null default auth.uid() references public.profiles(id) on delete restrict,
  cantiere_id uuid not null references public.cantieri(id) on delete restrict,
  data date not null,
  ora_inizio time(0) not null,
  ora_fine time(0) not null,
  pausa_inizio time(0),
  pausa_fine time(0),
  categoria_id int not null references public.categorie_lavorazione(id),
  nota text check (char_length(nota) <= 500),
  ore numeric(4, 2) generated always as (round((
    extract(epoch from ora_fine - ora_inizio)
    - coalesce(extract(epoch from pausa_fine - pausa_inizio), 0)
  ) / 3600, 2)) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references public.profiles(id),
  constraint registro_ore_orario check (ora_fine > ora_inizio),
  constraint registro_ore_pausa_completa check ((pausa_inizio is null) = (pausa_fine is null)),
  constraint registro_ore_pausa_interna check (
    pausa_inizio is null
    or (pausa_inizio >= ora_inizio and pausa_fine <= ora_fine and pausa_fine > pausa_inizio)),
  constraint registro_ore_no_sovrapposizioni exclude using gist (
    user_id with =,
    tsrange(data + ora_inizio, data + ora_fine) with &&)
);

create index registro_ore_data_idx on public.registro_ore (data);
create index registro_ore_cantiere_idx on public.registro_ore (cantiere_id);

create table public.assenze (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete restrict,
  data date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, data)
);

create table public.chiusure_mensili (
  mese date primary key check (extract(day from mese) = 1), -- primo giorno del mese
  chiuso_il timestamptz not null default now(),
  chiuso_da uuid default auth.uid() references public.profiles(id)
);

create table public.chiusure_aziendali (
  id int generated always as identity primary key,
  dal date not null,
  al date not null,
  descrizione text,
  check (al >= dal)
);

create table public.iscrizioni_push (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_key text not null,
  created_at timestamptz not null default now(),
  ultimo_invio timestamptz,
  ultimo_esito text
);

create table public.promemoria_inviati (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  data_riferimento date not null,
  tipo text not null check (tipo in ('stesso_giorno', 'giorno_dopo', 'fine_mese')),
  canale text not null default 'push' check (canale in ('push', 'sms')),
  esito text,
  inviato_il timestamptz not null default now(),
  unique (user_id, data_riferimento, tipo)
);

-- ============================================================
-- Regole sulle giornate (valgono anche per chiamate API dirette)
-- ============================================================

-- Mese chiuso: nessuna modifica, né sulla data vecchia né su quella nuova.
-- Per correggere, l'admin deve prima riaprire il mese.
create or replace function public.blocca_mese_chiuso()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $function$
begin
  if tg_op <> 'INSERT' then
    if exists (select 1 from chiusure_mensili where mese = date_trunc('month', old.data)::date) then
      raise exception 'Mese chiuso: modifiche non consentite';
    end if;
  end if;
  if tg_op <> 'DELETE' then
    if exists (select 1 from chiusure_mensili where mese = date_trunc('month', new.data)::date) then
      raise exception 'Mese chiuso: modifiche non consentite';
    end if;
    return new;
  end if;
  return old;
end;
$function$;

create trigger trg_registro_ore_mese_chiuso
  before insert or update or delete on public.registro_ore
  for each row execute function public.blocca_mese_chiuso();

create trigger trg_assenze_mese_chiuso
  before insert or update or delete on public.assenze
  for each row execute function public.blocca_mese_chiuso();

-- Una giornata è o "assente" o con ore, mai entrambe
create or replace function public.controlla_assenza_ore()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $function$
begin
  if tg_table_name = 'registro_ore' then
    if exists (select 1 from assenze where user_id = new.user_id and data = new.data) then
      raise exception 'Giornata segnata come assente';
    end if;
  elsif exists (select 1 from registro_ore where user_id = new.user_id and data = new.data) then
    raise exception 'Giornata con ore già inserite';
  end if;
  return new;
end;
$function$;

create trigger trg_registro_ore_assenza
  before insert or update on public.registro_ore
  for each row execute function public.controlla_assenza_ore();

create trigger trg_assenze_ore
  before insert or update on public.assenze
  for each row execute function public.controlla_assenza_ore();

-- Traccia di chi modifica una riga e quando
create or replace function public.traccia_modifica_ore()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  new.created_at := case when tg_op = 'UPDATE' then old.created_at else now() end;
  return new;
end;
$function$;

create trigger trg_registro_ore_traccia
  before insert or update on public.registro_ore
  for each row execute function public.traccia_modifica_ore();

-- ============================================================
-- Row Level Security
-- ============================================================

alter table public.categorie_lavorazione enable row level security;
alter table public.registro_ore enable row level security;
alter table public.assenze enable row level security;
alter table public.chiusure_mensili enable row level security;
alter table public.chiusure_aziendali enable row level security;
alter table public.iscrizioni_push enable row level security;
alter table public.promemoria_inviati enable row level security;

-- Admin: tutto
create policy "admin gestisce categorie" on public.categorie_lavorazione
  for all to authenticated using (get_my_role() = 'admin') with check (get_my_role() = 'admin');
create policy "admin gestisce ore" on public.registro_ore
  for all to authenticated using (get_my_role() = 'admin') with check (get_my_role() = 'admin');
create policy "admin gestisce assenze" on public.assenze
  for all to authenticated using (get_my_role() = 'admin') with check (get_my_role() = 'admin');
create policy "admin gestisce chiusure mensili" on public.chiusure_mensili
  for all to authenticated using (get_my_role() = 'admin') with check (get_my_role() = 'admin');
create policy "admin gestisce chiusure aziendali" on public.chiusure_aziendali
  for all to authenticated using (get_my_role() = 'admin') with check (get_my_role() = 'admin');
create policy "admin gestisce iscrizioni push" on public.iscrizioni_push
  for all to authenticated using (get_my_role() = 'admin') with check (get_my_role() = 'admin');
create policy "admin gestisce promemoria" on public.promemoria_inviati
  for all to authenticated using (get_my_role() = 'admin') with check (get_my_role() = 'admin');

-- Operaio attivo: lettura delle tabelle di riferimento
create policy "operaio legge categorie" on public.categorie_lavorazione
  for select to authenticated using (is_operaio_attivo());
create policy "operaio legge chiusure mensili" on public.chiusure_mensili
  for select to authenticated using (is_operaio_attivo());
create policy "operaio legge chiusure aziendali" on public.chiusure_aziendali
  for select to authenticated using (is_operaio_attivo());

-- Operaio attivo: cantieri attivi, più quelli in cui ha ore registrate
create policy "operaio vede cantieri" on public.cantieri
  for select to authenticated using (
    is_operaio_attivo()
    and (stato = 'attivo' or exists (
      select 1 from registro_ore r
      where r.cantiere_id = cantieri.id and r.user_id = auth.uid())));

-- Operaio attivo: solo le proprie ore, mai nel futuro, nuove righe solo su cantieri attivi
create policy "operaio legge le proprie ore" on public.registro_ore
  for select to authenticated using (user_id = auth.uid() and is_operaio_attivo());
create policy "operaio inserisce le proprie ore" on public.registro_ore
  for insert to authenticated with check (
    user_id = auth.uid() and is_operaio_attivo()
    and data <= (now() at time zone 'Europe/Rome')::date
    and cantiere_id in (select id from cantieri where stato = 'attivo'));
create policy "operaio modifica le proprie ore" on public.registro_ore
  for update to authenticated
  using (user_id = auth.uid() and is_operaio_attivo())
  with check (
    user_id = auth.uid() and is_operaio_attivo()
    and data <= (now() at time zone 'Europe/Rome')::date);
create policy "operaio elimina le proprie ore" on public.registro_ore
  for delete to authenticated using (user_id = auth.uid() and is_operaio_attivo());

-- Operaio attivo: proprie assenze (anche future, per ferie già note)
create policy "operaio legge le proprie assenze" on public.assenze
  for select to authenticated using (user_id = auth.uid() and is_operaio_attivo());
create policy "operaio inserisce le proprie assenze" on public.assenze
  for insert to authenticated with check (user_id = auth.uid() and is_operaio_attivo());
create policy "operaio elimina le proprie assenze" on public.assenze
  for delete to authenticated using (user_id = auth.uid() and is_operaio_attivo());

-- Operaio attivo: proprie iscrizioni alle notifiche
create policy "operaio legge le proprie iscrizioni" on public.iscrizioni_push
  for select to authenticated using (user_id = auth.uid() and is_operaio_attivo());
create policy "operaio inserisce le proprie iscrizioni" on public.iscrizioni_push
  for insert to authenticated with check (user_id = auth.uid() and is_operaio_attivo());
create policy "operaio elimina le proprie iscrizioni" on public.iscrizioni_push
  for delete to authenticated using (user_id = auth.uid() and is_operaio_attivo());
