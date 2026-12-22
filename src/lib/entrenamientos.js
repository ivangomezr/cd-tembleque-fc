/**
 * Trainings: fixed weekly schedule, sessions and attendance (pure, no I/O).
 *
 * Same rules as the database (migration 20261210000000_entrenamientos.sql).
 * Dates are 'YYYY-MM-DD' strings in Madrid time; times 'HH:MM' (or 'HH:MM:SS'
 * as Postgres returns them). Details: docs/entrenamientos.md.
 */
import { ValidationError, textoOk, isIsoDate, isHora } from './validation'
import { byDorsal, esBaja, enEquipoEl } from './players'

export const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'] // index = ISO weekday - 1
export const DIAS_CORTOS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
/** How far ahead the fixed schedule creates sessions (same as the database). */
export const HORIZONTE_DIAS = 21
export const MAX_LUGAR = 80
export const MAX_MOTIVO = 200

const fail = (message, field) => { throw new ValidationError(message, field) }
const pad = (n) => String(n).padStart(2, '0')
const asUTC = (fecha) => new Date(`${fecha}T12:00:00Z`)
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`

/** Today in Madrid, as 'YYYY-MM-DD'. */
export const hoyMadrid = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)

/** ISO weekday: 1 = lunes … 7 = domingo. */
export const isoDow = (fecha) => ((asUTC(fecha).getUTCDay() + 6) % 7) + 1
export const sumarDias = (fecha, n) => { const d = asUTC(fecha); d.setUTCDate(d.getUTCDate() + n); return ymd(d) }
export const horaCorta = (hora) => String(hora || '').slice(0, 5)
export const mesDe = (fecha) => String(fecha).slice(0, 7)

/** '2026-12' → '2027-01' (delta months). */
export function moverMes(mes, delta) {
  const [y, m] = mes.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
}

const fmt = (fecha, opts) => asUTC(fecha).toLocaleDateString('es-ES', { timeZone: 'UTC', ...opts })
/** 'jueves 10 de diciembre' */
export const fechaLarga = (fecha) => fmt(fecha, { weekday: 'long', day: 'numeric', month: 'long' })
/** 'jue 10' */
export const fechaCorta = (fecha) => fmt(fecha, { weekday: 'short', day: 'numeric' }).replace('.', '')
/** 'Diciembre 2026' */
export const nombreMes = (mes) => {
  const s = fmt(`${mes}-01`, { month: 'long', year: 'numeric' }).replace(' de ', ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** 'Iván Gómez Ruiz' → 'I. Gómez Ruiz' (one-word names stay as they are). */
export function nombreCorto(nombre = '') {
  const [a, ...r] = String(nombre).trim().split(/\s+/)
  return r.length ? `${a[0]}. ${r.join(' ')}` : a || ''
}

/** Session moved by hand to another day: the day it was planned for, else null. */
export const movidaDesde = (s) => (s?.fecha_prevista && s.fecha !== s.fecha_prevista ? s.fecha_prevista : null)

const porFechaHora = (a, b) => a.fecha.localeCompare(b.fecha) || horaCorta(a.hora).localeCompare(horaCorta(b.hora))

/**
 * What the fixed schedule asks for, given the sessions that exist (mirror of
 * entrenamientos_generar_todos in the database; used in local mode).
 * @param conLista Set of session ids that already have attendance
 * @returns {{ crear: object[], borrar: number[], actualizar: {id, hora, lugar}[] }}
 */
export function planificarSesiones(horario = [], sesiones = [], { hoy, conLista = new Set(), horizonte = HORIZONTE_DIAS } = {}) {
  const porDia = new Map(horario.map((h) => [Number(h.dia_semana), h]))
  const auto = (s) => s.fecha_prevista && !s.modificado && s.fecha >= hoy
  const borrar = sesiones.filter((s) => auto(s) && !porDia.has(isoDow(s.fecha_prevista)) && !conLista.has(s.id)).map((s) => s.id)
  const quedan = sesiones.filter((s) => !borrar.includes(s.id))
  const ocupada = (fecha, hora, menos) => quedan.some((x) => x.id !== menos && x.fecha === fecha && horaCorta(x.hora) === horaCorta(hora) && !x.cancelado)

  const actualizar = []
  for (const s of quedan) {
    const h = auto(s) && porDia.get(isoDow(s.fecha_prevista))
    if (!h) continue
    const lugar = h.lugar || null
    if ((horaCorta(s.hora) !== horaCorta(h.hora) || (s.lugar || null) !== lugar) && !ocupada(s.fecha, h.hora, s.id)) {
      actualizar.push({ id: s.id, hora: horaCorta(h.hora), lugar })
    }
  }

  const previstas = new Set(quedan.map((s) => s.fecha_prevista).filter(Boolean))
  const crear = []
  for (let i = 0; i <= horizonte; i++) {
    const fecha = sumarDias(hoy, i)
    const h = porDia.get(isoDow(fecha))
    if (!h || previstas.has(fecha) || ocupada(fecha, h.hora)) continue
    crear.push({ fecha, hora: horaCorta(h.hora), lugar: h.lugar || null, fecha_prevista: fecha, modificado: false, cancelado: false })
  }
  return { crear, borrar, actualizar }
}

/** 'cancelada' | 'futura' | 'pendiente' (already held, no list yet) | 'celebrada' */
export function estadoSesion(sesion, { hoy, conLista = false } = {}) {
  if (sesion.cancelado) return 'cancelada'
  if (sesion.fecha > hoy) return 'futura'
  return conLista ? 'celebrada' : 'pendiente'
}

/** Map entrenamiento_id → Map jugador_id → asistio */
export function indexarAsistencias(asistencias = []) {
  const idx = new Map()
  for (const a of asistencias) {
    if (!idx.has(a.entrenamiento_id)) idx.set(a.entrenamiento_id, new Map())
    idx.get(a.entrenamiento_id).set(a.jugador_id, !!a.asistio)
  }
  return idx
}

const pct = (n, total) => (total ? Math.round((100 * n) / total) : null)

/**
 * Attendance of one player over some sessions. Only sessions with his record
 * count (cancelled ones and lists not taken yet do not).
 * @returns {{ asistidos, total, pct, mejorRacha, rachaActual }}
 */
export function resumenJugador(jugadorId, sesiones = [], asistencias = []) {
  const idx = asistencias instanceof Map ? asistencias : indexarAsistencias(asistencias)
  let asistidos = 0, total = 0, racha = 0, mejorRacha = 0
  for (const s of [...sesiones].sort(porFechaHora)) {
    if (s.cancelado) continue
    const v = idx.get(s.id)?.get(jugadorId)
    if (v === undefined) continue
    total++
    if (v) { asistidos++; racha++; mejorRacha = Math.max(mejorRacha, racha) } else racha = 0
  }
  return { asistidos, total, pct: pct(asistidos, total), mejorRacha, rachaActual: racha }
}

/**
 * Month grid: one column per session of the month (not cancelled), one row per
 * player in the squad, plus those who left the club but were still in it on
 * some session of the month (flag `baja`). Cells: true (attended) | false (did
 * not) | null (no record) | 'fuera' (he had already left the club that day).
 */
export function rejillaMes(mes, { sesiones = [], asistencias = [], jugadores = [], hoy } = {}) {
  const idx = indexarAsistencias(asistencias)
  const columnas = sesiones.filter((s) => mesDe(s.fecha) === mes && !s.cancelado).sort(porFechaHora)
    .map((s) => ({ ...s, estado: estadoSesion(s, { hoy, conLista: idx.has(s.id) }) }))
  const conRegistro = (j) => columnas.some((s) => idx.get(s.id)?.has(j.id))
  const estuvo = (j) => !esBaja(j) || (j.baja_fecha ? columnas.some((s) => enEquipoEl(j, s.fecha)) : conRegistro(j))
  const filas = jugadores.filter(estuvo)
    .sort((a, b) => Number(esBaja(a)) - Number(esBaja(b)) || byDorsal(a, b)).map((j) => {
      const celdas = columnas.map((s) => (enEquipoEl(j, s.fecha) ? idx.get(s.id)?.get(j.id) ?? null : 'fuera'))
      const r = resumenJugador(j.id, columnas.filter((s) => enEquipoEl(j, s.fecha)), idx)
      return { jugador: j, baja: esBaja(j), celdas, asistidos: r.asistidos, total: r.total, pct: r.pct }
    })
  let presentes = 0, registros = 0
  for (const f of filas) { presentes += f.asistidos; registros += f.total }
  const proxima = sesiones.filter((s) => !s.cancelado && s.fecha >= hoy).sort(porFechaHora)[0] || null
  return {
    columnas,
    filas,
    resumen: {
      sesiones: columnas.length,
      celebradas: columnas.filter((c) => c.estado === 'celebrada').length,
      media: pct(presentes, registros),
      proxima,
    },
  }
}

/** Days of a month for a calendar that starts on Monday: null pads the first and last week. */
export function calendarioMes(mes) {
  const primero = `${mes}-01`
  const dias = []
  for (let i = 1; i < isoDow(primero); i++) dias.push(null)
  for (let f = primero; mesDe(f) === mes; f = sumarDias(f, 1)) dias.push(f)
  while (dias.length % 7) dias.push(null)
  return dias
}

/** Session the admin probably wants to take the list of: the last one already held without a list. */
export function sesionParaPasarLista(sesiones = [], asistencias = [], hoy) {
  const conLista = new Set(asistencias.map((a) => a.entrenamiento_id))
  return sesiones.filter((s) => !s.cancelado && s.fecha <= hoy && !conLista.has(s.id)).sort(porFechaHora).pop() || null
}

// ── Validation (same rules as the database) ─────────────────────────────────
const lugarLimpio = (lugar) => {
  const l = String(lugar ?? '').trim()
  if (!l) return null
  if (!textoOk(l, MAX_LUGAR)) fail(`El lugar admite como máximo ${MAX_LUGAR} caracteres, en una línea.`, 'lugar')
  return l
}

/** Fixed schedule: [{ dia_semana, hora, lugar }], one entry per weekday. */
export function validarHorario(dias = []) {
  const vistos = new Set()
  return dias.map((d) => {
    const dia = Number(d.dia_semana)
    if (!Number.isInteger(dia) || dia < 1 || dia > 7) fail('Día de la semana no válido.', 'dia_semana')
    if (vistos.has(dia)) fail(`El ${DIAS[dia - 1].toLowerCase()} está repetido.`, 'dia_semana')
    vistos.add(dia)
    if (!isHora(d.hora)) fail(`Pon la hora del ${DIAS[dia - 1].toLowerCase()} (HH:MM).`, 'hora')
    return { dia_semana: dia, hora: horaCorta(d.hora), lugar: lugarLimpio(d.lugar) }
  })
}

/** One session (extra, or moved). */
export function validarSesion(s, { sesiones = [], id = null } = {}) {
  if (!isIsoDate(s.fecha)) fail('Elige el día.', 'fecha')
  if (!isHora(s.hora)) fail('Pon la hora (HH:MM).', 'hora')
  const hora = horaCorta(s.hora)
  if (sesiones.some((x) => x.id !== id && !x.cancelado && x.fecha === s.fecha && horaCorta(x.hora) === hora)) {
    fail('Ya hay un entrenamiento ese día a esa hora.', 'hora')
  }
  return { fecha: s.fecha, hora, lugar: lugarLimpio(s.lugar) }
}

/**
 * List of one session: [{ jugador_id, asistio, comentario }]. The reason is
 * optional and only for those who did not attend.
 */
export function validarLista(filas = [], { sesion, hoy } = {}) {
  if (!sesion) fail('Este entrenamiento ya no existe. Recarga la página.')
  if (sesion.cancelado) fail('Este entrenamiento está cancelado: no se puede pasar lista.')
  if (sesion.fecha > hoy) fail('Este entrenamiento todavía no se ha celebrado: la lista se pasa ese día o después.')
  if (!filas.length) fail('No hay jugadores en la lista.')
  return filas.map((f) => {
    const asistio = !!f.asistio
    const comentario = asistio ? null : (String(f.comentario ?? '').trim() || null)
    if (comentario && !textoOk(comentario, MAX_MOTIVO)) fail(`El motivo admite como máximo ${MAX_MOTIVO} caracteres, en una línea.`, 'comentario')
    return { jugador_id: Number(f.jugador_id), asistio, comentario }
  })
}
