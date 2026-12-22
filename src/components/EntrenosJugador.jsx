import { useMemo, useState } from 'react'
import { useEntrenamientos } from '../hooks/useEntrenamientos'
import {
  calendarioMes, resumenJugador, indexarAsistencias, hoyMadrid, mesDe, moverMes, nombreMes, fechaLarga, fechaCorta,
  isoDow, DIAS_CORTOS, sumarDias,
} from '../lib/entrenamientos'
import { esBaja, enEquipoEl } from '../lib/players'
import AppLink from './AppLink'
import Icon from './Icon'
import SoloMiembros from './SoloMiembros'

const colorPct = (p) => (p == null ? 'var(--gris-mid)' : p >= 75 ? 'var(--tr-si)' : p >= 50 ? 'var(--tr-medio)' : 'var(--tr-no)')
const ETIQUETA = { si: 'asistió', no: 'no asistió', prog: 'entrenamiento programado', pend: 'entrenamiento sin lista', partido: 'partido', fuera: 'ya no estaba en el equipo' }

/** "Entrenos" tab of a player's page: season and month attendance, and a month calendar. */
export default function EntrenosJugador({ jugador }) {
  const { sesiones, asistencias, motivos, partidos, auth, miembro, cargando, error } = useEntrenamientos()
  const hoy = hoyMadrid()
  // A player who left: his last month in the team, and nothing from the day he left
  const ultimoDia = esBaja(jugador) && jugador.baja_fecha ? sumarDias(jugador.baja_fecha, -1) : null
  const [mes, setMes] = useState(mesDe(ultimoDia && ultimoDia < hoy ? ultimoDia : hoy))
  const enEquipo = (fecha) => enEquipoEl(jugador, fecha)

  const datos = useMemo(() => {
    const idx = indexarAsistencias(asistencias)
    const vivas = sesiones.filter((s) => !s.cancelado)
    const todasDelMes = vivas.filter((s) => mesDe(s.fecha) === mes)
    const delMes = todasDelMes.filter((s) => enEquipo(s.fecha))
    const porDia = new Map()
    for (const s of todasDelMes) {
      if (!enEquipo(s.fecha)) { if (!porDia.has(s.fecha)) porDia.set(s.fecha, { tipo: 'fuera', sesion: s }); continue }
      const v = idx.get(s.id)?.get(jugador.id)
      const tipo = v === true ? 'si' : v === false ? 'no' : s.fecha > hoy ? 'prog' : idx.has(s.id) ? null : 'pend'
      if (tipo && !porDia.has(s.fecha)) porDia.set(s.fecha, { tipo, sesion: s, motivo: v === false })
    }
    for (const p of partidos) {
      if (p.fecha && mesDe(p.fecha) === mes && enEquipo(p.fecha) && !porDia.has(p.fecha)) porDia.set(p.fecha, { tipo: 'partido', partido: p })
    }
    const faltas = delMes.filter((s) => idx.get(s.id)?.get(jugador.id) === false).sort((a, b) => a.fecha.localeCompare(b.fecha))
    return {
      temporada: resumenJugador(jugador.id, sesiones.filter((s) => enEquipo(s.fecha)), idx),
      mes: resumenJugador(jugador.id, delMes, idx),
      porDia,
      faltas,
    }
  }, [sesiones, asistencias, partidos, jugador, mes, hoy])

  if (auth.status !== 'loading' && !miembro) return <SoloMiembros />
  if (cargando) return <div className="empty" role="status">Cargando entrenamientos…</div>
  if (error) return <div className="alert-error" role="alert">{error}</div>

  const verMotivos = auth.canSeeTrainingNotes
  const { temporada, porDia, faltas } = datos

  return (
    <div className="tr-player">
      <dl className="tr-player__stats">
        <div><dd style={{ color: colorPct(temporada.pct) }}>{temporada.pct == null ? '–' : `${temporada.pct}%`}</dd><dt>Temporada</dt><span>{temporada.total ? `${temporada.asistidos} de ${temporada.total}` : 'sin listas'}</span></div>
        <div><dd style={{ color: colorPct(datos.mes.pct) }}>{datos.mes.pct == null ? '–' : `${datos.mes.pct}%`}</dd><dt>{nombreMes(mes).split(' ')[0]}</dt><span>{datos.mes.total ? `${datos.mes.asistidos} de ${datos.mes.total}` : 'sin listas'}</span></div>
        <div><dd>{temporada.mejorRacha}</dd><dt>Mejor racha</dt><span>seguidos</span></div>
      </dl>

      <section className="card tr-cal" aria-label={`Calendario de ${nombreMes(mes)}`}>
        <div className="tr-cal__head">
          <button type="button" className="tr-month__btn" onClick={() => setMes(moverMes(mes, -1))} aria-label="Mes anterior"><Icon name="chevron-left" size={20} /></button>
          <h3 aria-live="polite">{nombreMes(mes)}</h3>
          <button type="button" className="tr-month__btn" onClick={() => setMes(moverMes(mes, 1))} aria-label="Mes siguiente"><Icon name="chevron-right" size={20} /></button>
        </div>
        <div className="tr-cal__grid">
          {DIAS_CORTOS.map((d) => <span key={d} className="tr-cal__dow" aria-hidden="true">{d}</span>)}
          {calendarioMes(mes).map((fecha, i) => {
            if (!fecha) return <span key={`v${i}`} className="tr-cal__day tr-cal__day--empty" />
            const info = porDia.get(fecha)
            const dia = Number(fecha.slice(8))
            const finde = isoDow(fecha) >= 6
            const conMotivo = verMotivos && info?.tipo === 'no' && motivos.has(`${info.sesion.id}-${jugador.id}`)
            const label = `${fechaLarga(fecha)}${info ? `: ${ETIQUETA[info.tipo]}` : ''}`
            const contenido = info?.tipo === 'partido'
              ? <Icon name="ball" size={18} />
              : <>{dia}{conMotivo && <span className="tr-mark__dot" />}</>
            const cls = `tr-cal__day${info ? ` tr-cal__day--${info.tipo}` : ''}${finde && !info ? ' tr-cal__day--weekend' : ''}${fecha === hoy ? ' tr-cal__day--today' : ''}`
            if (info?.sesion) return <AppLink key={fecha} to={`/entrenamientos/${info.sesion.id}`} className={cls} aria-label={label}>{contenido}</AppLink>
            if (info?.partido) return <AppLink key={fecha} to={`/partido/${info.partido.id}`} className={cls} aria-label={label}>{contenido}</AppLink>
            return <span key={fecha} className={cls} aria-label={label}>{dia}</span>
          })}
        </div>
        <ul className="tr-legend tr-legend--cal" aria-label="Leyenda">
          <li><span className="tr-cal__key tr-cal__day--si" /> Asistió</li>
          <li><span className="tr-cal__key tr-cal__day--no" /> No asistió</li>
          <li><span className="tr-cal__key tr-cal__day--prog" /> Programado</li>
          <li><span className="tr-cal__key tr-cal__day--pend" /> Sin lista</li>
          <li><span className="tr-cal__key tr-cal__day--partido" /> Partido</li>
          {esBaja(jugador) && <li><span className="tr-cal__key tr-cal__day--fuera" /> Fuera del equipo</li>}
        </ul>
      </section>

      <section className="card tr-section" aria-labelledby="tr-faltas">
        <h3 id="tr-faltas" className="tr-section__title">Faltas de {nombreMes(mes).split(' ')[0].toLowerCase()}</h3>
        {!faltas.length ? (
          <p className="tr-muted">{datos.mes.total ? 'No ha faltado a ningún entrenamiento este mes.' : 'Todavía no hay listas este mes.'}</p>
        ) : (
          <ul className="tr-faltas">
            {faltas.map((s) => {
              const motivo = verMotivos ? motivos.get(`${s.id}-${jugador.id}`) : null
              return (
                <li key={s.id}>
                  <AppLink to={`/entrenamientos/${s.id}`}>{fechaCorta(s.fecha)}</AppLink>
                  {verMotivos && <span className={motivo ? '' : 'tr-absent__why--none'}>{motivo ? `«${motivo}»` : 'Sin motivo'}</span>}
                </li>
              )
            })}
          </ul>
        )}
        {!verMotivos && faltas.length > 0 && <p className="tr-note"><Icon name="lock" /> Los motivos solo los ven la directiva y el presidente.</p>}
      </section>
    </div>
  )
}
