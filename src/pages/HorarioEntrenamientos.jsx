import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useEntrenamientos } from '../hooks/useEntrenamientos'
import { DIAS, DIAS_CORTOS, hoyMadrid, horaCorta, fechaLarga, movidaDesde, MAX_LUGAR } from '../lib/entrenamientos'
import { messageFor } from '../lib/dbErrors'
import { haptics } from '../lib/haptics'
import AppLink from '../components/AppLink'
import Icon from '../components/Icon'
import SoloMiembros, { SoloAdmins } from '../components/SoloMiembros'

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const HORA_DEFECTO = '20:00'

/** Admins: the fixed weekly schedule and the next sessions (move, cancel, extra). */
export default function HorarioEntrenamientos() {
  const { horario, sesiones, asistencias, store, auth, miembro, cargando } = useEntrenamientos()
  const hoy = hoyMadrid()
  const navigate = useNavigate()
  const [params] = useSearchParams()

  // ── Fixed schedule form ──
  const inicial = useMemo(() => ({
    dias: Object.fromEntries(horario.map((h) => [h.dia_semana, horaCorta(h.hora)])),
    lugar: horario.find((h) => h.lugar)?.lugar || '',
  }), [horario])
  const [form, setForm] = useState(inicial)
  useEffect(() => setForm(inicial), [inicial])
  const cambiado = JSON.stringify(form) !== JSON.stringify(inicial)
  const [msgHorario, setMsgHorario] = useState({ error: '', ok: '' })
  const [guardando, setGuardando] = useState(false)

  const toggleDia = (d) => setForm((f) => {
    const dias = { ...f.dias }
    if (d in dias) delete dias[d]
    else dias[d] = Object.values(dias)[0] || HORA_DEFECTO
    return { ...f, dias }
  })

  const guardarHorario = async () => {
    setMsgHorario({ error: '', ok: '' })
    setGuardando(true)
    try {
      await store.guardarHorario(Object.entries(form.dias).map(([d, hora]) => ({ dia_semana: Number(d), hora, lugar: form.lugar })))
      haptics.success?.()
      setMsgHorario({ error: '', ok: 'Horario guardado. Las próximas sesiones ya siguen el nuevo horario.' })
    } catch (e) {
      setMsgHorario({ error: messageFor(e), ok: '' })
    } finally {
      setGuardando(false)
    }
  }

  // ── Next sessions ──
  const conLista = useMemo(() => new Set(asistencias.map((a) => a.entrenamiento_id)), [asistencias])
  const proximas = useMemo(() => sesiones.filter((s) => s.fecha >= hoy)
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || horaCorta(a.hora).localeCompare(horaCorta(b.hora))), [sesiones, hoy])
  const [editando, setEditando] = useState(() => (params.get('nuevo') ? { id: 'nueva', fecha: hoy, hora: HORA_DEFECTO, lugar: '' } : null)) // { id, fecha, hora } | { id: 'nueva', fecha, hora, lugar }
  const [error, setError] = useState('')

  const accion = async (fn) => {
    setError('')
    try { await fn(); setEditando(null) } catch (e) { setError(messageFor(e)) }
  }

  if (auth.status !== 'loading' && !miembro) return <div className="page"><SoloMiembros /></div>
  if (auth.status !== 'loading' && !auth.isAdmin) return <div className="page"><SoloAdmins /></div>
  if (cargando) return <div className="page"><div className="empty" role="status">Cargando…</div></div>

  // Plain function (not a component): the inputs keep focus while typing
  const editor = (titulo, onGuardar) => (
    <div className="tr-edit">
      <span className="tr-edit__title">{titulo}</span>
      <div className="tr-edit__fields">
        <label>Día<input className="input" type="date" value={editando.fecha} onChange={(e) => setEditando({ ...editando, fecha: e.target.value })} /></label>
        <label>Hora<input className="input" type="time" value={editando.hora} onChange={(e) => setEditando({ ...editando, hora: e.target.value })} /></label>
      </div>
      {editando.id === 'nueva' && (
        <label className="tr-edit__wide">Lugar (opcional)<input className="input" type="text" maxLength={MAX_LUGAR} value={editando.lugar} onChange={(e) => setEditando({ ...editando, lugar: e.target.value })} /></label>
      )}
      {error && <div className="alert-error" role="alert">{error}</div>}
      <div className="tr-edit__btns">
        <button type="button" className="btn btn-sm" onClick={() => { setEditando(null); setError('') }}>Cancelar</button>
        <button type="button" className="btn btn-sm btn-primary" onClick={onGuardar}>Guardar</button>
      </div>
    </div>
  )

  return (
    <div className="page trainings anim-fade">
      <AppLink className="link-more tr-back" to="/entrenamientos"><Icon name="arrow-left" /> Entrenamientos</AppLink>
      <h1 className="page-title">Días de entrenamiento</h1>

      <section className="card tr-section" aria-labelledby="tr-fijo">
        <h2 id="tr-fijo" className="tr-section__title">Horario fijo</h2>
        <div className="tr-days" role="group" aria-label="Días de la semana">
          {DIAS.map((nombre, i) => {
            const d = i + 1
            return (
              <button key={d} type="button" aria-pressed={d in form.dias} aria-label={nombre} className={d in form.dias ? 'is-on' : ''} onClick={() => toggleDia(d)}>
                {DIAS_CORTOS[i]}
              </button>
            )
          })}
        </div>
        {Object.keys(form.dias).length > 0 && (
          <div className="tr-hours">
            {Object.entries(form.dias).sort(([a], [b]) => a - b).map(([d, hora]) => (
              <label key={d}>
                <span>{DIAS[d - 1]}</span>
                <input className="input" type="time" value={hora} onChange={(e) => setForm((f) => ({ ...f, dias: { ...f.dias, [d]: e.target.value } }))} />
              </label>
            ))}
          </div>
        )}
        <label className="tr-place">
          Lugar (opcional)
          <input className="input" type="text" maxLength={MAX_LUGAR} placeholder="Campo Municipal" value={form.lugar} onChange={(e) => setForm((f) => ({ ...f, lugar: e.target.value }))} />
        </label>
        <p className="tr-muted">Cada semana se crean solas las sesiones de estos días (las próximas 3 semanas). Cambiar el horario solo afecta a las sesiones futuras que no hayas movido a mano.</p>
        {msgHorario.error && <div className="alert-error" role="alert">{msgHorario.error}</div>}
        {msgHorario.ok && <p className="tr-ok" role="status"><Icon name="check" /> {msgHorario.ok}</p>}
        <button type="button" className="btn btn-primary btn-block" onClick={guardarHorario} disabled={!cambiado || guardando}>
          {guardando ? 'Guardando…' : 'Guardar horario'}
        </button>
      </section>

      <section className="card tr-section" aria-labelledby="tr-proximas">
        <h2 id="tr-proximas" className="tr-section__title">Próximas sesiones</h2>
        {error && !editando && <div className="alert-error" role="alert">{error}</div>}
        {!proximas.length && <p className="tr-muted">No hay sesiones programadas. Elige los días del horario fijo o añade una sesión extra.</p>}
        <ul className="tr-upcoming">
          {proximas.map((s) => {
            const desde = movidaDesde(s)
            const sub = s.cancelado ? 'Cancelado' : !s.fecha_prevista ? 'Sesión extra' : desde ? `Cambiado del ${fechaLarga(desde)}` : s.modificado ? 'Hora cambiada' : 'Horario fijo'
            return (
              <li key={s.id}>
                {editando?.id === s.id ? (
                  editor(`Mover la sesión del ${fechaLarga(s.fecha)}`,
                    () => accion(() => store.moverEntrenamiento(s.id, { fecha: editando.fecha, hora: editando.hora })))
                ) : (
                  <div className={`tr-upcoming__row${s.cancelado ? ' is-cancelled' : ''}`}>
                    <AppLink to={`/entrenamientos/${s.id}`} className="tr-upcoming__info">
                      <span className="tr-upcoming__date">{capital(fechaLarga(s.fecha))} · {horaCorta(s.hora)}</span>
                      <span className={`tr-upcoming__sub${s.cancelado ? ' is-no' : !s.fecha_prevista ? ' is-extra' : ''}`}>{sub}</span>
                    </AppLink>
                    {s.cancelado ? (
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => accion(() => store.cancelarEntrenamiento(s.id, false))}>Restaurar</button>
                    ) : (
                      <>
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setError(''); setEditando({ id: s.id, fecha: s.fecha, hora: horaCorta(s.hora) }) }}>Mover</button>
                        <button type="button" className="tr-icon-btn" aria-label={s.fecha_prevista ? `Cancelar la sesión del ${fechaLarga(s.fecha)}` : `Borrar la sesión extra del ${fechaLarga(s.fecha)}`}
                          onClick={() => {
                            const msg = conLista.has(s.id) ? ' Ya tiene la lista pasada y se borrará.' : ''
                            if (!window.confirm(`${s.fecha_prevista ? '¿Cancelar' : '¿Borrar'} el entrenamiento del ${fechaLarga(s.fecha)}?${msg}`)) return
                            accion(() => (s.fecha_prevista ? store.cancelarEntrenamiento(s.id, true) : store.deleteEntrenamiento(s.id)))
                          }}>
                          <Icon name={s.fecha_prevista ? 'x' : 'trash'} size={16} strokeWidth={2.6} />
                        </button>
                      </>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      {editando?.id === 'nueva' ? (
        <section className="card tr-section">
          {editor('Añadir entrenamiento', () => accion(async () => {
            const nueva = await store.addEntrenamiento({ fecha: editando.fecha, hora: editando.hora, lugar: editando.lugar })
            // A day already gone: straight to its list
            if (nueva.fecha <= hoy) navigate(`/entrenamientos/${nueva.id}/lista`)
          }))}
          <p className="tr-muted">Puede ser un día ya pasado (por ejemplo, de noviembre): al guardarlo pasas directamente a su lista.</p>
        </section>
      ) : (
        <button type="button" className="btn btn-block tr-add" onClick={() => { setError(''); setEditando({ id: 'nueva', fecha: hoy, hora: Object.values(form.dias)[0] || HORA_DEFECTO, lugar: form.lugar }) }}>
          <Icon name="plus" /> Añadir entrenamiento (también de días pasados)
        </button>
      )}
    </div>
  )
}
