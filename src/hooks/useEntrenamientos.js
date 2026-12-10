import { useCallback, useEffect, useState } from 'react'
import { useStore } from './useStore'
import { useAuth } from './useAuth'
import { messageFor } from '../lib/dbErrors'

let enCurso = null // one load at a time, shared by every page

/**
 * Trainings for members (players, president, admins). Visitors get nothing: the
 * page shows a notice and the database would return nothing anyway (RLS).
 */
export function useEntrenamientos() {
  const datos = useStore()
  const auth = useAuth()
  const entrenos = datos.store.getEntrenamientos()
  const [error, setError] = useState('')
  const miembro = auth.status === 'ready' && auth.isMember

  const recargar = useCallback(async () => {
    setError('')
    try {
      enCurso = enCurso || datos.store.loadEntrenamientos({ conMotivos: auth.canSeeTrainingNotes })
      await enCurso
    } catch (e) {
      setError(messageFor(e))
    } finally {
      enCurso = null
    }
  }, [datos.store, auth.canSeeTrainingNotes])

  useEffect(() => {
    if (miembro && !entrenos.cargado && !datos.loading) recargar()
  }, [miembro, entrenos.cargado, datos.loading, recargar])

  return {
    ...datos,
    ...entrenos,
    auth,
    miembro,
    cargando: auth.status === 'loading' || datos.loading || (miembro && !entrenos.cargado && !error),
    error,
    recargar,
  }
}
