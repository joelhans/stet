import { useEffect, useRef } from 'react'
import { platform } from '../platform/index.js'
import { Eye } from './Witness.js'
import type { Quartet } from './quartet.js'

/** Rasterize the same eye as the reader, with the bundled icon's transparent macOS inset. */
async function png(svg: SVGSVGElement) {
  const copy = svg.cloneNode(true) as SVGSVGElement
  // WebKit sizes nested SVGs against the full tile unless their viewport is explicit.
  const eye = copy.querySelector('svg')!
  eye.setAttribute('width', '64')
  eye.setAttribute('height', '48')
  const palette = getComputedStyle(svg)
  for (const token of ['--paper', '--ink', '--accent']) copy.style.setProperty(token, palette.getPropertyValue(token))
  const image = new Image()
  image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  canvas.getContext('2d')!.drawImage(image, 0, 0)
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('Could not draw Dock icon'))))
  return Array.from(new Uint8Array(await blob.arrayBuffer()))
}

export function DockIcon({ reader }: { reader?: Quartet[number] }) {
  const ref = useRef<SVGSVGElement>(null)
  useEffect(() => {
    let cancelled = false
    const render = reader ? png(ref.current!) : Promise.resolve(null)
    void render.then(bytes => {
      if (!cancelled) return platform.setDockIcon?.(bytes)
    }).catch(e => console.error('Could not set Dock icon', e))
    return () => { cancelled = true }
  }, [reader])
  if (!reader) return null
  return (
    <div hidden>
      <svg ref={ref} width="1024" height="1024" viewBox="0 0 128 128" data-palette="spearmint" className="dock-icon" aria-hidden="true">
        <style>{`
          .dock-icon .witness-eye { --color-accent: var(--accent); --shine: white; color: var(--accent); overflow: visible; }
          .dock-icon .witness-sleep { display: none }
          .dock-icon .witness-gaze { transform: translate(-4px, 1px) }
          .dock-icon .witness-iris { transform-origin: 32px 24px; transform: scale(var(--pupil)) }
        `}</style>
        <rect x="12.5" y="12.5" width="103" height="103" rx="24" fill="var(--paper)" />
        <g transform="rotate(-13 64 64) translate(22 32.5) scale(1.3125)">
          <Eye reader={reader} look={reader.look} />
        </g>
      </svg>
    </div>
  )
}
