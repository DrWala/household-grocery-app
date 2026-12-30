import { useState } from 'react'
import { ValidationError } from '../data/ops'

/** A name with a Rename button that turns it into a text box with Save and Cancel. */
export function InlineRename({ label, value, onSave, buttonText = 'Rename', hideName = false }: { label: string; value: string; onSave: (text: string) => Promise<unknown>; buttonText?: string; hideName?: boolean }) {
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState('')
  const save = async () => {
    try { await onSave(text ?? ''); setText(null); setError('') } catch (e) { if (e instanceof ValidationError) setError(e.message); else throw e }
  }
  if (text === null) {
    return <span className="inline-rename">{!hideName && <><b>{value}</b>{' '}</>}<button className="btn small ghost" aria-label={`Rename ${label}`} onClick={() => setText(value)}>{buttonText}</button></span>
  }
  return (
    <span className="inline-rename">
      <span className="inline">
        <input aria-label={`New name for ${label}`} value={text} autoFocus onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void save() }} />
        <button className="btn small" onClick={() => void save()}>Save name</button>
        <button className="btn small ghost" onClick={() => { setText(null); setError('') }}>Cancel</button>
      </span>
      {error && <p role="alert" className="error">{error}</p>}
    </span>
  )
}
