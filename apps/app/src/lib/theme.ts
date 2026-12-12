import type { Palette, Theme } from './settings.js'
import './palettes.css'

/**
 * Paints the theme by setting `data-theme` on the root, which swaps the color
 * tokens in palettes.css. "system" follows the OS as it changes. The choice is
 * mirrored to localStorage so the inline script in index.html can paint it
 * before the app loads, with no flash of the other theme.
 */
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')
let choice: Theme = 'light'

function paint() {
  document.documentElement.dataset.theme = choice === 'system' ? (systemDark.matches ? 'dark' : 'light') : choice
}
systemDark.addEventListener('change', () => {
  if (choice === 'system') paint()
})

export function previewTheme(theme: Theme, palette: Palette) {
  choice = theme
  document.documentElement.dataset.palette = palette
  paint()
}

export function applyTheme(theme: Theme, palette: Palette) {
  previewTheme(theme, palette)
  try {
    localStorage.setItem('stet:theme', theme)
    localStorage.setItem('stet:palette', palette)
  } catch {
    // Storage can be unavailable; the theme still applies once settings load.
  }
}
