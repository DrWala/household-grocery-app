import { Top } from '../ui'
import { useApp } from '../store'

export function Diagnostics() {
  const { d } = useApp()
  const rows: Array<[string, string]> = [
    ['Build number', '0 (prototype)'], ['Online', navigator.onLine ? 'Yes' : 'No'],
    ['Last successful sync', 'Not applicable in the prototype'], ['Waiting changes', '0'],
    ['Last error', 'None'], ['Household', d.name],
  ]
  return (
    <>
      <Top title="Diagnostics" />
      <dl className="diag">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="inline">
        <button className="btn" disabled>Sync now</button><button className="btn" disabled>Check for update</button>
      </div>
      <p className="muted">These buttons come alive in Phase 2.</p>
    </>
  )
}
