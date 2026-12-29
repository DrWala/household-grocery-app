import { now } from '../shared/clock'

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function ago(at: number, current: number = now()): string {
  const mins = Math.max(0, Math.round((current - at) / 60_000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return `${days} ${days === 1 ? 'day' : 'days'} ago`
}

/** "12 Dec" */
export const dateStr = (at: number): string => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
