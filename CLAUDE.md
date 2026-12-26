# CLAUDE.md

@AGENTS.md

## Claude Code notes

- `AGENTS.md` (imported above) is the source of truth for commands, layout and rules. Update it there, not here, so other agents see the same guidance.
- `npm start` runs until it's stopped. Start it in the background, or don't start it unless asked.
- On Windows, the emulators need `java` on `PATH`. If `npm run test:rules` fails with a Java error, say so instead of skipping the suite.
