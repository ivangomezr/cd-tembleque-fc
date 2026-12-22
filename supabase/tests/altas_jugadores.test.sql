-- pgTAP: the day a player joined the club (migration 20261224000000_altas_jugadores.sql)
-- Run with:  npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

-- ── Fixtures (as postgres) ──────────────────────────────────────────────────
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a7', 'admin-alta@test.local');
select public.asignar_rol('00000000-0000-0000-0000-0000000000a7', 'admin');
insert into public.temporadas (id, nombre, "año", activa) values (870, 'Alta test', 2026, false);
insert into public.jugadores (id, nombre, posicion, dorsal) values (871, 'Hijosa Alta', 'Delantero', 71), (872, 'Otro Alta', 'Defensa', 72);
insert into public.partidos (id, temporada_id, jornada, fecha, hora, local, visitante, jugado, goles_local, goles_visitante, convocados) values
  (880, 870, 1, '2026-10-04', '17:00', 'CD Tembleque FC', 'Rival Uno', false, 0, 0, '[871, 872]'::jsonb),
  (881, 870, 2, '2026-10-25', '17:00', 'Rival Dos', 'CD Tembleque FC', false, 0, 0, '[871, 872]'::jsonb);
insert into public.estadisticas (jugador_id, partido_id, temporada_id, minutos, titular, goles) values
  (871, 880, 870, 0, false, 0), (872, 880, 870, 90, true, 0), (871, 881, 870, 90, true, 1);
update public.partidos set jugado = true where id in (880, 881);

create function pg_temp.como(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.como(text) to authenticated;
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000a7');

select ok((select alta_fecha is null from public.jugadores where id = 871), 'sin fecha de alta: está desde el principio');
select throws_ok($$ update public.jugadores set alta_fecha = '2026-10-26' where id = 871 $$, 'CD400', null,
  'no se puede poner el alta después de un partido en el que jugó');
select lives_ok($$ update public.jugadores set alta_fecha = '2026-10-21' where id = 871 $$, 'admin: pone la fecha de alta');
select is((select alta_fecha from public.jugadores where id = 871), '2026-10-21'::date, 'se guarda');

reset role;
select ok((select not convocados @> '871' from public.partidos where id = 880), 'antes del alta: sale de la convocatoria');
select is((select count(*)::int from public.estadisticas where jugador_id = 871 and partido_id = 880), 0, 'antes del alta: su fila vacía de estadísticas se borra');
select is((select goles from public.estadisticas where jugador_id = 871 and partido_id = 881), 1, 'después del alta: todo se queda');
select ok((select convocados @> '872' from public.partidos where id = 880), 'los demás no se tocan');

set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000a7');
select throws_ok($$ update public.partidos set convocados = '[871, 872]'::jsonb where id = 880 $$, 'CD400',
  'Hijosa Alta todavía no era del club ese día: no se le puede convocar.', 'no se le puede convocar antes del alta');
reset role;
insert into public.jugadores (id, nombre, posicion, dorsal, alta_fecha) values (874, 'Breve Alta', 'Defensa', 74, '2026-11-01');
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000a7');
select throws_ok($$ update public.jugadores set activo = false, baja_fecha = '2026-10-30' where id = 874 $$, 'CD400',
  'La fecha de alta tiene que ser anterior a la fecha de baja.', 'la baja no puede ser antes del alta');
select lives_ok($$ update public.jugadores set alta_fecha = null where id = 871 $$, 'se puede quitar la fecha de alta');
select lives_ok($$ insert into public.jugadores (nombre, posicion, dorsal, alta_fecha) values ('Nuevo Alta', 'Portero', 73, '2026-12-01') $$,
  'admin: crea un jugador con fecha de alta');

select * from finish();
rollback;
