# Entrenamientos (asistencia)

Solo para el equipo: jugadores, directiva y presidente. Un visitante sin sesión no ve el apartado y la base de datos no le devuelve nada (RLS).

## Quién ve qué

| | Ver sesiones y asistencia de todos | Ver los motivos de las faltas | Pasar lista, mover, cancelar, horario |
| --- | :---: | :---: | :---: |
| Visitante (sin sesión) | — | — | — |
| Jugador | ✓ | — | — |
| Presidente | ✓ | ✓ | — |
| Admin / superadmin | ✓ | ✓ | ✓ |

El **presidente** es un rol de solo lectura: ve lo mismo que la directiva, pero no tiene botones de editar ni panel de Admin, y la base de datos le rechaza cualquier cambio (también en partidos, plantilla, etc.). Se le crea la cuenta como a un admin, con el rol `presidente` (ver [auth.md](auth.md)).

## Cómo funciona

- **Horario fijo** (Entrenamientos › Días de entrenamiento): los días de la semana, la hora de cada uno y el lugar. La migración lo deja en **martes y viernes a las 20:00**.
- **Sesiones**: se crean solas las de las **próximas 3 semanas** cada vez que un miembro abre los entrenamientos (y cada día a las 4:15 si Cron está activo). Si cambias el horario, las sesiones futuras que no hayas tocado se ajustan; las pasadas no cambian.
- **Mover una sesión** (otro día u otra hora): esa sesión ya no la toca el horario fijo. En la tabla del mes sale marcada con `*` y en su detalle pone qué día estaba prevista.
- **Cancelar**: la sesión desaparece de la tabla y no cuenta para los porcentajes. Si tenía lista, se borra. Se puede restaurar.
- **Añadir un entrenamiento** (también de días pasados, por ejemplo de noviembre): fuera del horario fijo. Si el día ya pasó, al guardarlo se abre su lista. Estos sí se pueden borrar.
- **Pasar lista**: todos salen como «Asistió»; se toca «No asistió» en quien faltó y, si se quiere, se escribe el motivo (opcional, máximo 200 caracteres). Solo se puede pasar lista el mismo día o después. Si alguien pasa a «Asistió», su motivo se borra.
- **Porcentajes**: solo cuentan las sesiones con lista pasada y no canceladas. «Mejor racha» = entrenamientos seguidos sin faltar.

## Pantallas

- `/entrenamientos`: tabla del mes (jugadores × sesiones) con el % de cada uno. Toca un día para ver el detalle o un jugador para su calendario.
- `/entrenamientos/:id`: quién asistió y quién no (con el motivo, si lo puedes ver).
- `/entrenamientos/:id/lista`: pasar o corregir la lista (admins).
- `/entrenamientos/horario`: horario fijo y próximas sesiones: mover, cancelar, restaurar y añadir entrenamientos, también de días pasados (admins).
- Ficha del jugador › pestaña **Entrenos** (solo con sesión iniciada; un visitante ve la ficha como siempre, sin pestañas): % de la temporada y del mes, mejor racha, calendario del mes y faltas.

## Base de datos

Migración `supabase/migrations/20261210000000_entrenamientos.sql`; tests en `supabase/tests/entrenamientos.test.sql`.

- `entrenamientos_horario`, `entrenamientos`, `entrenamientos_asistencia`: los lee cualquier miembro (`es_miembro()`).
- `entrenamientos_motivos`: solo admins y presidente (`ve_motivos()`).
- Solo los admins escriben (`is_admin()`). Las reglas (no pasar lista de una sesión futura o cancelada, no borrar sesiones del horario fijo, no dos sesiones el mismo día a la misma hora…) también las comprueba la base de datos.
- `entrenamientos_generar()` crea las sesiones; la app la llama al abrir los entrenamientos.

## Probar en local sin Supabase

Sin las variables de Supabase la app guarda todo en el navegador. Cuentas de prueba: `admin@local` / `admin` (superadmin), `presidente@local` / `presidente` (presidente) y cualquier jugador con el PIN `123456`.
