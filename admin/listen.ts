import { serve } from '@hono/node-server'

/** Starts a server that only this computer can reach. Pass port 0 to pick a free one. */
export function listenLocal(fetch: (req: Request) => Response | Promise<Response>, port: number) {
  return new Promise<{ port: number; address: string; close: () => void }>((resolve) => {
    const server = serve({ fetch, port, hostname: '127.0.0.1' }, (info) =>
      resolve({ port: info.port, address: info.address, close: () => server.close() }))
  })
}
