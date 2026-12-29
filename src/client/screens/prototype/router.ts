import { useEffect, useState } from 'react'

/** The Phase 0 prototype lives under #/proto/... so it never mixes with the real app's routes. */
export function useHash(): string[] {
  const read = () => {
    const parts = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean)
    return parts[0] === 'proto' ? parts.slice(1) : []
  }
  const [parts, set] = useState(read)
  useEffect(() => {
    const on = () => set(read())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return parts
}

export const go = (path: string) => { location.hash = '/proto' + (path ? '/' + path : '') }
export const back = () => history.back()
