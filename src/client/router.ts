import { useEffect, useState } from 'react'

export function useHash(): string[] {
  const read = () => location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean)
  const [parts, set] = useState(read)
  useEffect(() => {
    const on = () => set(read())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return parts
}

/** The part after ? in the address, e.g. #/inventory?new=Tofu. */
export const hashQuery = () => new URLSearchParams(location.hash.split('?')[1] ?? '')

export const go = (path: string) => { location.hash = '/' + path }
/** Like go, but replaces the current screen in the browser history, for "Done" and "Back" buttons so the browser's own Back does not walk through them again. */
export const replace = (path: string) => { location.replace('#/' + path) }
export const back = () => history.back()
