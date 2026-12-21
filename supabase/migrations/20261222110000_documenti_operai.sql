-- Documenti: "visibile" ora significa visibile agli operai (il portale clienti per ora
-- non è usato) e cartelle per organizzarli (un livello, per cantiere).

-- Operaio attivo: documenti visibili dei cantieri attivi
create policy "operaio vede documenti visibili" on public.documenti
  for select to authenticated using (
    visibile
    and is_operaio_attivo()
    and exists (select 1 from public.cantieri c where c.id = documenti.cantiere_id and c.stato = 'attivo')
  );

-- Cliente: vede sempre i file caricati da lui, che ora nascono non visibili agli operai
create policy "cliente vede i propri documenti" on public.documenti
  for select to authenticated using (caricato_da = auth.uid());

-- Cartelle
create table public.cartelle_documenti (
  id uuid primary key default gen_random_uuid(),
  cantiere_id uuid not null references public.cantieri(id) on delete cascade,
  nome text not null check (char_length(trim(nome)) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (cantiere_id, nome),
  unique (id, cantiere_id) -- per il vincolo sotto
);
alter table public.cartelle_documenti enable row level security;

create policy "admin gestisce cartelle" on public.cartelle_documenti
  for all to authenticated
  using (exists (select 1 from public.profiles where id = auth.uid() and ruolo = 'admin'))
  with check (exists (select 1 from public.profiles where id = auth.uid() and ruolo = 'admin'));
create policy "operaio vede cartelle" on public.cartelle_documenti
  for select to authenticated using (is_operaio_attivo());

-- Un documento può stare solo in una cartella del suo stesso cantiere;
-- eliminando la cartella i documenti restano, senza cartella.
alter table public.documenti add column cartella_id uuid;
alter table public.documenti add constraint documenti_cartella_fkey
  foreign key (cartella_id, cantiere_id) references public.cartelle_documenti(id, cantiere_id)
  on delete set null (cartella_id);
create index documenti_cartella_idx on public.documenti (cartella_id);
