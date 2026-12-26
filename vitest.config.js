import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.js'],
          unstubGlobals: true,
        },
      },
      {
        // Needs the Auth and Firestore emulators: run with `npm run test:rules`.
        test: {
          name: 'rules',
          include: ['tests/rules/**/*.test.js'],
          testTimeout: 60_000,
          hookTimeout: 60_000,
          fileParallelism: false,
        },
      },
    ],
  },
})
