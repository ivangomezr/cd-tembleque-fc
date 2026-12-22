-- pgTAP: the day a player left the club (migration 20261223000000_bajas_fecha.sql)
-- Run with:  npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(17);

-- ── Fixtures (as postgres) ──────────────────────────────────────────────────
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'admin-fecha@test.local');
select public.asignar_rol('00000000-0000-0000-0000-0000000000f1', 'admin');
insert into public.temporadas (id, nombre, "año", activa) values (850, 'Fecha baja test', extract(year from current_date)::int, false);
insert into public.jugadores (id, nombre, posicion, dorsal) values
  (851, 'Kiran Fecha', 'Delantero', 51), (852, 'Sigue Fecha', 'Defensa', 52), (853, 'Portero Fecha', 'Portero', 53);
create temp table d as select (now() at time zone 'Europe/Madrid')::date as hoy;
grant select on d to authenticated;

insert into public.partidos (id, temporada_id, jornada, fecha, hora, local, visitante, jugado, goles_local, goles_visitante, convocados)
select 860, 850, 1, hoy - 20, '17:00', 'CD Tembleque FC', 'Rival Uno', false, 0, 0, '[851, 852, 853]'::jsonb from d union all
select 861, 850, 2, hoy - 5,  '17:00', 'Rival Dos', 'CD Tembleque FC', false, 0, 0, '[851, 852, 853]'::jsonb from d union all
select 862, 850, 3, hoy - 3,  '17:00', 'CD Tembleque FC', 'Rival Tres', false, 0, 0, '[851, 852, 853]'::jsonb from d;
insert into public.estadisticas (jugador_id, partido_id, temporada_id, minutos, titular, goles) values
  (851, 860, 850, 90, true, 1), (851, 861, 850, 0, false, 0), (851, 862, 850, 30, false, 0), (852, 861, 850, 90, true, 0);
update public.partidos set jugado = true where id in (860, 861, 862);

insert into public.entrenamientos (id, fecha, hora) select 8601, hoy - 20, '20:00'::time from d union all select 8602, hoy - 5, '20:00'::time from d;
insert into public.entrenamientos_asistencia (entrenamiento_id, jugador_id, asistio) values (8601, 851, true), (8602, 851, false), (8602, 852, true);

create function pg_temp.como(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.como(text) to authenticated;

set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000f1');

-- ── He played 3 days ago: the date has to be later ──────────────────────────
select throws_ok($$ update public.jugadores set activo = false, baja_fecha = (select hoy - 10 from d) where id = 851 $$, 'CD400', null,
  'no se puede dar de baja antes de un partido en el que jugó');
select throws_ok($$ update public.jugadores set activo = false, baja_fecha = (select hoy + 1 from d) where id = 851 $$, 'CD400',
  'La fecha de baja no puede ser posterior a hoy.', 'la fecha de baja no puede ser futura');

-- (the 30 minutes in match 862 were a mistake)
reset role;
update public.estadisticas set minutos = 0 where jugador_id = 851 and partido_id = 862;
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000f1');

select lives_ok($$ update public.jugadores set activo = false, baja_fecha = (select hoy - 10 from d) where id = 851 $$, 'admin: da de baja con una fecha pasada');
reset role;
select is((select baja_fecha from public.jugadores where id = 851), (select hoy - 10 from d), 'se guarda la fecha elegida');

-- Before that day: everything stays
select is((select goles from public.estadisticas where jugador_id = 851 and partido_id = 860), 1, 'antes de la baja: sus estadísticas se quedan');
select ok((select convocados @> '851' from public.partidos where id = 860), 'antes de la baja: sigue en la convocatoria');
select is((select count(*)::int from public.entrenamientos_asistencia where jugador_id = 851 and entrenamiento_id = 8601), 1, 'antes de la baja: su asistencia se queda');

-- From that day: no trace
select ok((select not convocados @> '851' from public.partidos where id = 861), 'desde la baja: sale de las convocatorias de partidos ya jugados');
select ok((select not convocados @> '851' from public.partidos where id = 862), 'desde la baja: también del partido donde tenía 0 minutos');
select is((select count(*)::int from public.estadisticas where jugador_id = 851 and partido_id in (861, 862)), 0, 'desde la baja: sus filas vacías de estadísticas se borran');
select is((select count(*)::int from public.estadisticas where jugador_id = 852 and partido_id = 861), 1, 'las de los demás no se tocan');
select is((select count(*)::int from public.entrenamientos_asistencia where jugador_id = 851 and entrenamiento_id = 8602), 0, 'desde la baja: su asistencia a entrenamientos se borra');

select throws_ok($$ insert into public.entrenamientos_asistencia (entrenamiento_id, jugador_id, asistio) values (8602, 851, true) $$, 'CD400',
  'Kiran Fecha ya no estaba en el equipo ese día.', 'no se le puede pasar lista desde el día de la baja');

-- Changing the date
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000f1');
select throws_ok($$ update public.jugadores set baja_fecha = (select hoy - 25 from d) where id = 851 $$, 'CD400', null,
  'no se puede adelantar la baja a antes de un partido en el que marcó');
select lives_ok($$ update public.jugadores set baja_fecha = (select hoy - 8 from d) where id = 851 $$, 'se puede cambiar la fecha de baja');

-- Back in the squad
select lives_ok($$ update public.jugadores set activo = true where id = 851 $$, 'admin: lo reincorpora');
reset role;
select is((select baja_fecha from public.jugadores where id = 851), null, 'al volver no tiene fecha de baja');

select * from finish();
rollback;
