-- pgTAP: players who leave the club (migration 20261222000000_bajas_jugadores.sql)
-- Run with:  npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(24);

-- ── Fixtures (as postgres) ──────────────────────────────────────────────────
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'admin-bajas@test.local'),
  ('00000000-0000-0000-0000-0000000000b2', 'super-bajas@test.local'),
  ('00000000-0000-0000-0000-0000000000b3', 'jugador-801@test.local'),
  ('00000000-0000-0000-0000-0000000000b4', 'jugador-802@test.local');
insert into public.temporadas (id, nombre, "año", activa) values (800, 'Bajas test', extract(year from current_date)::int, false);
insert into public.jugadores (id, nombre, posicion, dorsal, capitania) values
  (801, 'Kiran Baja', 'Delantero', 9, 1), (802, 'Sigue Dos', 'Defensa', 82, null), (803, 'Sigue Tres', 'Portero', 83, null);
insert into public.jugadores_privado (jugador_id, estado_desc) values (802, 'Nota privada');
insert into public.partidos (id, temporada_id, jornada, fecha, hora, local, visitante, jugado, goles_local, goles_visitante, convocados) values
  (820, 800, 1, current_date - 10, '17:00', 'CD Tembleque FC', 'Rival B', false, 0, 0, '[801, 802, 803]'),
  (821, 800, 2, current_date + 10, '17:00', 'Rival C', 'CD Tembleque FC', false, 0, 0, '[801, 802, 803]');
insert into public.alineaciones (partido_id, formacion, jugadores) values
  (820, '4-4-2', '[{"linea":0,"posicion":0,"jugador_id":803},{"linea":3,"posicion":0,"jugador_id":801}]'),
  (821, '4-4-2', '[{"linea":0,"posicion":0,"jugador_id":803},{"linea":3,"posicion":0,"jugador_id":801}]');
insert into public.estadisticas (jugador_id, partido_id, temporada_id, minutos, titular, goles) values (801, 820, 800, 90, true, 1);
update public.partidos set jugado = true, goles_local = 1 where id = 820;
update public.partidos set capitan_id = 801 where id = 821;
select public.asignar_rol('00000000-0000-0000-0000-0000000000b1', 'admin');
select public.asignar_rol('00000000-0000-0000-0000-0000000000b2', 'superadmin');
select public.asignar_rol('00000000-0000-0000-0000-0000000000b3', 'jugador', 801);
select public.asignar_rol('00000000-0000-0000-0000-0000000000b4', 'jugador', 802);

create function pg_temp.como(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.como(text) to authenticated, anon;

-- ── Before: the player is a member ──────────────────────────────────────────
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000b3');
select is(public.es_miembro(), true, 'jugador en la plantilla: es miembro');
select is((select count(*)::int from public.jugadores_privado where jugador_id = 802), 1, 'jugador en la plantilla: lee datos privados');

-- ── An admin marks him as gone ──────────────────────────────────────────────
select pg_temp.como('00000000-0000-0000-0000-0000000000b1');
select lives_ok($$ update public.jugadores set activo = false where id = 801 $$, 'admin: da de baja a un jugador');
reset role;
select is((select baja_fecha from public.jugadores where id = 801), validacion.hoy_madrid(), 'se guarda el día de la baja');
select is((select capitania from public.jugadores where id = 801), null, 'pierde la capitanía del club');
select is((select count(*)::int from public.jugadores where id = 801), 1, 'el jugador no se borra');

-- History stays
select is((select goles from public.estadisticas where jugador_id = 801 and partido_id = 820), 1, 'sus estadísticas se conservan');
select ok((select convocados @> '801' from public.partidos where id = 820), 'sigue en la convocatoria del partido jugado');
select ok((select jugadores @> '[{"jugador_id":801}]' from public.alineaciones where partido_id = 820), 'sigue en la alineación del partido jugado');

-- Matches still to be played
select ok((select not convocados @> '801' from public.partidos where id = 821), 'sale de la convocatoria del próximo partido');
select ok((select not jugadores @> '[{"jugador_id":801}]' from public.alineaciones where partido_id = 821), 'sale de la alineación del próximo partido');
select is((select capitan_id from public.partidos where id = 821), null, 'y deja de ser el capitán de ese partido');

-- Anyone sees it (public column)
set local role anon;
select pg_temp.como(null);
select is((select baja_fecha from public.jugadores where id = 801), (now() at time zone 'Europe/Madrid')::date, 'visitante: lee la fecha de la baja');
reset role;

-- ── After: number free, no new call-ups ─────────────────────────────────────
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1');
select lives_ok($$ insert into public.jugadores (id, nombre, posicion, dorsal) values (804, 'Nuevo Nueve', 'Delantero', 9) $$, 'su dorsal queda libre');
select throws_ok($$ update public.partidos set convocados = '[801, 802, 803]' where id = 821 $$, 'CD400',
  'Kiran Baja ya no está en el club: no se le puede convocar.', 'no se puede convocar a quien está de baja');
select lives_ok($$ update public.partidos set convocados = '[801, 802, 803, 804]' where id = 820 $$, 'las convocatorias antiguas con él se pueden seguir editando');

-- The old player account is no longer a member
select pg_temp.como('00000000-0000-0000-0000-0000000000b3');
select is(public.es_miembro(), false, 'cuenta de un jugador de baja: ya no es miembro');
select is((select count(*)::int from public.jugadores_privado), 0, 'cuenta de un jugador de baja: no lee datos privados');
select pg_temp.como('00000000-0000-0000-0000-0000000000b4');
select is(public.es_miembro(), true, 'los demás jugadores siguen siendo miembros');

-- ── Coming back ─────────────────────────────────────────────────────────────
select pg_temp.como('00000000-0000-0000-0000-0000000000b1');
select throws_ok($$ update public.jugadores set activo = true where id = 801 $$, '23505', null, 'no vuelve con un dorsal que ya lleva otro');
select lives_ok($$ update public.jugadores set activo = true, dorsal = null where id = 801 $$, 'vuelve sin dorsal');
reset role;
select is((select baja_fecha from public.jugadores where id = 801), null, 'al volver se borra la fecha de baja');

-- ── Deleting for good: superadmin only ──────────────────────────────────────
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1');
delete from public.jugadores where id = 804;
reset role;
select is((select count(*)::int from public.jugadores where id = 804), 1, 'un admin no puede borrar un jugador del todo');
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000b2');
select lives_ok($$ delete from public.jugadores where id = 804 $$, 'superadmin: borra un jugador del todo');
reset role;

select * from finish();
rollback;
