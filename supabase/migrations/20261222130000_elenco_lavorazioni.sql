-- Nuovo elenco delle lavorazioni deciso dall'ufficio (22/12/2026).
-- Le voci tolte si disattivano: restano leggibili sulle ore già registrate.
-- "Demolizioni" si divide in due voci nuove: le ore vecchie non si riassegnano.

update public.categorie_lavorazione set attiva = false
  where nome in ('Demolizioni', 'Murature e tavolati', 'Impianti');
update public.categorie_lavorazione set nome = 'Rimozione Porte/Serramenti' where nome = 'Rimozioni';
update public.categorie_lavorazione set nome = 'Guaine' where nome = 'Impermeabilizzazioni';
insert into public.categorie_lavorazione (nome, ordine) values
  ('Demolizione Tavolati', 20),
  ('Demolizione Sottofondo', 25);
