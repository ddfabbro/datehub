# Security policy

## Reporting a vulnerability

Please don't open a public issue for security problems. Report them privately through [GitHub's private vulnerability reporting](https://github.com/ddfabbro/datehub/security/advisories/new) when available.

Include the steps to reproduce and what an attacker could gain. You'll get an answer as soon as possible. Remove tokens, email addresses and planner content.

If the form is unavailable, open an issue titled **Private contact requested** and tag @ddfabbro. Leave all vulnerability details out of the issue.

## Scope

Datehub uses verified Google sign-in and [Firestore rules](docs/ARCHITECTURE.md). Please report ways to compromise access, including attempts to

- claim ownership or accept another account's invitation,
- bypass roles or keep access after revocation,
- inject script through dashboard content.

The Firebase web configuration in a hosted bundle is public. Never include private credentials or owner details in a web configuration.
