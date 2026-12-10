-- pgTAP: trainings and the read-only "presidente" role (migration 20261210000000_entrenamientos.sql)
-- Run with:  npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(40);

-- ── Fixtures (as postgres) ──────────────────────────────────────────────────
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'admin-entrenos@test.local'),
  ('00000000-0000-0000-0000-0000000000e2', 'jugador-entrenos@test.local'),
  ('00000000-0000-0000-0000-0000000000e3', 'presidente@test.local');
insert into auth.users (id, is_anonymous) values ('00000000-0000-0000-0000-0000000000e4', true);
insert into public.jugadores (id, nombre, posicion, dorsal) values
  (701, 'Entreno Uno', 'Defensa', 71), (702, 'Entreno Dos', 'Delantero', 72);
select public.asignar_rol('00000000-0000-0000-0000-0000000000e1', 'admin');
select public.asignar_rol('00000000-0000-0000-0000-0000000000e2', 'jugador', 701);
select public.asignar_rol('00000000-0000-0000-0000-0000000000e3', 'presidente', null, 'Presidente');

create function pg_temp.como(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.como(text) to authenticated, anon;

-- Sessions to work with: a past one and a future one, both extra
insert into public.entrenamientos (id, fecha, hora, lugar) values
  (7001, validacion.hoy_madrid() - 3, '19:00', 'Campo'),
  (7002, validacion.hoy_madrid() + 2, '07:00', 'Campo'),
  (7003, validacion.hoy_madrid() - 5, '19:00', 'Campo');
insert into public.entrenamientos_asistencia (entrenamiento_id, jugador_id, asistio) values (7001, 701, true), (7001, 702, false);
insert into public.entrenamientos_motivos (entrenamiento_id, jugador_id, comentario) values (7001, 702, 'Trabajo');

-- ── Fixed schedule and generated sessions ───────────────────────────────────
select is((select array_agg(dia_semana order by dia_semana) from public.entrenamientos_horario), array[2, 5]::smallint[],
  'horario fijo: martes y viernes');
select is((select count(*)::int from public.entrenamientos where fecha_prevista is not null),
  (select count(*)::int from generate_series(validacion.hoy_madrid(), validacion.hoy_madrid() + 21, interval '1 day') d where extract(isodow from d) in (2, 5)),
  'se crean las sesiones de martes y viernes de las próximas 3 semanas');
select is((select count(*)::int from public.entrenamientos where fecha_prevista is not null and hora <> '20:00'), 0, 'a las 20:00');

-- ── Visitors and sessions without a role see nothing ────────────────────────
set local role anon;
select pg_temp.como(null);
select throws_ok($$ select count(*) from public.entrenamientos $$, '42501', null, 'visitante: no puede leer entrenamientos');
select throws_ok($$ select count(*) from public.entrenamientos_asistencia $$, '42501', null, 'visitante: no puede leer la asistencia');
select throws_ok($$ select public.entrenamientos_generar() $$, '42501', null, 'visitante: no puede generar sesiones');
reset role;

set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000e4');
select is((select count(*)::int from public.entrenamientos), 0, 'votante anónimo: no ve ninguna sesión');
select is((select count(*)::int from public.entrenamientos_asistencia), 0, 'votante anónimo: no ve la asistencia');
select is(public.es_miembro(), false, 'votante anónimo: no es miembro');

-- ── Players: attendance of everyone, no reasons, no writes ──────────────────
select pg_temp.como('00000000-0000-0000-0000-0000000000e2');
select is(public.es_miembro(), true, 'jugador: es miembro');
select ok((select count(*) from public.entrenamientos) >= 3, 'jugador: ve las sesiones');
select is((select count(*)::int from public.entrenamientos_asistencia where entrenamiento_id = 7001), 2, 'jugador: ve la asistencia de todo el equipo');
select is((select count(*)::int from public.entrenamientos_motivos), 0, 'jugador: no ve los motivos');
select throws_ok($$ insert into public.entrenamientos (fecha, hora) values (validacion.hoy_madrid(), '10:00') $$, '42501', null, 'jugador: no crea sesiones');
select throws_ok($$ insert into public.entrenamientos_asistencia (entrenamiento_id, jugador_id, asistio) values (7003, 701, true) $$, '42501', null, 'jugador: no pasa lista');
select lives_ok($$ select public.entrenamientos_generar() $$, 'jugador: abrir la app genera las sesiones sin error');
update public.entrenamientos_asistencia set asistio = true where entrenamiento_id = 7001 and jugador_id = 702;
reset role;
select is((select asistio from public.entrenamientos_asistencia where entrenamiento_id = 7001 and jugador_id = 702), false, 'jugador: no puede cambiar la asistencia');

-- ── President: reads everything, writes nothing ─────────────────────────────
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000e3');
select is(public.mi_rol()::text, 'presidente', 'presidente: rol asignado');
select is(public.is_admin(), false, 'presidente: no es admin');
select is((select comentario from public.entrenamientos_motivos where entrenamiento_id = 7001 and jugador_id = 702), 'Trabajo', 'presidente: lee los motivos');
select ok((select count(*) from public.jugadores_privado) >= 0, 'presidente: puede leer los datos privados de los jugadores');
select throws_ok($$ insert into public.entrenamientos_asistencia (entrenamiento_id, jugador_id, asistio) values (7003, 701, true) $$, '42501', null, 'presidente: no pasa lista');
select throws_ok($$ insert into public.partidos (temporada_id, fecha, local, visitante) values (null, current_date, 'A', 'B') $$, '42501', null, 'presidente: no crea partidos');
update public.entrenamientos set cancelado = true where id = 7002;
delete from public.entrenamientos where id = 7002;
update public.jugadores set nombre = 'Cambiado' where id = 701;
reset role;
select is((select cancelado from public.entrenamientos where id = 7002), false, 'presidente: no cancela sesiones');
select is((select nombre from public.jugadores where id = 701), 'Entreno Uno', 'presidente: no edita jugadores');

-- ── Admins: lists, reasons and the rules of the database ────────────────────
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000e1');
select lives_ok($$ insert into public.entrenamientos_asistencia (entrenamiento_id, jugador_id, asistio) values (7003, 701, false), (7003, 702, true) $$, 'admin: pasa lista de una sesión ya celebrada');
select lives_ok($$ insert into public.entrenamientos_motivos (entrenamiento_id, jugador_id, comentario) values (7003, 701, '  Viaje  ') $$, 'admin: añade un motivo');
select throws_ok($$ insert into public.entrenamientos_motivos (entrenamiento_id, jugador_id, comentario) values (7003, 702, 'x') $$, 'CD400',
  'Solo se puede poner motivo a quien no asistió.', 'no hay motivo para quien asistió');
select throws_ok($$ insert into public.entrenamientos_asistencia (entrenamiento_id, jugador_id, asistio) values (7002, 701, true) $$, 'CD400', null,
  'no se pasa lista de un entrenamiento que aún no se ha celebrado');
update public.entrenamientos_asistencia set asistio = true where entrenamiento_id = 7003 and jugador_id = 701;
select is((select count(*)::int from public.entrenamientos_motivos where entrenamiento_id = 7003), 0, 'si pasa a «asistió», el motivo se borra');

update public.entrenamientos set cancelado = true where id = 7003;
select is((select count(*)::int from public.entrenamientos_asistencia where entrenamiento_id = 7003), 0, 'cancelar la sesión borra su lista');
select throws_ok($$ insert into public.entrenamientos_asistencia (entrenamiento_id, jugador_id, asistio) values (7003, 701, true) $$, 'CD400',
  'Este entrenamiento está cancelado: no se puede pasar lista.', 'no se pasa lista de una sesión cancelada');

select throws_ok($$ update public.entrenamientos set fecha = validacion.hoy_madrid() + 5 where id = 7001 $$, 'CD400', null,
  'una sesión con la lista pasada no se mueve al futuro');

-- Moving a fixed session: it stays where it was put
select throws_ok(format($$ delete from public.entrenamientos where id = %s $$,
  (select id from public.entrenamientos where fecha_prevista is not null order by fecha limit 1)), 'CD400', null, 'las sesiones del horario fijo no se borran');
update public.entrenamientos set fecha = fecha + 1, hora = '19:30'
 where id = (select id from public.entrenamientos where fecha_prevista is not null and fecha > validacion.hoy_madrid() order by fecha limit 1);
select is((select count(*)::int from public.entrenamientos where modificado), 1, 'mover una sesión la marca como modificada');

-- Changing the schedule: untouched future sessions follow it, the moved one does not
update public.entrenamientos_horario set hora = '21:00', lugar = 'Pabellón' where dia_semana in (2, 5);
select public.entrenamientos_generar();
select is((select count(*)::int from public.entrenamientos where fecha_prevista is not null and not modificado and fecha >= validacion.hoy_madrid() and hora <> '21:00'), 0,
  'las sesiones futuras siguen el nuevo horario');
select is((select hora::text from public.entrenamientos where modificado), '19:30:00', 'la sesión movida a mano se queda como está');

delete from public.entrenamientos_horario where dia_semana = 5;
select public.entrenamientos_generar();
select is((select count(*)::int from public.entrenamientos where fecha_prevista is not null and not modificado and fecha >= validacion.hoy_madrid()
            and extract(isodow from fecha_prevista) = 5), 0, 'quitar el viernes del horario quita sus sesiones futuras');

select lives_ok($$ delete from public.entrenamientos where id = 7002 $$, 'admin: borra una sesión extra');
select throws_ok($$ insert into public.entrenamientos (fecha, hora) values (validacion.hoy_madrid() - 3, '19:00') $$, '23505', null,
  'no puede haber dos sesiones el mismo día a la misma hora');
reset role;

select * from finish();
rollback;
