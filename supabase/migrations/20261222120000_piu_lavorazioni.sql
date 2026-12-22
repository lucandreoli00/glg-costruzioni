-- Più lavorazioni sullo stesso orario: la riga resta una sola, quindi le ore
-- contano una volta. categoria_id è la prima scelta, le altre stanno qui.
-- Da applicare PRIMA di pubblicare l'app che legge la nuova colonna;
-- la versione precedente dell'app continua a funzionare.

alter table public.registro_ore
  add column altre_categorie int[] not null default '{}';

create or replace function public.salva_giornata(p_data date, p_righe jsonb, p_assente boolean)
returns void
language plpgsql
security invoker
set search_path to 'public'
as $function$
begin
  if not is_operaio_attivo() then
    raise exception 'Non autorizzato';
  end if;
  if p_assente and jsonb_array_length(p_righe) > 0 then
    raise exception 'Una giornata assente non può avere ore';
  end if;

  delete from registro_ore where user_id = auth.uid() and data = p_data;
  delete from assenze where user_id = auth.uid() and data = p_data;

  if p_assente then
    insert into assenze (user_id, data) values (auth.uid(), p_data);
  else
    insert into registro_ore (id, user_id, cantiere_id, data, ora_inizio, ora_fine,
                              pausa_inizio, pausa_fine, categoria_id, altre_categorie, nota)
    select (r->>'id')::uuid, auth.uid(), (r->>'cantiere_id')::uuid, p_data,
           (r->>'ora_inizio')::time, (r->>'ora_fine')::time,
           nullif(r->>'pausa_inizio', '')::time, nullif(r->>'pausa_fine', '')::time,
           (r->>'categoria_id')::int,
           -- assente nelle giornate inviate dalla versione precedente dell'app
           coalesce((select array_agg(c::int order by n)
                     from jsonb_array_elements_text(r->'altre_categorie') with ordinality as t(c, n)), '{}'),
           nullif(trim(r->>'nota'), '')
    from jsonb_array_elements(p_righe) r;
  end if;
end;
$function$;
