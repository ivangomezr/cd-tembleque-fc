# Jugadores que dejan el club

Quitar a un jugador de la plantilla **no lo borra**: se marca como que ya no está en el club (`jugadores.activo = false`, con la fecha en `baja_fecha`).

## Qué pasa al quitarlo (Admin › Plantilla › ✕)

- Deja de salir en la página de **Plantilla** y su **dorsal queda libre**.
- Se conserva todo su historial: partidos, goles, asistencias, tarjetas, minutos, alineaciones, línea de tiempo, MVP y entrenamientos.
- Donde aparezca (ficha del partido, alineación, minuto a minuto, convocatorias, MVP, estadísticas, inicio, entrenamientos) se ve **difuminado** y en gris, con el aviso «Difuminados: jugadores que ya no están en el club».
- Su ficha sigue existiendo, con la etiqueta «Ya no está en el club» y la fecha.
- Sale de las convocatorias y alineaciones de los partidos **que aún no se han jugado** (salvo que ya tenga eventos o estadísticas en uno) y pierde la capitanía.
- Ya no se le puede convocar, ni iniciar sesión con su cuenta de jugador, y deja de ver lo que es solo para el equipo (entrenamientos, notas privadas).

## Antiguos jugadores

En **Admin › Plantilla**, debajo de la plantilla, está la lista de antiguos jugadores con:

- **Ver ficha**: sus estadísticas y su historial.
- **Reincorporar**: vuelve a la plantilla. Si su dorsal lo lleva ahora otro, vuelve sin dorsal.
- **Borrar del todo** (solo superadmin): elimina al jugador y todo su historial. No se puede deshacer.

## Base de datos

Migración `supabase/migrations/20261222000000_bajas_jugadores.sql`; tests en `supabase/tests/bajas_jugadores.test.sql`. Solo un superadmin puede borrar filas de `jugadores`; un admin solo puede quitarlo de la plantilla.
