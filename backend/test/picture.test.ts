import { expect, it } from 'vitest'
import { normalizedPicture } from '../src/media.js'

it('accounts for phone rotation before scaling video', () => {
  const picture = normalizedPicture({
    index: 0,
    codec_type: 'video',
    width: 640,
    height: 360,
    side_data_list: [{ rotation: 90 }],
  })
  expect(picture.filter).toContain('scale=360:640')
})
