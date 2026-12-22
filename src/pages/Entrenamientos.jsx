import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useEntrenamientos } from '../hooks/useEntrenamientos'
import {
  rejillaMes, hoyMadrid, mesDe, moverMes, nombreMes, DIAS_CORTOS, isoDow, horaCorta, fechaCorta, fechaLarga,
  nombreCorto, movidaDesde, sesionParaPasarLista,
} from '../lib/entrenamientos'
import AppLink from '../components/AppLink'
import PlayerAvatar from '../components/PlayerAvatar'
import Icon from '../components/Icon'
import SoloMiembros from '../components/SoloMiembros'
import NotaBajas from '../components/NotaBajas'

const MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/

/** Cell of the grid: attended, did not attend, out of the team (he had left), list pending, or still to come. */
export function Marca({ valor, estado, conMotivo = false, size = 26 }) {
  if (valor === true) return <span className="tr-mark tr-mark--si" style={{ width: size, height: size }} role="img" aria-label="Asistió"><Icon name="check" size={Math.round(size * 0.55)} strokeWidth={3} /></span>
  if (valor === false) {
    return (
      <span className="tr-mark tr-mark--no" style={{ width: size, height: size }} role="img" aria-label={conMotivo ? 'No asistió, con motivo' : 'No asistió'}>
        <Icon name="x" size={Math.round(size * 0.48)} strokeWidth={3} />
        {conMotivo && <span className="tr-mark__dot" />}
      </span>
    )
  }
  if (valor === 'fuera') return <span className="tr-mark tr-mark--fuera" style={{ width: size, height: size }} role="img" aria-label="Fuera del equipo"><Icon name="logout" size={Math.round(size * 0.5)} strokeWidth={2.25} /></span>
  if (estado === 'futura') return <span className="tr-mark tr-mark--futura" style={{ width: size, height: size }} role="img" aria-label="Programado" />
  return <span className="tr-mark tr-mark--pend" style={{ width: size, height: size }} role="img" aria-label="Sin lista">–</span>
}

const colorPct = (p) => (p == null ? 'var(--gris-mid)' : p >= 75 ? 'var(--tr-si)' : p >= 50 ? 'var(--tr-medio)' : 'var(--tr-no)')

export default function Entrenamientos() {
  const { jugadores, sesiones, asistencias, motivos, auth, miembro, cargando, error, recargar } = useEntrenamientos()
  const [params, setParams] = useSearchParams()
  const hoy = hoyMadrid()
  const mes = MES_RE.test(params.get('mes') || '') ? params.get('mes') : mesDe(hoy)
  const irMes = (delta) => setParams({ mes: moverMes(mes, delta) }, { replace: true })

  const rejilla = useMemo(() => rejillaMes(mes, { sesiones, asistencias, jugadores, hoy }), [mes, sesiones, asistencias, jugadores, hoy])
  const pendiente = useMemo(() => (auth.isAdmin ? sesionParaPasarLista(sesiones, asistencias, hoy) : null), [auth.isAdmin, sesiones, asistencias, hoy])

  if (auth.status !== 'loading' && !miembro) return <div className="page"><SoloMiembros /></div>

  const { columnas, filas, resumen } = rejilla
  // TOTAL row: players who attended each session (only sessions with a list)
  const totales = columnas.map((_, i) => {
    const marcadas = filas.map((f) => f.celdas[i]).filter((v) => v === true || v === false)
    return marcadas.length ? { si: marcadas.filter((v) => v === true).length, lista: marcadas.length } : null
  })
  const conLista = totales.filter(Boolean)
  const mediaTotal = conLista.length ? Math.round((conLista.reduce((a, t) => a + t.si, 0) / conLista.length) * 10) / 10 : null
  const verMotivos = auth.canSeeTrainingNotes

  return (
    <div className="page trainings anim-fade">
      <header className="tr-head">
        <h1 className="page-title" style={{ margin: 0 }}>Entrenamientos</h1>
        <span className="tr-pill"><Icon name="lock" size={13} /> {auth.isPresidente ? 'Solo lectura' : 'Solo miembros'}</span>
      </header>

      {auth.isAdmin && (
        <div className="tr-actions">
          {pendiente && (
            <AppLink className="btn btn-primary" to={`/entrenamientos/${pendiente.id}/lista`}>
              <Icon name="list-check" /> Pasar lista · {fechaCorta(pendiente.fecha)}
            </AppLink>
          )}
          <AppLink className="btn btn-ghost" to="/entrenamientos/horario"><Icon name="calendar" /> Días de entrenamiento</AppLink>
          <AppLink className="btn btn-ghost" to="/entrenamientos/horario?nuevo=1"><Icon name="plus" /> Añadir entrenamiento</AppLink>
        </div>
      )}

      <div className="tr-month card" role="group" aria-label="Mes">
        <button type="button" className="tr-month__btn" onClick={() => irMes(-1)} aria-label="Mes anterior"><Icon name="chevron-left" size={20} /></button>
        <h2 aria-live="polite">{nombreMes(mes)}</h2>
        <button type="button" className="tr-month__btn" onClick={() => irMes(1)} aria-label="Mes siguiente"><Icon name="chevron-right" size={20} /></button>
      </div>

      {error && <div className="alert-error" role="alert">{error} <button type="button" className="btn btn-sm btn-ghost" onClick={recargar}>Reintentar</button></div>}

      <dl className="tr-summary">
        <div><dt>Sesiones</dt><dd>{resumen.sesiones}</dd></div>
        <div><dt>Asistencia media</dt><dd>{resumen.media == null ? '–' : `${resumen.media}%`}</dd></div>
        <div>
          <dt>{resumen.proxima ? `Próximo · ${horaCorta(resumen.proxima.hora)}` : 'Próximo'}</dt>
          <dd>{resumen.proxima ? fechaCorta(resumen.proxima.fecha) : '–'}</dd>
        </div>
      </dl>

      {cargando ? (
        <div className="empty" role="status">Cargando entrenamientos…</div>
      ) : !columnas.length ? (
        <div className="card empty">No hay entrenamientos en {nombreMes(mes).toLowerCase()}.</div>
      ) : (
        <section className="card tr-grid-card" aria-label={`Asistencia de ${nombreMes(mes)}`}>
          <div className="tr-grid-scroll">
            <table className="tr-grid">
              <thead>
                <tr>
                  <th scope="col" className="tr-grid__name">Jugador</th>
                  {columnas.map((c) => {
                    const desde = movidaDesde(c)
                    return (
                      <th key={c.id} scope="col" className={desde ? 'tr-grid__moved' : ''}>
                        <AppLink to={`/entrenamientos/${c.id}`} title={desde ? `Movido del ${fechaLarga(desde)}` : fechaLarga(c.fecha)}
                          aria-label={`${fechaLarga(c.fecha)}${desde ? `, movido del ${fechaLarga(desde)}` : ''}`}>
                          <span>{DIAS_CORTOS[isoDow(c.fecha) - 1]}{desde ? '*' : ''}</span>
                          <b>{Number(c.fecha.slice(8))}</b>
                        </AppLink>
                      </th>
                    )
                  })}
                  <th scope="col" className="tr-grid__pct">Mes</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <tr key={f.jugador.id} className={f.baja ? 'is-baja' : undefined} title={f.baja ? 'Ya no está en el club' : undefined}>
                    <th scope="row" className="tr-grid__name">
                      <AppLink to={`/jugadores/${f.jugador.id}?tab=entrenos`}>
                        <PlayerAvatar jugador={f.jugador} size={28} />
                        <span>{nombreCorto(f.jugador.nombre)}</span>
                      </AppLink>
                    </th>
                    {f.celdas.map((v, i) => (
                      <td key={columnas[i].id}>
                        <Marca valor={v} estado={columnas[i].estado} conMotivo={verMotivos && v === false && motivos.has(`${columnas[i].id}-${f.jugador.id}`)} />
                      </td>
                    ))}
                    <td className="tr-grid__pct" style={{ color: colorPct(f.pct) }}>{f.pct == null ? '–' : `${f.pct}%`}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="tr-grid__total">
                  <th scope="row" className="tr-grid__name">Total</th>
                  {totales.map((t, i) => (
                    <td key={columnas[i].id} title={t == null ? 'Sin lista' : `${t.si} de ${t.lista} jugadores`}
                      aria-label={t == null ? 'Sin lista' : `${t.si} asistieron`}>
                      {t == null ? '–' : t.si}
                    </td>
                  ))}
                  <td className="tr-grid__pct" title="Media de jugadores por entrenamiento">{mediaTotal == null ? '–' : <><small>Ø</small> {mediaTotal.toLocaleString('es-ES')}</>}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {filas.some((f) => f.baja) && <NotaBajas jugadores={filas.map((f) => f.jugador)} />}
      <ul className="tr-legend" aria-label="Leyenda">
        <li><Marca valor size={14} /> Asistió</li>
        <li><Marca valor={false} size={14} /> No asistió</li>
        {verMotivos && <li><span className="tr-legend__dot" /> Con motivo</li>}
        <li><Marca valor={null} estado="pendiente" size={14} /> Sin lista</li>
        <li><Marca valor={null} estado="futura" size={14} /> Programado</li>
        {filas.some((f) => f.celdas.includes('fuera')) && <li><Marca valor="fuera" size={14} /> Fuera del equipo</li>}
        {columnas.some(movidaDesde) && <li className="tr-legend__moved">* Cambiado de día</li>}
      </ul>
      <p className="tr-hint">Toca un día para ver quién faltó{verMotivos ? ' y por qué' : ''}. Toca un jugador para ver su calendario.</p>
    </div>
  )
}
