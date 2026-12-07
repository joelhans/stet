// The version is the desktop app's own, so a release bumps the site with it.
// Releases are published as pre-releases, which GitHub's /releases/latest
// skips, so every link names the tag.
import tauri from '../../../app/src-tauri/tauri.conf.json'

export const version: string = tauri.version
export const repo = 'https://github.com/joelhans/stet'
export const release = `${repo}/releases/tag/v${version}`
export const platforms = 'Open-source for macOS, Linux, and Windows.'

const asset = (name: string) => `${repo}/releases/download/v${version}/${name}`

/** One installer per system, the files the Release workflow publishes. */
export const downloads = [
  { os: 'macOS', note: 'Apple silicon and Intel', files: [{ label: '.dmg', href: asset(`Stet_${version}_universal.dmg`) }] },
  {
    os: 'Windows',
    note: '64-bit',
    files: [
      { label: '.exe', href: asset(`Stet_${version}_x64-setup.exe`) },
      { label: '.msi', href: asset(`Stet_${version}_x64_en-US.msi`) },
    ],
  },
  {
    os: 'Linux',
    note: 'x86-64',
    files: [
      { label: '.AppImage', href: asset(`Stet_${version}_amd64.AppImage`) },
      { label: '.deb', href: asset(`Stet_${version}_amd64.deb`) },
      { label: '.rpm', href: asset(`Stet-${version}-1.x86_64.rpm`) },
    ],
  },
]
