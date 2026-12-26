const FIELDS = ['projectId', 'apiKey', 'authDomain', 'appId', 'storageBucket', 'messagingSenderId']
const HOST = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/

/**
 * Validates the Firebase web configuration and the domains the build may run on.
 * @param {object} input  Firebase web app configuration
 * @param {string} [domains]  comma-separated hostnames; defaults to the project's Firebase domains
 */
export function webConfig(input, domains = '') {
  if (!FIELDS.slice(0, 4).every(k => typeof input[k] === 'string' && input[k].trim()) ||
      input.authDomain !== input.projectId + '.firebaseapp.com' ||
      !/^[a-z][a-z0-9-]+$/.test(input.projectId)) {
    throw Error('Expected a Firebase web app configuration with the default Auth domain.')
  }
  const hosts = domains.split(',').map(h => h.trim().toLowerCase()).filter(Boolean)
  for (const host of hosts) {
    if (!HOST.test(host)) throw Error(`Invalid domain "${host}". Use names like dates.example.com, without https://, ports or wildcards.`)
    if (host === 'localhost' || host === '127.0.0.1') throw Error(`${host} always uses the local emulators.`)
  }
  return {
    ...Object.fromEntries(FIELDS.filter(k => typeof input[k] === 'string').map(k => [k, input[k]])),
    hosts: hosts.length ? [...new Set(hosts)] : [input.projectId + '.web.app', input.authDomain],
  }
}
