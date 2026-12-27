import { mkdirSync, writeFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'

// Draws the app icon: a white basket with a tick on green. Run with `npm run icons`.
const art = `
  <path d="M150 230h212l-24 130a30 30 0 0 1-30 24H204a30 30 0 0 1-30-24z" fill="#fff"/>
  <path d="M190 230l36-80M322 230l-36-80" stroke="#fff" stroke-width="22" stroke-linecap="round"/>
  <path d="M214 296l30 30 56-64" stroke="#1f6f54" stroke-width="22" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
const svg = (corner: number, scale: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${corner}" fill="#1f6f54"/><g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${art}</g></svg>`

const png = (s: string, size: number) => new Resvg(s, { fitTo: { mode: 'width', value: size } }).render().asPng()

mkdirSync('public/icons', { recursive: true })
writeFileSync('public/favicon.svg', svg(96, 1))
writeFileSync('public/icons/icon-192.png', png(svg(96, 1), 192))
writeFileSync('public/icons/icon-512.png', png(svg(96, 1), 512))
writeFileSync('public/icons/maskable-512.png', png(svg(0, 0.8), 512)) // full bleed, art inside the safe zone
writeFileSync('public/icons/apple-touch-icon.png', png(svg(0, 0.9), 180)) // iOS rounds the corners itself
console.log('Icons written to public/')
