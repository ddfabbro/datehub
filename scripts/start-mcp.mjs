// Runs the built MCP server against the local emulators.
process.env.DATEHUB_EMULATOR = '1'
await import('../dist/mcp/server.mjs')
