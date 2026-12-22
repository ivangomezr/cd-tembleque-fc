-- =============================================================================
-- Players who leave the club ("bajas")
--
-- A player who leaves is not deleted: he is marked `activo = false`. All his
-- history stays (stats, line-ups, timeline, MVPs, trainings) and the app shows
-- him faded wherever he appears. His shirt number is free again (the unique
-- index on dorsal only counts active players).
--
--   · jugadores.baja_fecha: day he left (set automatically), shown on his page.
--   · Leaving: he is taken out of the call-ups and line-ups of matches not
--     played yet, and loses the club captaincy.
--   · He can no longer be called up. Admins can bring him back (activo = true).
--   · Deleting a player for good (and his whole history) is superadmin only.
--   · A "jugador" account whose player left is no longer a club member: no
--     private player data, no trainings (es_miembro).
-- =============================================================================

alter table public.jugadores add column if not exists baja_fecha date;
comment on column public.jugadores.baja_fecha is 'Day the player left the club (activo = false). Null while he is in the squad.';
grant select (baja_fecha) on public.jugadores to anon, authenticated;

-- Players who already left before this migration: no known date
-- (nothing to do: baja_fecha stays null and the app just says "ya no está en el club").

-- ── 1. Leaving and coming back ──────────────────────────────────────────────
create or replace function validacion.jugador_baja()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.activo and not new.activo then
    new.baja_fecha := coalesce(new.baja_fecha, validacion.hoy_madrid());
    new.capitania := null;
  elsif new.activo and not old.activo then
    new.baja_fecha := null;
  end if;
  return new;
end $$;
drop trigger if exists jugador_baja on public.jugadores;
create trigger jugador_baja before update of activo on public.jugadores
  for each row execute function validacion.jugador_baja();

-- Out of the matches still to be played (unless he already has events or stats in one)
create or replace function validacion.jugador_baja_partidos()
returns trigger language plpgsql set search_path = public as $$
declare p record;
begin
  if not (old.activo and not new.activo) then return null; end if;
  for p in
    select pa.id from partidos pa
     where not pa.jugado and pa.convocados @> to_jsonb(new.id)
       and not exists (select 1 from eventos_partido e where e.partido_id = pa.id and (e.jugador_id = new.id or e.jugador2_id = new.id))
       and not exists (select 1 from estadisticas s where s.partido_id = pa.id and s.jugador_id = new.id)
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
  return null;
end $$;
drop trigger if exists jugador_baja_partidos on public.jugadores;
create trigger jugador_baja_partidos after update of activo on public.jugadores
  for each row execute function validacion.jugador_baja_partidos();

-- Nobody who left can be called up again (old call-ups stay as they were)
create or replace function validacion.convocados_activos()
returns trigger language plpgsql set search_path = public as $$
declare v_id integer;
begin
  if pg_trigger_depth() > 1 then return new; end if;
  if tg_op = 'UPDATE' and new.convocados is not distinct from old.convocados then return new; end if;
  if jsonb_typeof(new.convocados) is distinct from 'array' then return new; end if; -- the format is checked by validar
  select j.id into v_id
    from jsonb_array_elements(coalesce(new.convocados, '[]')) e
    join jugadores j on to_jsonb(j.id) = e
   where not j.activo
     and (tg_op = 'INSERT' or jsonb_typeof(old.convocados) is distinct from 'array' or not old.convocados @> e)
   limit 1;
  if v_id is not null then
    perform validacion.fallo(format('%s ya no está en el club: no se le puede convocar.', validacion.nombre_jugador(v_id)), 'convocado_baja');
  end if;
  return new;
end $$;
drop trigger if exists convocados_activos on public.partidos;
create trigger convocados_activos before insert or update of convocados on public.partidos
  for each row execute function validacion.convocados_activos();

revoke all on all functions in schema validacion from public;
grant execute on all functions in schema validacion to authenticated, service_role;

-- ── 2. Deleting for good: superadmin only ───────────────────────────────────
drop policy if exists "admin borra" on public.jugadores;
drop policy if exists "superadmin borra jugador" on public.jugadores;
create policy "superadmin borra jugador" on public.jugadores
  for delete to authenticated using ((select public.is_superadmin()));

-- ── 3. Members: a player who left is not one any more ───────────────────────
create or replace function public.es_miembro()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when p.rol::text = 'jugador' then coalesce(j.activo, false) else true end
      from public.perfiles p left join public.jugadores j on j.id = p.jugador_id
     where p.user_id = auth.uid()
  ), false)
$$;
revoke execute on function public.es_miembro() from public, anon;
grant execute on function public.es_miembro() to authenticated;

drop policy if exists "miembros leen datos privados" on public.jugadores_privado;
create policy "miembros leen datos privados" on public.jugadores_privado
  for select to authenticated using ((select public.es_miembro()));
