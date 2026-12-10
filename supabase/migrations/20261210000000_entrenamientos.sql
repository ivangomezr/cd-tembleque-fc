-- =============================================================================
-- Training attendance (members only) + read-only "presidente" role.
--
--   · entrenamientos_horario: the fixed weekly schedule (e.g. Tuesday and
--     Friday at 20:00). One row per weekday.
--   · entrenamientos: one row per session. Sessions of the fixed schedule are
--     created automatically for the next 3 weeks (entrenamientos_generar). An
--     admin can move one (another day or time), cancel it, or add an extra one.
--   · entrenamientos_asistencia: attended / did not attend, per player and session.
--   · entrenamientos_motivos: optional reason for an absence. Kept apart because
--     players see the attendance of the whole team but not the reasons.
--
-- Who sees what (RLS):
--   visitors (no session) ........ nothing
--   jugador ...................... schedule, sessions and attendance
--   presidente ................... the same + reasons, read only
--   admin / superadmin ........... everything, and the only ones who write
--
-- The new enum value is compared as text in this migration: PostgreSQL does not
-- allow using a value added by ALTER TYPE in the same transaction.
-- =============================================================================

-- ── 1. Role ─────────────────────────────────────────────────────────────────
alter type public.rol_app add value if not exists 'presidente';
comment on type public.rol_app is 'jugador, admin, superadmin, presidente (read-only member: sees what the board sees, writes nothing).';

-- Any signed-in user with a role: jugador, admin, superadmin or presidente
create or replace function public.es_miembro()
returns boolean language sql stable security definer set search_path = public as $$
  select public.mi_rol() is not null
$$;

-- Board level reading: admins and the president (reasons of absences)
create or replace function public.ve_motivos()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.mi_rol()::text in ('admin', 'superadmin', 'presidente'), false)
$$;

revoke execute on function public.es_miembro(), public.ve_motivos() from public, anon;
grant execute on function public.es_miembro(), public.ve_motivos() to authenticated;

-- ── 2. Tables ───────────────────────────────────────────────────────────────
create table if not exists public.entrenamientos_horario (
  id          serial primary key,
  dia_semana  smallint not null unique,            -- ISO: 1 = lunes … 7 = domingo
  hora        time not null default '20:00',
  lugar       text,
  created_at  timestamptz not null default now(),
  constraint entrenamientos_horario_dia_valido check (dia_semana between 1 and 7),
  constraint entrenamientos_horario_lugar_valido check (lugar is null or char_length(lugar) <= 80)
);
comment on table public.entrenamientos_horario is 'Fixed weekly training schedule. Sessions are generated from it.';

create table if not exists public.entrenamientos (
  id              serial primary key,
  temporada_id    integer references public.temporadas (id) on delete cascade,
  fecha           date not null,
  hora            time not null,
  lugar           text,
  fecha_prevista  date,                               -- day of the fixed schedule it comes from; null = extra session
  modificado      boolean not null default false,     -- moved by hand: the schedule no longer changes it
  cancelado       boolean not null default false,
  created_at      timestamptz not null default now(),
  constraint entrenamientos_lugar_valido check (lugar is null or char_length(lugar) <= 80)
);
comment on table public.entrenamientos is 'Training sessions (fixed schedule or extra). Members only.';
create unique index if not exists entrenamientos_fijo_unico on public.entrenamientos (fecha_prevista) where fecha_prevista is not null;
create unique index if not exists entrenamientos_fecha_hora_unica on public.entrenamientos (fecha, hora) where not cancelado;
create index if not exists entrenamientos_fecha on public.entrenamientos (fecha);

create table if not exists public.entrenamientos_asistencia (
  entrenamiento_id  integer not null references public.entrenamientos (id) on delete cascade,
  jugador_id        integer not null references public.jugadores (id) on delete cascade,
  asistio           boolean not null,
  updated_at        timestamptz not null default now(),
  primary key (entrenamiento_id, jugador_id)
);
comment on table public.entrenamientos_asistencia is 'Attendance per session and player. Readable by every member.';
create index if not exists entrenamientos_asistencia_jugador on public.entrenamientos_asistencia (jugador_id);

create table if not exists public.entrenamientos_motivos (
  entrenamiento_id  integer not null,
  jugador_id        integer not null,
  comentario        text not null,
  updated_at        timestamptz not null default now(),
  primary key (entrenamiento_id, jugador_id),
  foreign key (entrenamiento_id, jugador_id)
    references public.entrenamientos_asistencia (entrenamiento_id, jugador_id) on delete cascade
);
comment on table public.entrenamientos_motivos is 'Optional reason of an absence. Only admins and the president read it.';

-- ── 3. Validation (messages for the user, SQLSTATE CD400) ───────────────────
create or replace function validacion.hoy_madrid()
returns date language sql stable as $$
  select (now() at time zone 'Europe/Madrid')::date
$$;

create or replace function validacion.entrenamiento_validar()
returns trigger language plpgsql set search_path = public as $$
declare
  generando boolean := coalesce(current_setting('cdt.generando_entrenamientos', true), '') = 'on';
begin
  if tg_op = 'DELETE' then
    if old.fecha_prevista is not null and not generando then
      perform validacion.fallo('Las sesiones del horario fijo no se borran: cancélala.', 'entrenamiento_fijo');
    end if;
    return old;
  end if;

  if new.lugar is not null and not validacion.texto_ok(new.lugar, 80) then
    perform validacion.fallo('El lugar no es válido (máximo 80 caracteres).', 'entrenamiento_lugar');
  end if;

  if tg_op = 'UPDATE' then
    if new.fecha_prevista is distinct from old.fecha_prevista then
      perform validacion.fallo('No se puede cambiar de qué día del horario fijo sale una sesión.', 'entrenamiento_fijo');
    end if;
    -- Moved by hand: the fixed schedule will not touch it again
    if (new.fecha, new.hora) is distinct from (old.fecha, old.hora) and not generando then
      new.modificado := true;
    end if;
    -- A session with its list already taken cannot move to a day that has not come yet
    if new.fecha <> old.fecha and new.fecha > validacion.hoy_madrid()
       and exists (select 1 from entrenamientos_asistencia a where a.entrenamiento_id = new.id) then
      perform validacion.fallo('Este entrenamiento ya tiene la lista pasada: no se puede mover a un día que aún no ha llegado.', 'entrenamiento_con_lista');
    end if;
  end if;
  return new;
end $$;

drop trigger if exists entrenamiento_validar on public.entrenamientos;
create trigger entrenamiento_validar before insert or update or delete on public.entrenamientos
  for each row execute function validacion.entrenamiento_validar();

-- Cancelling a session ("no hubo entrenamiento") removes its list
create or replace function validacion.entrenamiento_cancelado()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.cancelado and not old.cancelado then
    delete from entrenamientos_asistencia where entrenamiento_id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists entrenamiento_cancelado on public.entrenamientos;
create trigger entrenamiento_cancelado after update of cancelado on public.entrenamientos
  for each row execute function validacion.entrenamiento_cancelado();

create or replace function validacion.asistencia_validar()
returns trigger language plpgsql set search_path = public as $$
declare e record;
begin
  select fecha, cancelado into e from entrenamientos where id = new.entrenamiento_id;
  if e.cancelado then
    perform validacion.fallo('Este entrenamiento está cancelado: no se puede pasar lista.', 'asistencia_cancelado');
  end if;
  if e.fecha > validacion.hoy_madrid() then
    perform validacion.fallo('Este entrenamiento todavía no se ha celebrado: la lista se pasa ese día o después.', 'asistencia_futuro');
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists asistencia_validar on public.entrenamientos_asistencia;
create trigger asistencia_validar before insert or update on public.entrenamientos_asistencia
  for each row execute function validacion.asistencia_validar();

-- Someone who attended has no reason of absence
create or replace function validacion.asistencia_limpiar_motivo()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.asistio then
    delete from entrenamientos_motivos where entrenamiento_id = new.entrenamiento_id and jugador_id = new.jugador_id;
  end if;
  return null;
end $$;
drop trigger if exists asistencia_limpiar_motivo on public.entrenamientos_asistencia;
create trigger asistencia_limpiar_motivo after insert or update of asistio on public.entrenamientos_asistencia
  for each row execute function validacion.asistencia_limpiar_motivo();

create or replace function validacion.motivo_validar()
returns trigger language plpgsql set search_path = public as $$
begin
  new.comentario := btrim(new.comentario);
  if not validacion.texto_ok(new.comentario, 200) then
    perform validacion.fallo('El motivo no es válido (una línea, máximo 200 caracteres).', 'motivo_texto');
  end if;
  if not exists (select 1 from entrenamientos_asistencia a
                  where a.entrenamiento_id = new.entrenamiento_id and a.jugador_id = new.jugador_id and not a.asistio) then
    perform validacion.fallo('Solo se puede poner motivo a quien no asistió.', 'motivo_asistio');
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists motivo_validar on public.entrenamientos_motivos;
create trigger motivo_validar before insert or update on public.entrenamientos_motivos
  for each row execute function validacion.motivo_validar();

revoke all on all functions in schema validacion from public;
grant execute on all functions in schema validacion to authenticated, service_role;

-- ── 4. Sessions from the fixed schedule ─────────────────────────────────────
-- Creates the sessions of the next 3 weeks and keeps the future ones that were
-- not moved by hand in line with the schedule (time, place, weekdays). Sessions
-- moved, cancelled or with a list taken are never touched. Idempotent.
create or replace function public.entrenamientos_generar_todos()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_hoy   date := validacion.hoy_madrid();
  v_hasta date := validacion.hoy_madrid() + 21;
  v_temp  integer := (select id from temporadas where activa order by id desc limit 1);
begin
  perform set_config('cdt.generando_entrenamientos', 'on', true);

  -- Weekday taken out of the schedule: its future sessions go (unless already used)
  delete from entrenamientos e
   where e.fecha_prevista is not null and not e.modificado and e.fecha >= v_hoy
     and not exists (select 1 from entrenamientos_horario h where h.dia_semana = extract(isodow from e.fecha_prevista))
     and not exists (select 1 from entrenamientos_asistencia a where a.entrenamiento_id = e.id);

  -- New time or place for that weekday
  update entrenamientos e set hora = h.hora, lugar = h.lugar
    from entrenamientos_horario h
   where e.fecha_prevista is not null and not e.modificado and e.fecha >= v_hoy
     and h.dia_semana = extract(isodow from e.fecha_prevista)
     and (e.hora, e.lugar) is distinct from (h.hora, h.lugar)
     and not exists (select 1 from entrenamientos x where x.id <> e.id and x.fecha = e.fecha and x.hora = h.hora and not x.cancelado);

  -- Missing sessions (never one at the same day and time as another)
  insert into entrenamientos (temporada_id, fecha, hora, lugar, fecha_prevista)
  select v_temp, d::date, h.hora, h.lugar, d::date
    from generate_series(v_hoy, v_hasta, interval '1 day') d
    join entrenamientos_horario h on h.dia_semana = extract(isodow from d)
   where not exists (select 1 from entrenamientos x where x.fecha = d::date and x.hora = h.hora and not x.cancelado)
  on conflict (fecha_prevista) where fecha_prevista is not null do nothing;

  perform set_config('cdt.generando_entrenamientos', '', true);
end $$;

-- What the app calls when a member opens the trainings: anyone else gets nothing done
create or replace function public.entrenamientos_generar()
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.es_miembro() then
    perform public.entrenamientos_generar_todos();
  end if;
end $$;

revoke execute on function public.entrenamientos_generar_todos() from public, anon, authenticated;
revoke execute on function public.entrenamientos_generar() from public, anon;
grant execute on function public.entrenamientos_generar() to authenticated;

-- ── 5. Row Level Security ───────────────────────────────────────────────────
alter table public.entrenamientos_horario enable row level security;
alter table public.entrenamientos enable row level security;
alter table public.entrenamientos_asistencia enable row level security;
alter table public.entrenamientos_motivos enable row level security;

do $$
declare t text;
begin
  foreach t in array array['entrenamientos_horario', 'entrenamientos', 'entrenamientos_asistencia'] loop
    execute format('drop policy if exists "miembros leen" on public.%I', t);
    execute format('create policy "miembros leen" on public.%I for select to authenticated using ((select public.es_miembro()))', t);
  end loop;
  foreach t in array array['entrenamientos_horario', 'entrenamientos', 'entrenamientos_asistencia', 'entrenamientos_motivos'] loop
    execute format('drop policy if exists "admin inserta" on public.%I', t);
    execute format('drop policy if exists "admin actualiza" on public.%I', t);
    execute format('drop policy if exists "admin borra" on public.%I', t);
    execute format('create policy "admin inserta" on public.%I for insert to authenticated with check ((select public.is_admin()))', t);
    execute format('create policy "admin actualiza" on public.%I for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t);
    execute format('create policy "admin borra" on public.%I for delete to authenticated using ((select public.is_admin()))', t);
  end loop;
end $$;

drop policy if exists "directiva lee motivos" on public.entrenamientos_motivos;
create policy "directiva lee motivos" on public.entrenamientos_motivos
  for select to authenticated using ((select public.ve_motivos()));

revoke all on public.entrenamientos_horario, public.entrenamientos, public.entrenamientos_asistencia, public.entrenamientos_motivos from anon, public;
grant select, insert, update, delete on public.entrenamientos_horario, public.entrenamientos,
  public.entrenamientos_asistencia, public.entrenamientos_motivos to authenticated;
grant usage, select on sequence public.entrenamientos_horario_id_seq, public.entrenamientos_id_seq to authenticated;

-- ── 6. Club schedule: Tuesday and Friday at 20:00 (change it in the app) ────
insert into public.entrenamientos_horario (dia_semana, hora)
values (2, '20:00'), (5, '20:00')
on conflict (dia_semana) do nothing;
select public.entrenamientos_generar_todos();

-- ── 7. Scheduled job (optional): keep the next 3 weeks created ──────────────
-- The app also creates them when a member opens the trainings, so this only
-- matters if nobody opens the app for weeks.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('generar-entrenamientos', '15 4 * * *', 'select public.entrenamientos_generar_todos()');
exception when others then
  raise notice 'pg_cron no disponible (%): las sesiones se crearán al abrir la app.', sqlerrm;
end $$;
