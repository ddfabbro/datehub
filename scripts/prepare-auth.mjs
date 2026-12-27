// Render local files only. No Firebase credentials or network access are needed.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// Matches the mock Google account in src/cloud.js. example.com is reserved, so nobody can hold this address.
const TEST_OWNER = 'test@example.com'

function pinOwner(rules, email) {
  const marker = 'false /* configured owner */'
  if (rules.split(marker).length !== 2) throw Error('Expected one owner setup marker.')
  return rules.replace(marker, `email() == '${email}'`)
}

export function configureOwner(rules, address) {
  const email = address?.trim().toLowerCase()
  if (!email || !/^[a-z0-9][a-z0-9.]*@gmail\.com$/.test(email)) {
    throw Error('Owner setup requires a primary Gmail address.')
  }
  return pinOwner(rules, email)
}

export function configureGoogle(support) {
  if (!support || !/^[^\s@]+@[^\s@]+$/.test(support)) throw Error('Missing Google support address.')
  return {
    providers: {
      googleSignIn: { oAuthBrandDisplayName: 'DateHub', supportEmail: support },
    },
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const test = process.argv[2] === '--emulator'
  const config = JSON.parse(readFileSync('firebase.json', 'utf8'))
  const template = readFileSync(config.firestore.rules, 'utf8')
  const rules = test ? pinOwner(template, TEST_OWNER) : configureOwner(template, process.env.DATEHUB_OWNER_EMAIL)
  if (!test) config.auth = configureGoogle(process.env.DATEHUB_SUPPORT_EMAIL)
  mkdirSync('.firebase', { recursive: true })
  // Emulators use their own files, so they can never leave the test owner in a deployable configuration.
  config.firestore.rules = test ? '.firebase/emulator.rules' : '.firebase/owner.rules'
  writeFileSync(config.firestore.rules, rules, { mode: 0o600 })
  writeFileSync(test ? 'firebase.emulator.json' : 'firebase.generated.json', JSON.stringify(config, null, 2), { mode: 0o600 })
}
