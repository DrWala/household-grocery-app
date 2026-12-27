import type { JoinFailure } from '../api'

export const JOIN_MESSAGES: Record<JoinFailure, string> = {
  invalid: 'Check the code and try again.',
  used: 'This code was already used. Ask for a new one if you need to join again.',
  expired: 'This code has expired. Ask for a new one.',
  cancelled: 'This code was cancelled. Ask for a new one.',
  rate_limited: 'Too many tries. Wait a few minutes and try again.',
  server_error: 'Something went wrong on our side. Try again in a moment. If it keeps happening, ask for a new code.',
  offline: "Can't connect right now. Check your internet and try again.",
}
