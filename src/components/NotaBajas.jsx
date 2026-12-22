import { esBaja } from '../lib/players'

/** Legend under a list that shows players who left the club (faded). */
export default function NotaBajas({ jugadores = [] }) {
  if (!jugadores.some(esBaja)) return null
  return (
    <p className="baja-nota">
      <span className="baja-nota__muestra" aria-hidden="true" />
      Difuminados: jugadores que ya no están en el club.
    </p>
  )
}
