import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const exact = /^\d+\.\d+\.\d+$/

// Only copy version numbers. npm resolves the packages from our registry
// and records its own integrity hashes, without running install scripts.
export function updatePins(pkg, version, { packages }) {
  const upstream = packages?.['']
  if (!exact.test(version) || upstream?.name !== 'maplibre-gl' || upstream.version !== version) {
    throw Error('Unexpected MapLibre release lockfile')
  }
  function pin(name) {
    const value = packages['node_modules/' + name]?.version
    if (!exact.test(value)) throw Error('Missing exact MapLibre dependency version for ' + name)
    return value
  }
  const names = Object.keys(upstream.dependencies).filter(name => !name.startsWith('@types/'))
  const overrides = Object.fromEntries(names.map(name => {
    if (!/^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/.test(name)) throw Error('Invalid dependency name')
    return [name, pin(name)]
  }))
  pkg.dependencies['maplibre-gl'] = version
  pkg.devDependencies.tslib = pin('tslib')
  pkg.overrides['maplibre-gl'] = overrides
}

if (import.meta.main) {
  const version = process.argv[2]
  if (!exact.test(version) || !process.env.npm_execpath) throw Error('Use npm run update:maplibre -- X.Y.Z')
  const url = 'https://raw.githubusercontent.com/maplibre/maplibre-gl-js/v' + version + '/package-lock.json'
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw Error('Cannot read MapLibre release lockfile: HTTP ' + response.status)
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  updatePins(pkg, version, await response.json())
  writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n')
  const npm = (...args) => execFileSync(process.execPath, [process.env.npm_execpath, ...args], { stdio: 'inherit' })
  npm('install', '--ignore-scripts', '--no-audit')
  npm('run', 'deps:check')
  npm('run', 'build')
  npm('test')
}
