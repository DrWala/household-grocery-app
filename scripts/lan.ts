import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os'

/** This computer's address on the home network (the first non-internal IPv4 one), or undefined with no network. */
export function lanAddress(interfaces: Record<string, NetworkInterfaceInfo[] | undefined> = networkInterfaces()): string | undefined {
  return Object.values(interfaces).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address
}

/** Where invite links point by default: the dev app, by this computer's address so the link also works when pasted on another device. */
export const defaultAppUrl = (lan: string | undefined): string => `http://${lan ?? 'localhost'}:5173`
