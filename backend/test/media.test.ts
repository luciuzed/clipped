import assert from 'node:assert/strict'
import { it } from 'node:test'
import { clipPaths } from '../src/media.js'

it('keeps uploads out of the playback folder', () => {
  const id = 'f0a7b003-0382-4fd6-8497-7aa57e600dcc'
  const paths = clipPaths(id)
  assert.equal(paths.tmp, 'tmp/' + id)
  assert.equal(paths.basePath, 'videos/' + id + '.mp4')
})

it('rejects file paths in place of clip ids', () => {
  assert.throws(() => clipPaths('../originals'), /Invalid clip ID/)
})
