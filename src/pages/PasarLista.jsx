import { useEffect, useMemo, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useEntrenamientos } from '../hooks/useEntrenamientos'
import { hoyMadrid, horaCorta, fechaLarga, MAX_MOTIVO } from '../lib/entrenamientos'
import { byDorsal, esBaja, bajaProps } from '../lib/players'
import { messageFor } from '../lib/dbErrors'
import { haptics } from '../lib/haptics'
import AppLink from '../components/AppLink'
import PlayerAvatar from '../components/PlayerAvatar'
import Icon from '../components/Icon'
import SoloMiembros, { SoloAdmins } from '../components/SoloMiembros'

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * Admins take the list of one session: everyone starts as "Asistió", tap
 * "No asistió" on whoever missed it and, optionally, write why.
 */
export default function PasarLista() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { jugadores, sesiones, asistencias, motivos, store, auth, miembro, cargando } = useEntrenamientos()
  const sesionId = Number(id)
  const sesion = sesiones.find((s) => s.id === sesionId)
  const [filas, setFilas] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  // Players in the squad, anyone who already has a record in this session, and
  // those who left the club after that day (they were still in the team then)
  const base = useMemo(() => {
    const registros = new Map(asistencias.filter((a) => a.entrenamiento_id === sesionId).map((a) => [a.jugador_id, a.asistio]))
    const fecha = sesiones.find((s) => s.id === sesionId)?.fecha
    const estaba = (j) => !esBaja(j) || registros.has(j.id) || (fecha && j.baja_fecha && j.baja_fecha > fecha)
    return jugadores.filter(estaba).sort((a, b) => Number(esBaja(a)) - Number(esBaja(b)) || byDorsal(a, b)).map((j) => ({
      jugador: j,
      asistio: registros.has(j.id) ? registros.get(j.id) : true,
      comentario: motivos.get(`${sesionId}-${j.id}`) || '',
    }))
  }, [jugadores, asistencias, motivos, sesiones, sesionId])

  useEffect(() => { if (!filas && sesion && base.length) setFilas(base) }, [filas, sesion, base])

  if (auth.status !== 'loading' && !miembro) return <div className="page"><SoloMiembros /></div>
  if (auth.status !== 'loading' && !auth.isAdmin) return <div className="page"><SoloAdmins /></div>
  if (cargando || (sesion && !filas && base.length)) return <div className="page"><div className="empty" role="status">Cargando lista…</div></div>
  if (!sesion) {
    return (
      <div className="page">
        <div className="card" style={{ textAlign: 'center' }}>
          <p style={{ marginBottom: 12 }}>No hemos encontrado este entrenamiento.</p>
          <AppLink className="btn btn-primary" to="/entrenamientos">Volver a entrenamientos</AppLink>
        </div>
      </div>
    )
  }

  const hoy = hoyMadrid()
  const bloqueo = sesion.cancelado ? 'Este entrenamiento está cancelado.' : sesion.fecha > hoy ? 'Este entrenamiento todavía no se ha celebrado: la lista se pasa ese día o después.' : ''
  const lista = filas || []
  const faltan = lista.filter((f) => !f.asistio).length
  const poner = (jid, patch) => setFilas((fs) => fs.map((f) => (f.jugador.id === jid ? { ...f, ...patch } : f)))

  const guardar = async () => {
    setError('')
    setGuardando(true)
    try {
      await store.pasarLista(sesionId, lista.map((f) => ({ jugador_id: f.jugador.id, asistio: f.asistio, comentario: f.comentario })))
      haptics.success?.()
      navigate(`/entrenamientos/${sesionId}`, { replace: true })
    } catch (e) {
      haptics.error?.()
      setError(messageFor(e))
    } finally {
      setGuardando(false)
    }
  }

  const noHubo = async () => {
    if (!window.confirm(`Se marcará el ${fechaLarga(sesion.fecha)} como cancelado y se borrará su lista, si la tenía. ¿Seguro?`)) return
    setError('')
    try {
      await store.cancelarEntrenamiento(sesionId, true)
      navigate('/entrenamientos', { replace: true })
    } catch (e) {
      setError(messageFor(e))
    }
  }

  return (
    <div className="page trainings anim-fade">
      <AppLink className="link-more tr-back" to={`/entrenamientos/${sesionId}`}><Icon name="arrow-left" /> Volver</AppLink>

      <section className="card tr-list-head">
        <div className="tr-list-head__top">
          <h1>Pasar lista</h1>
          <span className="tr-pill">Solo admins</span>
        </div>
        <p className="tr-list-head__date">{capital(fechaLarga(sesion.fecha))} · {horaCorta(sesion.hora)}</p>
        <p className="tr-muted">Todos salen como presentes. Toca «No asistió» en quien faltó y, si quieres, añade el motivo.</p>
      </section>

      {bloqueo ? (
        <div className="alert-error" role="alert">{bloqueo}</div>
      ) : (
        <>
          <ul className="card tr-roll" aria-label="Lista de jugadores">
            {lista.map((f) => (
              <li key={f.jugador.id} {...bajaProps(f.jugador, f.asistio ? '' : 'tr-roll__row--no')}>
                <div className="tr-roll__row">
                  <PlayerAvatar jugador={f.jugador} size={32} />
                  <span className="tr-roll__name">{f.jugador.nombre}</span>
                  <div className="tr-toggle" role="radiogroup" aria-label={`Asistencia de ${f.jugador.nombre}`}>
                    <button type="button" role="radio" aria-checked={f.asistio} className={f.asistio ? 'is-si' : ''}
                      onClick={() => { haptics.tap?.(); poner(f.jugador.id, { asistio: true }) }}>Asistió</button>
                    <button type="button" role="radio" aria-checked={!f.asistio} className={f.asistio ? '' : 'is-no'}
                      onClick={() => { haptics.tap?.(); poner(f.jugador.id, { asistio: false }) }}>No asistió</button>
                  </div>
                </div>
                {!f.asistio && (
                  <label className="tr-roll__why">
                    Motivo (opcional)
                    <input className="input" type="text" value={f.comentario} maxLength={MAX_MOTIVO}
                      placeholder="Ej.: trabajo, viaje, lesión…" onChange={(e) => poner(f.jugador.id, { comentario: e.target.value })} />
                  </label>
                )}
              </li>
            ))}
          </ul>

          {error && <div className="alert-error" role="alert">{error}</div>}
          <button type="button" className="btn btn-primary btn-block tr-save" onClick={guardar} disabled={guardando || !lista.length}>
            {guardando ? <><Icon name="loader" spin /> Guardando…</> : <><Icon name="check" /> Guardar · {lista.length - faltan} asistieron, {faltan} no</>}
          </button>
        </>
      )}
      {!sesion.cancelado && (
        <button type="button" className="btn btn-block tr-cancel" onClick={noHubo}>Este día no hubo entrenamiento</button>
      )}
    </div>
  )
}
