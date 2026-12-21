-- Le note interne ora stanno in cantieri_note (solo admin).
-- La vecchia colonna era leggibile da clienti e operai: la eliminiamo.
-- Prima ricopia eventuali note scritte nel frattempo, poi elimina.

insert into public.cantieri_note (cantiere_id, note)
select id, note_interne
from public.cantieri
where coalesce(trim(note_interne), '') <> ''
on conflict (cantiere_id) do nothing;

alter table public.cantieri drop column note_interne;
