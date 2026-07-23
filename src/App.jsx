import { useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { supabase } from './lib/supabaseClient'
import { subscribeToPush } from './lib/push'
import Login from './pages/Login'
import SiteList from './pages/SiteList'
import SiteFeed from './pages/SiteFeed'
import Contacts from './pages/Contacts'
import DirectMessage from './pages/DirectMessage'
import { lazy, Suspense } from 'react'
const CallScreen = lazy(() => import('./pages/CallScreen'))
import Admin from './pages/Admin'
import BottomNav from './components/BottomNav'
import './App.css'

function Layout({ children }) {
  const location = useLocation()
  const hideNav =
    location.pathname.startsWith('/site/') ||
    location.pathname.startsWith('/dm/') ||
    location.pathname.startsWith('/call')
  return (
    <div className="app-shell">
      <div className="app-content">{children}</div>
      {!hideNav && <BottomNav />}
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setLoading(false)
      // Subscribe to push after login
      if (session?.user) subscribeToPush(session.user.id)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
      if (session?.user) subscribeToPush(session.user.id)
    })

    return () => listener.subscription.unsubscribe()
  }, [])

  if (loading) return <div className="loading">Loading...</div>

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={session ? <Navigate to="/" /> : <Login />} />
        <Route path="/" element={session ? <Layout><SiteList /></Layout> : <Navigate to="/login" />} />
        <Route path="/contacts" element={session ? <Layout><Contacts /></Layout> : <Navigate to="/login" />} />
        <Route path="/site/:siteId" element={session ? <Layout><SiteFeed /></Layout> : <Navigate to="/login" />} />
        <Route path="/dm/:userId" element={session ? <Layout><DirectMessage /></Layout> : <Navigate to="/login" />} />
        <Route path="/call" element={session ? <Layout><Suspense fallback={<div className="loading">Connecting...</div>}><CallScreen /></Suspense></Layout> : <Navigate to="/login" />} />
        <Route path="/admin" element={session ? <Layout><Admin /></Layout> : <Navigate to="/login" />} />
      </Routes>
    </BrowserRouter>
  )
}
