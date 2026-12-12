// Writes the updater's latest.json for a release from its update bundles'
// signatures, with the platform keys tauri-action uses. The build jobs used
// to each merge their own platform into latest.json, and two finishing at
// once lost one platform's entries; one job writing it after every build
// cannot race.
//
// Usage: node latest-json.mjs <tag> <owner/repo> <dir of .sig files>
// Prints the JSON. A bundle whose .sig is missing is left out.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const [tag, repo, dir] = process.argv.slice(2)
if (!tag || !repo || !dir) throw new Error('usage: latest-json.mjs <tag> <owner/repo> <sig dir>')

// Each update bundle, and the keys it fills. The first key of each OS is the
// one older updaters read (`{os}-{arch}`): the .msi on Windows, the AppImage
// on Linux, as tauri-action picks them; the universal macOS app serves both
// Mac architectures.
const bundles = [
  [/^Stet_universal\.app\.tar\.gz$/, ['darwin-aarch64', 'darwin-x86_64', 'darwin-aarch64-app', 'darwin-x86_64-app']],
  [/_x64_en-US\.msi$/, ['windows-x86_64', 'windows-x86_64-msi']],
  [/_x64-setup\.exe$/, ['windows-x86_64-nsis']],
  [/_amd64\.AppImage$/, ['linux-x86_64', 'linux-x86_64-appimage']],
  [/_amd64\.deb$/, ['linux-x86_64-deb']],
  [/\.x86_64\.rpm$/, ['linux-x86_64-rpm']],
]

const platforms = {}
for (const sig of readdirSync(dir).filter((f) => f.endsWith('.sig')).sort()) {
  const file = sig.slice(0, -'.sig'.length)
  const keys = bundles.find(([pattern]) => pattern.test(file))?.[1]
  if (!keys) continue
  const entry = {
    signature: readFileSync(join(dir, sig), 'utf8'),
    url: `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${file}`,
  }
  for (const key of keys) platforms[key] = entry
}
if (Object.keys(platforms).length === 0) throw new Error(`no update bundle signatures in ${dir}`)

console.log(JSON.stringify({ version: tag.replace(/^v/, ''), notes: '', pub_date: new Date().toISOString(), platforms }, null, 2))
