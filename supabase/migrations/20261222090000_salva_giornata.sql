-- Salvataggio atomico di una giornata dall'app operai.
-- Sostituisce tutte le righe (o l'assenza) dell'operaio in quella data:
-- ripetere lo stesso invio dà sempre lo stesso risultato (coda offline).
-- security invoker: valgono le policy RLS e i trigger dell'operaio.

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
                              pausa_inizio, pausa_fine, categoria_id, nota)
    select (r->>'id')::uuid, auth.uid(), (r->>'cantiere_id')::uuid, p_data,
           (r->>'ora_inizio')::time, (r->>'ora_fine')::time,
           nullif(r->>'pausa_inizio', '')::time, nullif(r->>'pausa_fine', '')::time,
           (r->>'categoria_id')::int, nullif(trim(r->>'nota'), '')
    from jsonb_array_elements(p_righe) r;
  end if;
end;
$function$;

revoke execute on function public.salva_giornata(date, jsonb, boolean) from public, anon;
grant execute on function public.salva_giornata(date, jsonb, boolean) to authenticated;
