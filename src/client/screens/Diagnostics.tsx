import { useState, useSyncExternalStore } from 'react'
import { useSession } from '../auth/session'
import { detailsText } from '../diagnostics/report'
import { sendPending } from '../diagnostics/events'
import { useSync } from '../sync/SyncProvider'
import type { Updater } from '../update/updater'
import { Top } from '../ui'

export function Diagnostics({ updater }: { updater: Updater }) {
  const { engine, householdId } = useSync()
  const session = useSession()
  const status = useSyncExternalStore(engine.status$.subscribe, engine.status$.get)
  const [note, setNote] = useState('')
  const household = session.households.find((h) => h.id === householdId)?.name ?? ''
  const online = navigator.onLine
  const text = detailsText({ build: __BUILD_NUMBER__, online, status })

  const rows: Array<[string, string]> = [
    ['Build number', String(__BUILD_NUMBER__)],
    ['Online', online ? 'Yes' : 'No'],
    ['Last successful sync', status.lastSync ? new Date(status.lastSync).toLocaleString() : 'Not yet'],
    ['Waiting changes', String(status.waiting)],
    ['Last error', status.lastError ?? 'None'],
    ['Household', household],
  ]

  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setNote('Copied.') } catch { setNote('Could not copy automatically: select the text below and copy it.') }
  }
  const send = async () => {
    const ok = await sendPending(session.db, (...a) => globalThis.fetch(...a), __BUILD_NUMBER__, {
      report: { state: status.state, waiting: status.waiting, lastError: status.lastError ?? 'none' },
    })
    setNote(ok ? 'Report sent. Thank you.' : "Couldn't send the report. It will be sent when you're back online.")
  }

  return (
    <>
      <Top title="Diagnostics" />
      <dl className="diag">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="inline">
        <button className="btn" onClick={() => void engine.syncNow(householdId)}>Sync now</button>
        <button className="btn" onClick={() => void updater.checkForUpdate().then(() => setNote('Checked for a newer version.'))}>Check for update</button>
      </div>
      <div className="inline">
        <button className="btn" onClick={() => void copy()}>Copy details</button>
        <button className="btn" onClick={() => void send()}>Send report</button>
      </div>
      {note && <p role="status">{note}</p>}
      <p className="muted"><a href="#/proto">Phase 0 prototype (sample data, nothing is saved)</a></p>
      <textarea className="muted" readOnly rows={7} value={text} aria-label="Details to copy" onFocus={(e) => e.currentTarget.select()} />
    </>
  )
}
