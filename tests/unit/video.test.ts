import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { withoutPlace } from '../../src/features/dirt/video.ts'

const clip = readFileSync('tests/fixtures/clip.mov')
const clean = async (b: Uint8Array<ArrayBuffer>) => Buffer.from(await (await withoutPlace(new Blob([b]))).arrayBuffer())
const box = (type: string, ...body: Buffer[]) => { const b = Buffer.concat([Buffer.alloc(8), ...body]); b.writeUInt32BE(b.length); b.write(type, 4, 'latin1'); return b }

describe('відео без координат', () => {
  it('прибирає місце зйомки, а самі кадри й зсуви не чіпає', async () => {
    expect(clip.includes('+50.4501+030.5234')).toBe(true)
    const out = await clean(new Uint8Array(clip))
    expect(out.includes('50.4501')).toBe(false)
    expect(out.includes('location')).toBe(false)
    expect(out.length).toBe(clip.length)
    const data = (b: Buffer) => { const at = b.indexOf('mdat'); return b.subarray(at, at + b.readUInt32BE(at - 4) - 4) }
    expect(data(out).equals(data(clip))).toBe(true)
  })
  it('прибирає блоки в доріжках, поза moov і з довгим розміром', async () => {
    const secret = Buffer.from('+50.45+030.52/')
    const long = Buffer.concat([Buffer.alloc(16), secret]); long.writeUInt32BE(1); long.write('uuid', 4, 'latin1'); long.writeBigUInt64BE(BigInt(long.length), 8)
    const file = Buffer.concat([box('ftyp', Buffer.alloc(8)), box('moov', box('mvhd', Buffer.alloc(20)), box('udta', secret), box('trak', box('tkhd', Buffer.alloc(4)), box('meta', secret))), long, box('meta', secret), box('mdat', Buffer.from('кадри'))])
    const out = await clean(new Uint8Array(file))
    expect(out.includes('50.45')).toBe(false)
    expect([out.length, out.includes('кадри'), out.includes('tkhd')]).toEqual([file.length, true, true])
  })
  it('не відео, обрізане й без опису відхиляє', async () => {
    const cut = new Uint8Array(clip.subarray(0, clip.length - 500))
    for (const bad of [new Uint8Array(Buffer.from('просто текст, а не відео')), new Uint8Array(3), cut, new Uint8Array(box('ftyp', Buffer.alloc(8)))]) await expect(clean(bad)).rejects.toThrow(/відео|Відео/)
  })
})
