import { useEffect, useState, type InputHTMLAttributes } from 'react'

/**
 * A text box that keeps what you type locally and saves once, when you leave it or press Enter (not on every key).
 * When the saved value changes elsewhere (another phone) and you are not typing, the box follows it. This is done while
 * rendering rather than in an effect, so nothing can overwrite a keystroke that arrives just after the box appears.
 */
export function CommitInput({ value, onCommit, ...rest }: { value: string; onCommit: (text: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [text, setText] = useState(value)
  const [seen, setSeen] = useState(value)
  const [editing, setEditing] = useState(false)
  if (value !== seen) {
    setSeen(value)
    if (!editing) setText(value)
  }
  const [saved, setSaved] = useState(false)
  useEffect(() => { if (!saved) return; const t = setTimeout(() => setSaved(false), 1500); return () => clearTimeout(t) }, [saved])
  const commit = () => { setEditing(false); if (text !== value) { onCommit(text); setSaved(true) } }
  return (
    <>
    <input
      {...rest} value={text}
      onFocus={() => setEditing(true)}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
    />
    {saved && <small className="saved" role="status">Saved</small>}
    </>
  )
}
