// Encrypts small values that leave the server and come back, so it needs no database.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'

export function createSeal(secret, now = Date.now) {
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'datehub-mcp', 32))
  return {
    /** `type` keeps one kind of value from being used as another. `seconds` is how long it stays valid. */
    seal(type, data, seconds) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(type))
      const text = JSON.stringify({ data, expires: seconds ? now() + seconds * 1000 : null })
      return Buffer.concat([iv, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url')
    },
    /** Returns the data, or null when it was changed, has expired or is of another type. */
    unseal(type, value) {
      try {
        const bytes = Buffer.from(value, 'base64url')
        const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12), { authTagLength: 16 })
        decipher.setAAD(Buffer.from(type)).setAuthTag(bytes.subarray(-16))
        const { data, expires } = JSON.parse(decipher.update(bytes.subarray(12, -16), undefined, 'utf8') + decipher.final('utf8'))
        return expires === null || expires > now() ? data : null
      } catch {
        return null
      }
    },
  }
}
