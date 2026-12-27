export type ClientEvent = {
  level: 'info' | 'warn' | 'error'
  event: string
  details?: Record<string, string | number | boolean>
  at: number
}
