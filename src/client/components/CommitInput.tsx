import { useEffect, useState, type InputHTMLAttributes } from 'react'

/** A text box that keeps what you type locally and saves once, when you leave it or press Enter (not on every key). */
export function CommitInput({ value, onCommit, ...rest }: { value: string; onCommit: (text: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [text, setText] = useState(value)
  const [editing, setEditing] = useState(false)
  useEffect(() => { if (!editing) setText(value) }, [value, editing])
  const commit = () => { setEditing(false); if (text !== value) onCommit(text) }
  return (
    <input
      {...rest} value={text}
      onFocus={() => setEditing(true)}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
    />
  )
}
