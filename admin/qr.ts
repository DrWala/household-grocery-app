import QRCode from 'qrcode'

/** Dark/light modules of a QR code for `text`. `modules[y * size + x]` is 1 for dark. */
export function qrMatrix(text: string): { size: number; modules: Uint8Array } {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' })
  return { size: qr.modules.size, modules: qr.modules.data as unknown as Uint8Array }
}

/** Inline SVG so the page works with no internet. */
export function qrSvg(text: string, px = 240): string {
  const { size, modules } = qrMatrix(text)
  const q = 4
  let d = ''
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (modules[y * size + x]) d += `M${x + q} ${y + q}h1v1h-1z`
  const n = size + q * 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${px}" height="${px}" role="img" aria-label="QR code"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`
}
