import { NavLink } from 'react-router-dom'

export default function BottomNav() {
  return (
    <nav className="bottom-nav">
      <NavLink to="/" className={({ isActive }) => (isActive ? 'active' : '')}>
        <span>🏗️</span>
        <span>Sites</span>
      </NavLink>
      <NavLink to="/contacts" className={({ isActive }) => (isActive ? 'active' : '')}>
        <span>💬</span>
        <span>Team</span>
      </NavLink>
      <NavLink to="/admin" className={({ isActive }) => (isActive ? 'active' : '')}>
        <span>⚙️</span>
        <span>Admin</span>
      </NavLink>
    </nav>
  )
}
