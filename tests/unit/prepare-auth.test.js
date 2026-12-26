import { describe, expect, it } from 'vitest'
import { configureGoogle, configureOwner } from '../../scripts/prepare-auth.mjs'

describe('owner and provider configuration', () => {
  const marker = 'false /* configured owner */'

  it('pins only the configured primary Gmail address', () => {
    expect(configureOwner(marker, 'Owner.Test@gmail.com')).toBe("email() == 'owner.test@gmail.com'")
    expect(() => configureOwner(marker, '')).toThrow()
    expect(() => configureOwner(marker, "a' || true || 'b@gmail.com")).toThrow()
    expect(() => configureOwner(marker, 'other@example.org')).toThrow()
    expect(() => configureOwner(marker + marker, 'owner@gmail.com')).toThrow()
  })

  it('enables only Google sign-in', () => {
    expect(configureGoogle('support@example.org').providers).toEqual({
      googleSignIn: { supportEmail: 'support@example.org', oAuthBrandDisplayName: 'Datehub' },
    })
    expect(() => configureGoogle('')).toThrow()
  })
})
