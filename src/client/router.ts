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

export const go = (path: string) => { location.hash = '/' + path }
export const back = () => history.back()
