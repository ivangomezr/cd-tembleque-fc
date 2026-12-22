import { describe, it, expect } from 'vitest'
import {
  hoyMadrid, isoDow, sumarDias, moverMes, nombreMes, fechaCorta, planificarSesiones, estadoSesion, resumenJugador,
  rejillaMes, calendarioMes, sesionParaPasarLista, validarHorario, validarSesion, validarLista, HORIZONTE_DIAS,
} from '../entrenamientos'

const HORARIO = [{ dia_semana: 2, hora: '20:00:00', lugar: null }, { dia_semana: 5, hora: '20:00:00', lugar: null }]
const ses = (id, fecha, extra = {}) => ({ id, fecha, hora: '20:00:00', lugar: null, fecha_prevista: fecha, modificado: false, cancelado: false, ...extra })

describe('fechas', () => {
  it('hoy en Madrid, también de madrugada en UTC', () => {
    expect(hoyMadrid(new Date('2026-12-09T23:30:00Z'))).toBe('2026-12-10')
    expect(hoyMadrid(new Date('2026-07-09T22:30:00Z'))).toBe('2026-07-10')
  })
  it('día de la semana ISO, sumar días y meses', () => {
    expect(isoDow('2026-12-01')).toBe(2) // martes
    expect(isoDow('2026-12-06')).toBe(7) // domingo
    expect(sumarDias('2026-12-30', 3)).toBe('2027-01-02')
    expect(moverMes('2026-12', 1)).toBe('2027-01')
    expect(moverMes('2027-01', -1)).toBe('2026-12')
    expect(nombreMes('2026-12')).toBe('Diciembre 2026')
    expect(fechaCorta('2026-12-15')).toBe('mar 15')
  })
  it('calendario que empieza en lunes', () => {
    const d = calendarioMes('2026-12')
    expect(d.length % 7).toBe(0)
    expect(d[0]).toBeNull() // lunes 30 de noviembre: fuera del mes
    expect(d[1]).toBe('2026-12-01')
    expect(d.filter(Boolean)).toHaveLength(31)
  })
})

describe('planificarSesiones (horario fijo)', () => {
  it('crea martes y viernes de las próximas 3 semanas', () => {
    const { crear } = planificarSesiones(HORARIO, [], { hoy: '2026-12-10' })
    expect(crear.map((s) => s.fecha)).toEqual(['2026-12-11', '2026-12-15', '2026-12-18', '2026-12-22', '2026-12-25', '2026-12-29'])
    expect(crear[0]).toMatchObject({ hora: '20:00', fecha_prevista: '2026-12-11', modificado: false })
    expect(sumarDias('2026-12-10', HORIZONTE_DIAS)).toBe('2026-12-31')
  })
  it('no repite las que ya existen, ni las movidas o canceladas', () => {
    const sesiones = [ses(1, '2026-12-11'), ses(2, '2026-12-16', { fecha_prevista: '2026-12-15', modificado: true }), ses(3, '2026-12-18', { cancelado: true })]
    const { crear } = planificarSesiones(HORARIO, sesiones, { hoy: '2026-12-10', horizonte: 8 })
    expect(crear.map((s) => s.fecha)).toEqual([])
  })
  it('un nuevo horario cambia las futuras sin tocar las movidas ni las pasadas', () => {
    const nuevo = [{ dia_semana: 2, hora: '21:00', lugar: 'Pabellón' }]
    const sesiones = [ses(1, '2026-12-08'), ses(2, '2026-12-15'), ses(3, '2026-12-11'), ses(4, '2026-12-23', { fecha_prevista: '2026-12-22', modificado: true }), ses(5, '2026-12-18')]
    const { borrar, actualizar } = planificarSesiones(nuevo, sesiones, { hoy: '2026-12-10', conLista: new Set([5]) })
    expect(borrar).toEqual([3]) // viernes sin lista; el 18 tiene lista y se queda
    expect(actualizar).toEqual([{ id: 2, hora: '21:00', lugar: 'Pabellón' }])
  })
  it('no crea una sesión encima de otra a la misma hora', () => {
    const extra = { id: 9, fecha: '2026-12-11', hora: '20:00', fecha_prevista: null, modificado: false, cancelado: false }
    const { crear } = planificarSesiones(HORARIO, [extra], { hoy: '2026-12-10', horizonte: 2 })
    expect(crear).toEqual([])
  })
})

describe('asistencia', () => {
  const sesiones = [ses(1, '2026-12-01'), ses(2, '2026-12-04'), ses(3, '2026-12-08', { cancelado: true }), ses(4, '2026-12-11'), ses(5, '2026-12-15')]
  const asistencias = [
    { entrenamiento_id: 1, jugador_id: 7, asistio: true }, { entrenamiento_id: 2, jugador_id: 7, asistio: true },
    { entrenamiento_id: 4, jugador_id: 7, asistio: false },
    { entrenamiento_id: 1, jugador_id: 8, asistio: false }, { entrenamiento_id: 2, jugador_id: 8, asistio: true }, { entrenamiento_id: 4, jugador_id: 8, asistio: true },
  ]
  const jugadores = [{ id: 8, nombre: 'B', dorsal: 9 }, { id: 7, nombre: 'A', dorsal: 3 }, { id: 6, nombre: 'Baja', dorsal: 1, activo: false }]

  it('resumen de un jugador: %, mejor racha y racha actual', () => {
    expect(resumenJugador(7, sesiones, asistencias)).toEqual({ asistidos: 2, total: 3, pct: 67, mejorRacha: 2, rachaActual: 0 })
    expect(resumenJugador(8, sesiones, asistencias)).toMatchObject({ asistidos: 2, total: 3, rachaActual: 2 })
    expect(resumenJugador(99, sesiones, asistencias)).toMatchObject({ total: 0, pct: null })
  })
  it('rejilla del mes: columnas sin las canceladas, jugadores activos por dorsal', () => {
    const r = rejillaMes('2026-12', { sesiones, asistencias, jugadores, hoy: '2026-12-12' })
    expect(r.columnas.map((c) => c.id)).toEqual([1, 2, 4, 5])
    expect(r.columnas.map((c) => c.estado)).toEqual(['celebrada', 'celebrada', 'celebrada', 'futura'])
    expect(r.filas.map((f) => f.jugador.id)).toEqual([7, 8])
    expect(r.filas[0].celdas).toEqual([true, true, false, null])
    expect(r.filas[0].pct).toBe(67)
    expect(r.resumen).toMatchObject({ sesiones: 4, celebradas: 3, media: 67 })
    expect(r.resumen.proxima.id).toBe(5)
  })
  it('rejilla: quien ya no está en el club sale solo en los meses en que tiene registros', () => {
    const conBaja = [...jugadores, { id: 5, nombre: 'Kiran', dorsal: 2, activo: false }]
    const asis = [...asistencias, { entrenamiento_id: 1, jugador_id: 5, asistio: true }]
    const dic = rejillaMes('2026-12', { sesiones, asistencias: asis, jugadores: conBaja, hoy: '2026-12-12' })
    expect(dic.filas.map((f) => f.jugador.id)).toEqual([7, 8, 5]) // al final
    expect(dic.filas[2]).toMatchObject({ baja: true, celdas: [true, null, null, null] })
    const ene = rejillaMes('2027-01', { sesiones: [ses(9, '2027-01-05')], asistencias: asis, jugadores: conBaja, hoy: '2027-01-06' })
    expect(ene.filas.map((f) => f.jugador.id)).toEqual([7, 8])
  })
  it('rejilla: desde el día de la baja sus casillas son «fuera del equipo» y no cuentan', () => {
    const conBaja = [...jugadores, { id: 5, nombre: 'Kiran', dorsal: 2, activo: false, baja_fecha: '2026-12-10' }]
    const asis = [...asistencias, { entrenamiento_id: 1, jugador_id: 5, asistio: true }]
    const dic = rejillaMes('2026-12', { sesiones, asistencias: asis, jugadores: conBaja, hoy: '2026-12-16' })
    expect(dic.filas[2]).toMatchObject({ baja: true, celdas: [true, null, 'fuera', 'fuera'], asistidos: 1, total: 1, pct: 100 })
    // Sin registros también sale el mes en que aún estaba en el equipo…
    const sinRegistros = rejillaMes('2026-12', { sesiones, asistencias, jugadores: conBaja, hoy: '2026-12-16' })
    expect(sinRegistros.filas.map((f) => f.jugador.id)).toEqual([7, 8, 5])
    // …pero no a partir del mes siguiente
    const ene = rejillaMes('2027-01', { sesiones: [ses(9, '2027-01-05')], asistencias: asis, jugadores: conBaja, hoy: '2027-01-06' })
    expect(ene.filas.map((f) => f.jugador.id)).toEqual([7, 8])
  })
  it('estado de una sesión', () => {
    expect(estadoSesion(ses(1, '2026-12-10'), { hoy: '2026-12-10' })).toBe('pendiente')
    expect(estadoSesion(ses(1, '2026-12-10'), { hoy: '2026-12-10', conLista: true })).toBe('celebrada')
    expect(estadoSesion(ses(1, '2026-12-11'), { hoy: '2026-12-10' })).toBe('futura')
    expect(estadoSesion(ses(1, '2026-12-01', { cancelado: true }), { hoy: '2026-12-10' })).toBe('cancelada')
  })
  it('sesión para pasar lista: la última ya celebrada sin lista', () => {
    expect(sesionParaPasarLista(sesiones, asistencias, '2026-12-16')?.id).toBe(5)
    expect(sesionParaPasarLista(sesiones, asistencias, '2026-12-12')).toBeNull()
  })
})

describe('validación', () => {
  it('horario', () => {
    expect(validarHorario([{ dia_semana: '2', hora: '20:00:00', lugar: '  Campo  ' }])).toEqual([{ dia_semana: 2, hora: '20:00', lugar: 'Campo' }])
    expect(() => validarHorario([{ dia_semana: 2, hora: '20:00' }, { dia_semana: 2, hora: '21:00' }])).toThrow('repetido')
    expect(() => validarHorario([{ dia_semana: 8, hora: '20:00' }])).toThrow('Día de la semana')
    expect(() => validarHorario([{ dia_semana: 5, hora: '' }])).toThrow('viernes')
  })
  it('sesión', () => {
    const otras = [{ id: 1, fecha: '2026-12-15', hora: '20:00:00', cancelado: false }]
    expect(validarSesion({ fecha: '2026-12-15', hora: '19:30', lugar: '' }, { sesiones: otras })).toEqual({ fecha: '2026-12-15', hora: '19:30', lugar: null })
    expect(() => validarSesion({ fecha: '2026-12-15', hora: '20:00' }, { sesiones: otras })).toThrow('Ya hay un entrenamiento')
    expect(() => validarSesion({ fecha: '2026-12-15', hora: '20:00' }, { sesiones: otras, id: 1 })).not.toThrow()
    expect(() => validarSesion({ fecha: '', hora: '20:00' })).toThrow('día')
  })
  it('lista: motivo opcional y solo para quien no asistió', () => {
    const sesion = { id: 1, fecha: '2026-12-10', cancelado: false }
    expect(validarLista([{ jugador_id: '7', asistio: true, comentario: 'x' }, { jugador_id: 8, asistio: false, comentario: '  Trabajo ' }, { jugador_id: 9, asistio: false, comentario: '' }], { sesion, hoy: '2026-12-10' }))
      .toEqual([{ jugador_id: 7, asistio: true, comentario: null }, { jugador_id: 8, asistio: false, comentario: 'Trabajo' }, { jugador_id: 9, asistio: false, comentario: null }])
    expect(() => validarLista([{ jugador_id: 8, asistio: false, comentario: 'x'.repeat(201) }], { sesion, hoy: '2026-12-10' })).toThrow('200')
    expect(() => validarLista([{ jugador_id: 8, asistio: true }], { sesion, hoy: '2026-12-09' })).toThrow('todavía no se ha celebrado')
    expect(() => validarLista([{ jugador_id: 8, asistio: true }], { sesion: { ...sesion, cancelado: true }, hoy: '2026-12-10' })).toThrow('cancelado')
  })
})
