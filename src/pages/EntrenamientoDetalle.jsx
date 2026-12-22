import { useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useEntrenamientos } from '../hooks/useEntrenamientos'
import { hoyMadrid, horaCorta, fechaLarga, estadoSesion, movidaDesde, nombreCorto } from '../lib/entrenamientos'
import { byDorsal, bajaProps } from '../lib/players'
import AppLink from '../components/AppLink'
import PlayerAvatar from '../components/PlayerAvatar'
import Icon from '../components/Icon'
import SoloMiembros from '../components/SoloMiembros'

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1)

export default function EntrenamientoDetalle() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { jugadores, sesiones, asistencias, motivos, auth, miembro, cargando, error } = useEntrenamientos()
  const sesion = sesiones.find((s) => s.id === Number(id))
  const hoy = hoyMadrid()

  const lista = useMemo(() => {
    const registros = asistencias.filter((a) => a.entrenamiento_id === Number(id))
    const porId = new Map(jugadores.map((j) => [j.id, j]))
    const conJugador = registros.map((r) => ({ ...r, jugador: porId.get(r.jugador_id) })).filter((r) => r.jugador)
    const orden = (a, b) => byDorsal(a.jugador, b.jugador)
    return {
      hay: registros.length > 0,
      si: conJugador.filter((r) => r.asistio).sort(orden),
      no: conJugador.filter((r) => !r.asistio).sort(orden),
    }
  }, [asistencias, jugadores, id])

  if (auth.status !== 'loading' && !miembro) return <div className="page"><SoloMiembros /></div>
  if (cargando) return <div className="page"><div className="empty" role="status">Cargando entrenamiento…</div></div>
  if (!sesion) {
    return (
      <div className="page">
        <div className="card" style={{ textAlign: 'center' }}>
          <p style={{ marginBottom: 12 }}>{error || 'No hemos encontrado este entrenamiento.'}</p>
          <AppLink className="btn btn-primary" to="/entrenamientos">Volver a entrenamientos</AppLink>
        </div>
      </div>
    )
  }

  const estado = estadoSesion(sesion, { hoy, conLista: lista.hay })
  const desde = movidaDesde(sesion)
  const verMotivos = auth.canSeeTrainingNotes
  const puedeLista = auth.isAdmin && !sesion.cancelado && sesion.fecha <= hoy

  return (
    <div className="page trainings anim-fade">
      <button type="button" className="link-more tr-back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/entrenamientos'))}>
        <Icon name="arrow-left" /> Volver
      </button>

      <section className="tr-hero" aria-labelledby="tr-fecha">
        <span className="tr-hero__kicker">
          Entrenamiento · {horaCorta(sesion.hora)}{sesion.lugar ? ` · ${sesion.lugar}` : ''}
        </span>
        <h1 id="tr-fecha">{capital(fechaLarga(sesion.fecha))}</h1>
        {desde && <p className="tr-hero__note"><Icon name="calendar" /> Cambiado de día: estaba previsto el {fechaLarga(desde)}.</p>}
        {estado === 'cancelada' && <p className="tr-hero__note tr-hero__note--warn"><Icon name="ban" /> Cancelado: no hubo entrenamiento.</p>}
        {estado === 'futura' && <p className="tr-hero__note"><Icon name="clock" /> Programado. La lista se pasa ese día.</p>}
        {lista.hay && (
          <dl className="tr-hero__counts">
            <div><dd>{lista.si.length}</dd><dt>Asistieron</dt></div>
            <div><dd>{lista.no.length}</dd><dt>No asistieron</dt></div>
          </dl>
        )}
      </section>

      {estado === 'pendiente' && (
        <div className="card tr-empty-list">
          <p>Todavía no se ha pasado lista de este entrenamiento.</p>
        </div>
      )}

      {lista.hay && (
        <>
          <section className="card tr-section" aria-labelledby="tr-no">
            <h2 id="tr-no" className="tr-section__title tr-section__title--no">No asistieron</h2>
            {!lista.no.length ? (
              <p className="tr-muted">Vinieron todos.</p>
            ) : (
              <ul className="tr-absent">
                {lista.no.map((r) => {
                  const motivo = verMotivos ? motivos.get(`${sesion.id}-${r.jugador_id}`) : null
                  return (
                    <li key={r.jugador_id} {...bajaProps(r.jugador)}>
                      <PlayerAvatar jugador={r.jugador} size={34} />
                      <div>
                        <AppLink to={`/jugadores/${r.jugador_id}?tab=entrenos`} className="tr-absent__name">{r.jugador.nombre}</AppLink>
                        {verMotivos && (motivo ? <span className="tr-absent__why">«{motivo}»</span> : <span className="tr-absent__why tr-absent__why--none">Sin motivo</span>)}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
            {!verMotivos && lista.no.length > 0 && (
              <p className="tr-note"><Icon name="lock" /> Los motivos solo los ven la directiva y el presidente.</p>
            )}
          </section>

          <section className="card tr-section" aria-labelledby="tr-si">
            <h2 id="tr-si" className="tr-section__title tr-section__title--si">Asistieron · {lista.si.length}</h2>
            <ul className="tr-chips">
              {lista.si.map((r) => (
                <li key={r.jugador_id} {...bajaProps(r.jugador)}><AppLink to={`/jugadores/${r.jugador_id}?tab=entrenos`}>{nombreCorto(r.jugador.nombre)}</AppLink></li>
              ))}
            </ul>
          </section>
        </>
      )}

      {puedeLista && (
        <AppLink className="btn btn-primary btn-block" to={`/entrenamientos/${sesion.id}/lista`}>
          <Icon name={lista.hay ? 'pencil' : 'list-check'} /> {lista.hay ? 'Editar lista' : 'Pasar lista'}
        </AppLink>
      )}
      {auth.isAdmin && (
        <AppLink className="btn btn-ghost btn-block" style={{ marginTop: 10 }} to="/entrenamientos/horario">
          <Icon name="calendar" /> Mover o cancelar entrenamientos
        </AppLink>
      )}
    </div>
  )
}
