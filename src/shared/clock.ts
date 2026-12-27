/** The single source of "now" for client and shared code. Offsets exist only in development builds. */
let offsetMs = 0

export const now = (): number => (__DEV_TOOLS__ ? Date.now() + offsetMs : Date.now())

export function setClientClockOffset(ms: number): void {
  if (__DEV_TOOLS__) offsetMs = ms
}
