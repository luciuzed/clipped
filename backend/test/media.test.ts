import { expect, it } from 'vitest'
import { clipPaths } from '../src/media.js'

it('keeps uploads out of the playback folder', () => {
  const id = 'f0a7b003-0382-4fd6-8497-7aa57e600dcc'
  const paths = clipPaths(id)
  expect(paths.tmp).toBe('tmp/' + id)
  expect(paths.basePath).toBe('videos/' + id + '.mp4')
})

it('rejects file paths in place of clip ids', () => {
  expect(() => clipPaths('../originals')).toThrow('Invalid clip ID')
})
