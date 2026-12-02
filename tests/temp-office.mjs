import { mkdtemp, rm, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export async function temporaryOffice(label) {
  const directory = await mkdtemp(join(tmpdir(), 'off-work-' + label + '-'))
  return {
    directory,
    async dispose() {
      for (const name of [
        'office.sqlite',
        'office.sqlite-wal',
        'office.sqlite-shm',
      ])
        await rm(join(directory, name), { force: true })
      await rmdir(directory)
    },
  }
}
