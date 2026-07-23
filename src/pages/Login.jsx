import { useState } from 'react'
import { supabase } from '../lib/supabaseClient'

export default function Login() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState(null)

  const handleLogin = async (e) => {
    e.preventDefault()
    setError(null)
    const { error } = await supabase.auth.signInWithOtp({ email })
    if (error) setError(error.message)
    else setSent(true)
  }

  if (sent) {
    return (
      <div className="auth-container">
        <div className="auth-sent">
          <div className="check">✉️</div>
          <h2>Check your email</h2>
          <p>We sent a login link to <strong>{email}</strong></p>
        </div>
      </div>
    )
  }

  return (
    <div className="auth-container">
      <div className="auth-logo">
        <div className="auth-logo-mark">🏗️</div>
        <h1>SiteLine</h1>
      </div>
      <p className="tagline">Job-site comms for field teams</p>
      <div className="auth-card">
        <form onSubmit={handleLogin}>
          <label>Email address</label>
          <input
            type="email"
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <button type="submit" className="btn-primary">Send login link →</button>
        </form>
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  )
}
