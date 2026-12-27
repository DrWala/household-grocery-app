import { env } from 'cloudflare:test'
import app from '../../src/worker'

/** Calls the Worker in-process with the test bindings. */
export const call = (path: string, init?: RequestInit) =>
  app.request(`http://localhost${path}`, init, env)
