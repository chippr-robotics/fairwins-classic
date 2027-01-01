// The IPFS settings can carry a credential, so they are device-only (spec 069 rule, spec 128).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { syncedObjects } from '../../lib/backup/syncedObjects'
import { IPFS_PREF_KEY, saveIpfsUpload } from '../../lib/network/ipfsSettingsStore'

describe('IPFS settings and the backup', () => {
  it('are in no synced object', () => {
    localStorage.clear()
    saveIpfsUpload({ mode: 'member', url: 'https://pin.example', authMode: 'bearer', authToken: 'sekret-marker' })
    expect(localStorage.getItem('fw_global_prefs')).toContain('sekret-marker')
    const source = readFileSync(resolve(process.cwd(), 'src/lib/backup/syncedObjects.js'), 'utf8')
    expect(source).not.toMatch(new RegExp(`${IPFS_PREF_KEY}|ipfsSettingsStore`))
    for (const object of syncedObjects) {
      const loaded = object.load?.('0x1111111111111111111111111111111111111111')
      expect(JSON.stringify(loaded ?? null), object.key).not.toContain('sekret-marker')
    }
  })
})
