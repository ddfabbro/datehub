// Google and Firebase sign-in over HTTP. The server holds no admin credentials: it only ever acts as the user.
const TIMEOUT = 8000

async function post(fetcher, url, body, headers) {
  const response = await fetcher(url, { method: 'POST', body, headers, signal: AbortSignal.timeout(TIMEOUT) })
  const data = await response.json().catch(() => ({}))
  if (response.ok) return data
  const code = data.error?.message || data.error || String(response.status)
  throw Object.assign(new Error(`Sign-in service answered ${code}`), { code, status: response.status })
}

export function createIdentity(settings, fetcher = fetch) {
  const { emulator, apiKey, url } = settings
  const service = name => `${emulator ? `http://${emulator.auth}/` : 'https://'}${name}`
  const redirect = `${url}/callback`

  return {
    googleUrl(state, challenge) {
      if (emulator) return `${redirect}?${new URLSearchParams({ state, code: 'test@example.com' })}`
      return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
        client_id: settings.googleClientId, redirect_uri: redirect, response_type: 'code', scope: 'openid email profile',
        state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
      })}`
    },
    /** Turns Google's answer into a Firebase session. */
    async signIn(code, verifier) {
      const google = emulator
        ? JSON.stringify({ sub: code, email: code, email_verified: true, name: code.split('@')[0] })
        : (await post(fetcher, 'https://oauth2.googleapis.com/token', new URLSearchParams({
            grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect,
            client_id: settings.googleClientId, client_secret: settings.googleClientSecret,
          }))).id_token
      const user = await post(fetcher, service(`identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${apiKey}`),
        JSON.stringify({
          postBody: String(new URLSearchParams({ id_token: google, providerId: 'google.com' })),
          requestUri: url, returnSecureToken: true,
        }), { 'Content-Type': 'application/json' })
      if (!user.idToken || !user.refreshToken) throw new Error('Firebase did not return a session.')
      return { idToken: user.idToken, refreshToken: user.refreshToken }
    },
    /** Returns null when Firebase no longer accepts the session. */
    async refresh(refreshToken) {
      try {
        const user = await post(fetcher, service(`securetoken.googleapis.com/v1/token?key=${apiKey}`),
          new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }))
        return { idToken: user.id_token, refreshToken: user.refresh_token, seconds: Number(user.expires_in) }
      } catch (error) {
        if (error.status === 400 && /TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN/.test(error.code)) return null
        throw error
      }
    },
  }
}
