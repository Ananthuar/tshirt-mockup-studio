/**
 * Original procedural sample artwork presets generated client-side as high-resolution PNG
 * blobs and uploaded through the real backend multipart upload pipeline (FR02/FR03).
 *
 * Includes both transparent graphic prints (for instant crisp studio testing) and an opaque
 * studio emblem card (ideal for immediately trying AI Background Removal).
 */

export interface SampleArtworkPreset {
  id: string
  label: string
  subtitle: string
  filename: string
  opaqueBackground: boolean
}

export const SAMPLE_ARTWORK_PRESETS: readonly SampleArtworkPreset[] = [
  {
    id: 'alpine-crest',
    label: 'Alpine Crest',
    subtitle: 'Transparent PNG',
    filename: 'sample-alpine-crest.png',
    opaqueBackground: false,
  },
  {
    id: 'atelier-mono',
    label: 'Atelier Mark',
    subtitle: 'Transparent PNG',
    filename: 'sample-atelier-mark.png',
    opaqueBackground: false,
  },
  {
    id: 'sunburst-card',
    label: 'Solstice Poster',
    subtitle: 'Opaque (try AI BG)',
    filename: 'sample-solstice-poster.png',
    opaqueBackground: true,
  },
]

export async function generateSampleArtworkFile(presetId: string): Promise<File> {
  const preset =
    SAMPLE_ARTWORK_PRESETS.find((item) => item.id === presetId) ?? SAMPLE_ARTWORK_PRESETS[0]
  const canvas = document.createElement('canvas')
  const w = preset.id === 'sunburst-card' ? 720 : 1200
  const h = preset.id === 'sunburst-card' ? 900 : 1200
  canvas.width = w
  canvas.height = h

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Unable to initialize canvas for sample artwork.')
  }

  ctx.clearRect(0, 0, w, h)

  if (preset.id === 'alpine-crest') {
    // Crisp minimalist mountain badge with transparent exterior
    const cx = w / 2
    const cy = h / 2 - 20
    const r = 420

    // Circular outer seal
    ctx.strokeStyle = '#1e293b'
    ctx.lineWidth = 22
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.stroke()

    // Inner sky disc
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, r - 24, 0, Math.PI * 2)
    ctx.clip()

    const skyGrad = ctx.createLinearGradient(cx, cy - r, cx, cy + r)
    skyGrad.addColorStop(0, '#0284c7')
    skyGrad.addColorStop(0.62, '#38bdf8')
    skyGrad.addColorStop(1, '#f8fafc')
    ctx.fillStyle = skyGrad
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2)

    // Warm sun disc
    ctx.fillStyle = '#fef3c7'
    ctx.beginPath()
    ctx.arc(cx + 120, cy - 130, 82, 0, Math.PI * 2)
    ctx.fill()

    // Layered alpine peaks
    ctx.fillStyle = '#0f172a'
    ctx.beginPath()
    ctx.moveTo(cx - r, cy + r)
    ctx.lineTo(cx - 120, cy - 40)
    ctx.lineTo(cx + 60, cy + 160)
    ctx.lineTo(cx + 210, cy - 10)
    ctx.lineTo(cx + r, cy + r)
    ctx.closePath()
    ctx.fill()

    ctx.fillStyle = '#334155'
    ctx.beginPath()
    ctx.moveTo(cx - r, cy + r)
    ctx.lineTo(cx + 40, cy + 30)
    ctx.lineTo(cx + r, cy + r)
    ctx.closePath()
    ctx.fill()

    // Snow cap highlight
    ctx.fillStyle = '#f8fafc'
    ctx.beginPath()
    ctx.moveTo(cx - 120, cy - 40)
    ctx.lineTo(cx - 185, cy + 70)
    ctx.lineTo(cx - 115, cy + 45)
    ctx.lineTo(cx - 65, cy + 75)
    ctx.closePath()
    ctx.fill()
    ctx.restore()

    // Crisp typography ribbon below crest
    ctx.fillStyle = '#0f172a'
    ctx.font = '700 84px -apple-system, BlinkMacSystemFont, Inter, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('NORDIC PEAK', cx, cy + r + 108)
    ctx.fillStyle = '#0284c7'
    ctx.font = '600 36px -apple-system, BlinkMacSystemFont, Inter, sans-serif'
    ctx.fillText('EST · 2026 · STUDIO EDITION', cx, cy + r + 158)
  } else if (preset.id === 'atelier-mono') {
    // Bold geometric architectural monogram with clean cobalt & obsidian contrast
    const cx = w / 2
    const cy = h / 2 - 40

    ctx.strokeStyle = '#0071e3'
    ctx.lineWidth = 28
    ctx.beginPath()
    ctx.roundRect(cx - 340, cy - 340, 680, 680, 128)
    ctx.stroke()

    ctx.fillStyle = '#0f172a'
    ctx.beginPath()
    ctx.moveTo(cx, cy - 230)
    ctx.lineTo(cx + 215, cy + 185)
    ctx.lineTo(cx + 125, cy + 185)
    ctx.lineTo(cx, cy - 55)
    ctx.lineTo(cx - 125, cy + 185)
    ctx.lineTo(cx - 215, cy + 185)
    ctx.closePath()
    ctx.fill()

    ctx.fillStyle = '#0071e3'
    ctx.beginPath()
    ctx.arc(cx, cy + 115, 58, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = '#0f172a'
    ctx.font = '700 76px -apple-system, BlinkMacSystemFont, Inter, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('ATELIER NO. 04', cx, cy + 465)
  } else {
    // Opaque studio cream poster with bold centerpiece emblem (ideal for AI BG removal & 2x upscale demos)
    ctx.fillStyle = '#f1efe9'
    ctx.fillRect(0, 0, w, h)

    const cx = w / 2
    const cy = h / 2 - 30
    ctx.fillStyle = '#ea580c'
    ctx.beginPath()
    ctx.arc(cx, cy, 200, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = '#18181b'
    ctx.beginPath()
    ctx.moveTo(cx - 230, cy + 135)
    ctx.quadraticCurveTo(cx, cy - 25, cx + 230, cy + 135)
    ctx.lineTo(cx + 230, cy + 250)
    ctx.lineTo(cx - 230, cy + 250)
    ctx.closePath()
    ctx.fill()

    ctx.fillStyle = '#f8fafc'
    ctx.font = '700 54px -apple-system, BlinkMacSystemFont, Inter, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('SOLSTICE', cx, cy + 205)
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((out) => {
      if (out) {
        resolve(out)
      } else {
        reject(new Error('Failed to encode sample artwork PNG.'))
      }
    }, 'image/png')
  })

  return new File([blob], preset.filename, { type: 'image/png' })
}
