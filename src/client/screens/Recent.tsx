import { useState } from 'react'
import { putBack } from '../data/entries'
import { useDataCtx } from '../data/hooks'
import { ValidationError } from '../data/ops'
import { useMembers } from '../data/members'
import { useRecent } from '../data/recent'
import { dateStr } from '../format'
import { go } from '../router'
import { Top } from '../ui'

/** What was bought in the last 60 days, with a way to put something back on its list. */
export function Recent() {
  const c = useDataCtx()
  const list = useRecent()
  const [error, setError] = useState<string | null>(null)
  const [putBackIds, setPutBackIds] = useState<string[]>([])
  useMembers() // keeps the saved member list fresh
  const back = async (id: string) => {
    try { await putBack(c, id); setPutBackIds((p) => [...p, id]); setError(null) } catch (e) { if (e instanceof ValidationError) setError(e.message); else throw e }
  }
  return (
    <>
      <Top title="Recently bought" sub="Last 60 days" backLabel="Lists" onBack={() => go('')} />
      {error && <div className="notice" role="alert"><span>{error}</span><button className="btn small" onClick={() => setError(null)}>Dismiss</button></div>}
      {list && list.length === 0 && <p className="empty">Nothing bought recently.</p>}
      <div className="stack">
        {list?.map((r) => (
          <div key={r.entry.id} className="card row-btn">
            <span className="grow">
              <h3 className="recent-name">{r.itemName}{r.entry.quantity ? <span className="qty"> · {r.entry.quantity as string}</span> : null}</h3>
              <span className="muted block">{[dateStr(r.at), r.placeName, r.auto ? 'cleared automatically' : r.by].filter(Boolean).join(' · ')}</span>
            </span>
            {putBackIds.includes(r.entry.id)
              ? <button className="btn small" disabled>On the list ✓</button>
              : <button className="btn small" onClick={() => void back(r.entry.id)}>Put back on list</button>}
          </div>
        ))}
      </div>
    </>
  )
}
