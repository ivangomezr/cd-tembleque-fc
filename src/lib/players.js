/**
 * Player helpers shared by the squad page and the player page (pure, no I/O).
 */
import { matchResult, ourScore, rivalName } from './match'

export const POSICIONES = ['Portero', 'Defensa', 'Centrocampista', 'Delantero']
export const POS_CLASS = { Portero: 'pos-portero', Defensa: 'pos-defensa', Centrocampista: 'pos-centrocampista', Delantero: 'pos-delantero' }
export const POS_CORTA = { Portero: 'POR', Defensa: 'DEF', Centrocampista: 'MED', Delantero: 'DEL' }

export const ESTADOS = {
  disponible: { icono: null, label: 'Disponible', color: null },
  lesionado: { icono: 'first-aid', label: 'Lesionado', color: '#c0392b' },
  duda: { icono: 'help-circle', label: 'Duda', color: '#a86b00' },
  sancionado: { icono: 'ban', label: 'Sancionado', color: '#c0392b' },
  baja: { icono: 'zzz', label: 'Baja', color: '#5f6b7a' },
}

/**
 * Players who left the club stay in the database (activo = false) so their
 * history is kept; the app shows them faded wherever they appear.
 */
export const esBaja = (j) => j?.activo === false
export const enPlantilla = (j) => !!j && j.activo !== false
/** 'Ya no está en el club (desde el 22 de diciembre de 2026)' */
export function textoBaja(j) {
  if (!esBaja(j)) return ''
  const d = j.baja_fecha ? new Date(`${j.baja_fecha}T12:00:00Z`) : null
  const desde = d && !Number.isNaN(d.getTime()) ? ` (desde el ${d.toLocaleDateString('es-ES', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' })})` : ''
  return `Ya no está en el club${desde}`
}
/** Was he in the squad on that day ('YYYY-MM-DD')? From the day he left, he was not. */
export const enEquipoEl = (j, fecha) => !esBaja(j) || !j.baja_fecha || !fecha || String(fecha).slice(0, 10) < j.baja_fecha
/** Had he joined the club by that day? (no alta_fecha: since the start of the season) */
export const fichadoEl = (j, fecha) => !j?.alta_fecha || !fecha || String(fecha).slice(0, 10) >= j.alta_fecha
/** Props for the element that shows a player: faded class + tooltip when he left. */
export const bajaProps = (j, clase = '') => (esBaja(j) ? { className: `${clase} is-baja`.trim(), title: textoBaja(j) } : clase ? { className: clase } : {})

/** By shirt number (players without one go last, then by name). */
/** Squad captaincy (jugadores.capitania). */
export const CAPITANIA = {
  1: { label: 'Primer capitán', corto: '1er capitán' },
  2: { label: 'Segundo capitán', corto: '2º capitán' },
}

/**
 * Starters ordered for the "captain of the match" picker: first captains, then
 * second captains, then everyone else (by number). The first one is the suggestion.
 */
export function candidatosCapitan(titularesIds = [], jugadores = []) {
  const rango = (j) => (j.capitania === 1 ? 0 : j.capitania === 2 ? 1 : 2)
  return jugadores
    .filter((j) => titularesIds.includes(j.id))
    .sort((a, b) => rango(a) - rango(b) || (a.dorsal ?? 99) - (b.dorsal ?? 99))
}

export const byDorsal = (a, b) =>
  (a.dorsal ?? 1000) - (b.dorsal ?? 1000) || String(a.nombre).localeCompare(String(b.nombre), 'es')

/** "Iván Gómez Ruiz" → { first: 'Iván', last: 'Gómez Ruiz' }; single names go in `last`. */
export function splitName(nombre = '') {
  const parts = String(nombre).trim().split(/\s+/).filter(Boolean)
  if (parts.length < 2) return { first: '', last: parts[0] || '' }
  return { first: parts[0], last: parts.slice(1).join(' ') }
}

export const initials = (n = '?') => String(n).split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?'

/**
 * One row per played match of the season, newest first. Matches he wasn't called up
 * for are included too, with rol 'no convocado'.
 * @returns {Array<{ partido, stat, rol: 'titular'|'suplente'|'sin minutos'|'convocado'|'no convocado', resultado, nuestros, rivales, rival, mvp }>}
 */
export function playerMatchLog(jugadorId, partidos = [], stats = [], { alta = null } = {}) {
  return partidos
    .filter((p) => p.jugado)
    .map((p) => {
      const { nuestros, rivales } = ourScore(p)
      const base = { partido: p, resultado: matchResult(p), nuestros, rivales, rival: rivalName(p) }
      // Played before he joined the club: it doesn't count for him
      if (alta && String(p.fecha).slice(0, 10) < alta) return { ...base, stat: null, rol: 'sin fichar', mvp: false }
      const stat = stats.find((s) => s.partido_id === p.id && s.jugador_id === jugadorId) || null
      const convocado = !!stat || (p.convocados || []).map(Number).includes(jugadorId)
      const minutos = stat?.minutos || 0
      const rol = !convocado ? 'no convocado' : stat?.titular ? 'titular' : minutos > 0 ? 'suplente' : stat ? 'sin minutos' : 'convocado'
      return { ...base, stat, rol, mvp: p.mvp_jugador_id === jugadorId }
    })
    .sort((a, b) => String(b.partido.fecha).localeCompare(String(a.partido.fecha)))
}

/** Position of the player in the squad for a stat (1 = best), or null when he has none. */
export function rankIn(totales, jugadorId, key) {
  const me = totales.find((j) => j.id === jugadorId)
  if (!me || !(me[key] > 0)) return null
  return 1 + totales.filter((j) => j[key] > me[key]).length
}
