-- =============================================================================
-- The day a player joined the club (jugadores.alta_fecha)
--
-- Optional: empty means he has been in the squad since the start of the season.
-- The matches played before that day don't count for him (the app shows them
-- as "Sin fichar" in his match log and leaves them out of "X of N matches").
-- Trainings are not affected: the days he came on trial still count.
--
--   · it has to be before the day he left (baja_fecha);
--   · refused if he took part in a match before that day;
--   · he leaves the call-ups and line-ups of the matches before that day, and
--     his empty stats rows there are removed;
--   · he cannot be called up for a match before that day.
-- =============================================================================

alter table public.jugadores add column if not exists alta_fecha date;
grant select (alta_fecha) on public.jugadores to anon, authenticated;
comment on column public.jugadores.alta_fecha is 'Day he joined the club (null: since the start of the season)';

-- ── 1. Before the day he left ───────────────────────────────────────────────
create or replace function validacion.jugador_alta()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.alta_fecha is not null and new.baja_fecha is not null and new.alta_fecha >= new.baja_fecha then
    perform validacion.fallo('La fecha de alta tiene que ser anterior a la fecha de baja.', 'alta_fecha_baja');
  end if;
  return new;
end $$;
drop trigger if exists jugadores_alta on public.jugadores;
-- named so it runs after jugador_baja (which fills baja_fecha): same-event triggers run in name order
create trigger jugadores_alta before insert or update of alta_fecha, baja_fecha, activo on public.jugadores
  for each row execute function validacion.jugador_alta();

-- ── 2. No trace before that day ─────────────────────────────────────────────
create or replace function validacion.jugador_alta_partidos()
returns trigger language plpgsql set search_path = public as $$
declare p record;
begin
  if new.alta_fecha is null then return null; end if;
  if tg_op = 'UPDATE' and old.alta_fecha is not null and new.alta_fecha <= old.alta_fecha then return null; end if;

  select pa.id, pa.fecha, pa.local, pa.visitante into p
    from partidos pa
   where pa.fecha < new.alta_fecha and validacion.jugador_participa(pa.id, new.id)
   order by pa.fecha desc limit 1;
  if found then
    perform validacion.fallo(format('%s jugó el %s (%s - %s): la fecha de alta tiene que ser ese día o antes.',
                                    new.nombre, to_char(p.fecha, 'DD/MM/YYYY'), p.local, p.visitante), 'alta_fecha_jugo');
  end if;

  for p in
    select pa.id from partidos pa
     where pa.fecha < new.alta_fecha
       and (pa.convocados @> to_jsonb(new.id) or pa.capitan_id = new.id
            or exists (select 1 from alineaciones a where a.partido_id = pa.id
                         and a.jugadores @> jsonb_build_array(jsonb_build_object('jugador_id', new.id))))
  loop
    update alineaciones
       set jugadores = (select coalesce(jsonb_agg(case when s->'jugador_id' = to_jsonb(new.id)
                                                       then jsonb_set(s, '{jugador_id}', 'null') else s end), '[]')
                          from jsonb_array_elements(jugadores) s)
     where partido_id = p.id and jugadores @> jsonb_build_array(jsonb_build_object('jugador_id', new.id));
    update partidos
       set convocados = (select coalesce(jsonb_agg(e), '[]') from jsonb_array_elements(convocados) e where e <> to_jsonb(new.id)),
           capitan_id = case when capitan_id = new.id then null else capitan_id end
     where id = p.id;
  end loop;

  delete from estadisticas s using partidos pa
   where s.partido_id = pa.id and s.jugador_id = new.id and pa.fecha < new.alta_fecha;
  return null;
end $$;
drop trigger if exists jugador_alta_partidos on public.jugadores;
create trigger jugador_alta_partidos after insert or update of alta_fecha on public.jugadores
  for each row execute function validacion.jugador_alta_partidos();

-- ── 3. Call-ups: nobody who left, nobody before he joined ───────────────────
create or replace function validacion.convocados_activos()
returns trigger language plpgsql set search_path = public as $$
declare v record;
begin
  if pg_trigger_depth() > 1 then return new; end if;
  if tg_op = 'UPDATE' and new.convocados is not distinct from old.convocados then return new; end if;
  if jsonb_typeof(new.convocados) is distinct from 'array' then return new; end if; -- the format is checked by validar
  select j.id, j.activo, j.alta_fecha into v
    from jsonb_array_elements(coalesce(new.convocados, '[]')) e
    join jugadores j on to_jsonb(j.id) = e
   where (not j.activo or (j.alta_fecha is not null and new.fecha < j.alta_fecha))
     and (tg_op = 'INSERT' or jsonb_typeof(old.convocados) is distinct from 'array' or not old.convocados @> e)
   limit 1;
  if v.id is not null and not v.activo then
    perform validacion.fallo(format('%s ya no está en el club: no se le puede convocar.', validacion.nombre_jugador(v.id)), 'convocado_baja');
  elsif v.id is not null then
    perform validacion.fallo(format('%s todavía no era del club ese día: no se le puede convocar.', validacion.nombre_jugador(v.id)), 'convocado_sin_fichar');
  end if;
  return new;
end $$;

revoke all on all functions in schema validacion from public;
grant execute on all functions in schema validacion to authenticated, service_role;
