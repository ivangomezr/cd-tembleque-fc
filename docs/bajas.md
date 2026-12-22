# Jugadores que dejan el club

Quitar a un jugador de la plantilla **no lo borra**: se marca como que ya no está en el club (`jugadores.activo = false`) desde una **fecha de baja** (`baja_fecha`).

## Qué pasa al quitarlo (Admin › Plantilla › ✕)

Se elige la **fecha de baja** (por defecto, hoy; no puede ser futura). Desde ese día no queda rastro de él:

- Deja de salir en la página de **Plantilla**, en **Estadísticas** y en los líderes de **Inicio**, y su **dorsal queda libre**. Sus goles siguen contando en los totales del equipo.
- Sale de las convocatorias, alineaciones y capitanía de los partidos **desde la fecha de baja** y de los que aún no se han jugado. Se borran sus filas vacías de estadísticas de esos partidos.
- Se borra su asistencia a los entrenamientos **desde la fecha de baja**, y ya no se le puede pasar lista esos días.
- Si jugó un partido en esa fecha o después (minutos, goles, tarjetas, eventos, MVP o candidato al MVP), la fecha se rechaza: tiene que ser posterior a ese partido.
- Pierde la capitanía, ya no se le puede convocar ni iniciar sesión con su cuenta de jugador, y deja de ver lo que es solo para el equipo.

Lo anterior a la fecha de baja se conserva y se ve **difuminado** y en gris:

- **Partidos**: ficha del partido, alineación, minuto a minuto, convocatoria y MVP de los partidos en los que estuvo.
- **Entrenamientos**: sale en la rejilla de los meses en los que todavía estaba en el equipo. Los días desde la baja aparecen como **«Fuera del equipo»** y no cuentan en su porcentaje. A partir del mes siguiente ya no aparece.
- **Su ficha** (desde Admin › Antiguos jugadores, o tocándolo en un partido): etiqueta «Ya no está en el club», y estadísticas y «Partido a partido» solo con los partidos anteriores a la baja.

## Antiguos jugadores

En **Admin › Plantilla**, debajo de la plantilla, está la lista de antiguos jugadores con:

- **Ver ficha**: sus estadísticas y su historial.
- **Fecha de baja**: cambia el día en que dejó el club (por ejemplo, si se quitó tarde de la app).
- **Reincorporar**: vuelve a la plantilla. Si su dorsal lo lleva ahora otro, vuelve sin dorsal.
- **Borrar del todo** (solo superadmin): elimina al jugador y todo su historial. No se puede deshacer.

## Base de datos

Migraciones `20261222000000_bajas_jugadores.sql` y `20261223000000_bajas_fecha.sql`; tests en `supabase/tests/bajas_jugadores.test.sql` y `supabase/tests/bajas_fecha.test.sql`. Solo un superadmin puede borrar filas de `jugadores`; un admin solo puede quitarlo de la plantilla o cambiar la fecha de baja.

También se puede cambiar la fecha desde el SQL Editor de Supabase:

```sql
update public.jugadores set baja_fecha = '2026-12-10' where nombre = 'Kiran' and activo = false;
```

# Fecha de alta (jugadores que llegan con la temporada empezada)

En **Admin › Plantilla › Editar** hay un campo opcional **Fecha de alta** (`jugadores.alta_fecha`). Vacío = está desde el principio de temporada.

- Los partidos jugados antes de esa fecha salen en su **Partido a partido** como **«Sin fichar»** y no cuentan en sus estadísticas ni en «X partidos de N».
- Los **entrenamientos** no cambian: los días que vino a prueba antes de fichar sí cuentan.
- Sale de convocatorias, alineaciones y filas vacías de estadísticas de los partidos anteriores, y no se le puede convocar para ellos.
- Si jugó un partido antes de esa fecha, se rechaza: la fecha de alta tiene que ser ese día o antes.

Migración `20261224000000_altas_jugadores.sql`; tests en `supabase/tests/altas_jugadores.test.sql`.
