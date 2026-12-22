-- =============================================================================
-- Players who left the club: the day they left counts
--
-- An admin chooses the day a player left (jugadores.baja_fecha; by default the
-- day he is removed) and can change it later. From that day on there is no
-- trace of him:
--   · out of the call-ups and line-ups (and captaincy) of the matches played or
--     to be played from that day, and his empty stats rows there are removed;
--   · his attendance to trainings from that day is removed.
-- If he took part in a match on or after that day (events, minutes, goals…,
-- MVP or MVP candidate), the date is refused: it has to be a later one.
-- No attendance can be recorded for him from that day either.
-- Everything before that day stays (and the app shows it faded).
-- =============================================================================

-- ── 1. The date: required while he is out, never in the future ──────────────
create or replace function validacion.jugador_baja()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.activo then
    new.baja_fecha := null;                         -- back in the squad (or never left)
    return new;
  end if;
  if old.activo then new.capitania := null; end if; -- leaving: no club captaincy
  new.baja_fecha := coalesce(new.baja_fecha, old.baja_fecha, validacion.hoy_madrid());
  if new.baja_fecha > validacion.hoy_madrid() then
    perform validacion.fallo('La fecha de baja no puede ser posterior a hoy.', 'baja_fecha_futura');
  end if;
  return new;
end $$;
drop trigger if exists jugador_baja on public.jugadores;
create trigger jugador_baja before update of activo, baja_fecha on public.jugadores
  for each row execute function validacion.jugador_baja();

-- ── 2. No trace from that day on ────────────────────────────────────────────
-- Did he take part in this match? (same idea as "nobody with a role in the match")
create or replace function validacion.jugador_participa(p_partido_id integer, p_jugador_id integer)
returns boolean language sql stable set search_path = public as $$
  select exists (select 1 from eventos_partido e where e.partido_id = p_partido_id
                   and (e.jugador_id = p_jugador_id or e.jugador2_id = p_jugador_id))
      or exists (select 1 from estadisticas s where s.partido_id = p_partido_id and s.jugador_id = p_jugador_id
                   and (s.minutos > 0 or s.titular or s.goles > 0 or s.asistencias > 0 or s.tarjetas_amarillas > 0
                        or s.tarjetas_rojas > 0 or s.paradas > 0 or s.goles_encajados > 0))
      or exists (select 1 from partidos p where p.id = p_partido_id
                   and (p.mvp_jugador_id = p_jugador_id
                        or (jsonb_typeof(p.mvp_finalistas) = 'array' and p.mvp_finalistas @> to_jsonb(p_jugador_id))))
$$;

create or replace function validacion.jugador_baja_partidos()
returns trigger language plpgsql set search_path = public as $$
declare
  v_desde date := new.baja_fecha;
  p record;
begin
  if new.activo then return null; end if;
  -- Only when he leaves, or the date moves earlier
  if not (old.activo or old.baja_fecha is null or new.baja_fecha < old.baja_fecha) then return null; end if;

  select pa.id, pa.fecha, pa.local, pa.visitante into p
    from partidos pa
   where pa.fecha >= v_desde and validacion.jugador_participa(pa.id, new.id)
   order by pa.fecha limit 1;
  if found then
    perform validacion.fallo(format('%s jugó el %s (%s - %s): la fecha de baja tiene que ser posterior a ese partido.',
                                    new.nombre, to_char(p.fecha, 'DD/MM/YYYY'), p.local, p.visitante), 'baja_fecha_jugo');
  end if;

  -- Matches from that day, and any match not played yet (unless he already took part in it)
  for p in
    select pa.id from partidos pa
     where (pa.fecha >= v_desde or not pa.jugado)
       and (pa.convocados @> to_jsonb(new.id) or pa.capitan_id = new.id
            or exists (select 1 from alineaciones a where a.partido_id = pa.id
                         and a.jugadores @> jsonb_build_array(jsonb_build_object('jugador_id', new.id))))
       and not validacion.jugador_participa(pa.id, new.id)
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

  -- Empty stats rows from that day (rows with anything in them were refused above)
  delete from estadisticas s using partidos pa
   where s.partido_id = pa.id and s.jugador_id = new.id and pa.fecha >= v_desde;

  -- Trainings from that day
  delete from entrenamientos_asistencia a using entrenamientos e
   where a.entrenamiento_id = e.id and a.jugador_id = new.id and e.fecha >= v_desde;
  return null;
end $$;
drop trigger if exists jugador_baja_partidos on public.jugadores;
create trigger jugador_baja_partidos after update of activo, baja_fecha on public.jugadores
  for each row execute function validacion.jugador_baja_partidos();

-- ── 3. No attendance for a day he was no longer in the team ────────────────
create or replace function validacion.asistencia_validar()
returns trigger language plpgsql set search_path = public as $$
declare e record; j record;
begin
  select fecha, cancelado into e from entrenamientos where id = new.entrenamiento_id;
  if e.cancelado then
    perform validacion.fallo('Este entrenamiento está cancelado: no se puede pasar lista.', 'asistencia_cancelado');
  end if;
  if e.fecha > validacion.hoy_madrid() then
    perform validacion.fallo('Este entrenamiento todavía no se ha celebrado: la lista se pasa ese día o después.', 'asistencia_futuro');
  end if;
  select nombre, activo, baja_fecha into j from jugadores where id = new.jugador_id;
  if j.activo is false and j.baja_fecha is not null and e.fecha >= j.baja_fecha then
    perform validacion.fallo(format('%s ya no estaba en el equipo ese día.', j.nombre), 'asistencia_baja');
  end if;
  new.updated_at := now();
  return new;
end $$;

revoke all on all functions in schema validacion from public;
grant execute on all functions in schema validacion to authenticated, service_role;
