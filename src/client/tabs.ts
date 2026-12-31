/** Whether the bottom tab bar shows: only on the three main screens. Everything below them has its own Back button, and the list gets the room. */
export const showsTabs = (parts: string[], fromList = false): boolean =>
  !fromList && (parts.length === 0 || (parts.length === 1 && ['inventory', 'settings'].includes(parts[0])))
