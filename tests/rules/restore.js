import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'

// Never log the backup or include it in assertion diffs.
export async function rehearseRestore(cloud, open, empty, date) {
  assert.equal(cloud.emulated, true)
  const path = process.env.DATEHUB_REHEARSAL_FILE
  const source = path ? JSON.parse(readFileSync(path, 'utf8')) : {
    name: 'Weekend plans', next: 9, catalog: ['Day trips'],
    items: [{
      ...date, id: 7, labels: 'Day trips', coords: '10,20',
      comments: [{ author: 'Alex', msg: 'Yes', date: '2026-01-01', reactions: { heart: ['Sam'] } }],
      history: [{ by: 'Sam', message: 'Updated', day: '2026-01-01', after: 1 }],
    }],
  }
  const expected = { catalog: [], ...source, items: [...source.items].sort((a, b) => b.id - a.id) }
  const verify = (actual, wanted) => {
    assert.ok(isDeepStrictEqual(actual, wanted), 'Stored dashboard differs from the backup')
  }

  await assert.rejects(cloud.restore(empty.board, source, empty.rev + 1), /Another editor/)
  verify((await open()).board, empty.board)
  await cloud.restore(empty.board, source, empty.rev)
  const restored = await open()
  verify(restored.board, expected)
  if (source.items.length) {
    // Supply a stale empty client view to exercise the server-side check.
    await assert.rejects(cloud.restore(empty.board, source, restored.rev), /empty dashboard/)
  }
  // One invalid write must leave the whole transaction unchanged.
  await assert.rejects(cloud.save(restored.board, {
    ...restored.board, name: 'Rejected', items: [{ ...date, s: 5 }],
  }, restored.rev), err => err.code === 'permission-denied')
  verify((await open()).board, expected)
  await cloud.save(restored.board, empty.board, restored.rev)
  const reverted = await open()
  verify(reverted.board, empty.board)
  return reverted.rev
}
