-- Le note interne dei cantieri passano in una tabella leggibile solo dall'admin.
-- Prima stavano in cantieri.note_interne, che clienti (e in futuro operai)
-- ricevevano leggendo il cantiere. La colonna vecchia si elimina in una
-- migrazione successiva, dopo il deploy del codice che usa cantieri_note.

create table public.cantieri_note (
  cantiere_id uuid primary key references public.cantieri(id) on delete cascade,
  note text not null
);

alter table public.cantieri_note enable row level security;

create policy "admin gestisce note cantieri" on public.cantieri_note
  for all to authenticated
  using (get_my_role() = 'admin') with check (get_my_role() = 'admin');

insert into public.cantieri_note (cantiere_id, note)
select id, note_interne from public.cantieri
where coalesce(trim(note_interne), '') <> '';
