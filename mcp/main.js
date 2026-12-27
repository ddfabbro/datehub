// Starts the MCP server with the settings from the environment.
import { createApp, serve, version } from './app.js'
import { loadSettings } from './settings.js'

try {
  const settings = loadSettings()
  await serve(createApp(settings), settings)
  console.log(`Datehub MCP server ${version} is ready at ${settings.url}/mcp`)
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
