import { useState } from 'react'
import { joinWithCode, type Me } from '../api'
import { normalizeCode } from '../../shared/code'
import { JOIN_MESSAGES } from './messages'

export function CodeEntry({ onJoined, initialCode = '' }: { onJoined: (me: Me) => void; initialCode?: string }) {
  const [code, setCode] = useState(initialCode)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const normalized = normalizeCode(code)
    if (!normalized) { setError(JOIN_MESSAGES.invalid); return }
    setBusy(true); setError('')
    const r = await joinWithCode(normalized)
    setBusy(false)
    if (r.ok) onJoined(r.me)
    else setError(JOIN_MESSAGES[r.reason])
  }

  return (
    <form className="join" onSubmit={submit}>
      <h1>Welcome</h1>
      <p>Type the code you were given to join your household.</p>
      <label>Your code
        <input value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="XXXX-XXXX-XXX" inputMode="text" />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary big" disabled={busy || !code.trim()}>{busy ? 'Joining…' : 'Join'}</button>
    </form>
  )
}
