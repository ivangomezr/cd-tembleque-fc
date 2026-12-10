import Icon from './Icon'
import AppLink from './AppLink'

/** Shown instead of members-only content to visitors (the database refuses it anyway). */
export default function SoloMiembros({ titulo = 'Solo para el equipo', children }) {
  return (
    <div className="card tr-lock" role="status">
      <Icon name="lock" size={28} />
      <h2>{titulo}</h2>
      <p>{children || 'Los entrenamientos solo los ven los jugadores, la directiva y el presidente. Entra con tu cuenta desde el menú: «Acceso al equipo».'}</p>
      <AppLink className="btn btn-ghost btn-sm" to="/">Volver al inicio</AppLink>
    </div>
  )
}

/** Shown when a page needs admin rights. */
export function SoloAdmins() {
  return (
    <SoloMiembros titulo="Solo para la directiva">
      Esta pantalla es para los administradores del club.
    </SoloMiembros>
  )
}
