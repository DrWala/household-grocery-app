import { ADMIN_TOOL_MARKER } from './marker'

export const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const NAV: Array<[string, string]> = [
  ['/', 'Home'], ['/households', 'Households'], ['/people', 'People'], ['/invites', 'Invites'], ['/devices', 'Devices'], ['/logs', 'Logs'], ['/version', 'Minimum version'], ['/clock', 'Test clock'],
]

export function layout(title: string, body: string, showClock: boolean): string {
  const nav = NAV.filter(([href]) => showClock || href !== '/clock')
    .map(([href, label]) => `<a href="${href}">${label}</a>`).join(' · ')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><!-- ${ADMIN_TOOL_MARKER} --><title>${esc(title)} · Admin</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;max-width:900px;margin:0 auto;padding:0 16px 48px;color:#1d1d1b}
.banner{background:#1f6f54;color:#fff;padding:8px 16px;margin:0 -16px 16px;font-weight:700;letter-spacing:.05em}
table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border-bottom:1px solid #ddd;padding:6px 8px;text-align:left;vertical-align:top}
a.btn{display:inline-block;background:#25d366;color:#fff;text-decoration:none;font-weight:600;padding:10px 16px;border-radius:8px}form.inline{display:inline}form.add-to{margin-top:10px;padding-top:8px;border-top:1px dashed #ddd}form.add-to label{display:block;margin-bottom:6px;color:#555}input,select,button{font:inherit;padding:6px 10px}button{cursor:pointer}
.code{font:700 32px/1.2 ui-monospace,monospace;letter-spacing:.08em;background:#f3f1ea;padding:12px 16px;display:inline-block;border-radius:8px}
.card{border:1px solid #ddd;border-radius:10px;padding:12px 16px;margin:12px 0}.muted{color:#666}
</style></head><body>
<div class="banner">LOCAL DATA · this admin tool only touches the database on this computer</div>
<nav>${nav}</nav><h1>${esc(title)}</h1>${body}</body></html>`
}

export const when = (ms: number | null | undefined): string => (ms ? new Date(ms).toLocaleString() : '—')
