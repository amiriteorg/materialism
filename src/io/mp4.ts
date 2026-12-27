// Puts H.264 pictures from the browser's own encoder into an MP4 file (ISO/IEC 14496-12 and -14). It writes one video
// track with an even frame rate and no sound, which is all that a turntable needs.
import { join } from './png.ts'

export interface Sample {
  data: Uint8Array
  key: boolean
  /** The number of the picture. Some encoders give the pictures in another order than they are shown in. */
  shown?: number
}

export interface Track {
  width: number
  height: number
  fps: number
  /** The decoder's settings, as the encoder gives them (avcC). */
  avcC: Uint8Array
  samples: Sample[]
}

const text = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0))
const u8 = (...n: number[]): Uint8Array => Uint8Array.from(n)
const u16 = (...n: number[]): Uint8Array => Uint8Array.from(n.flatMap((x) => [(x >> 8) & 255, x & 255]))
const u32 = (...n: number[]): Uint8Array => {
  const out = new Uint8Array(n.length * 4)
  const v = new DataView(out.buffer)
  n.forEach((x, i) => v.setUint32(i * 4, x))
  return out
}
const box = (name: string, ...parts: Uint8Array[]): Uint8Array => join([u32(8 + parts.reduce((n, p) => n + p.length, 0)), text(name), ...parts])
const full = (name: string, version: number, flags: number, ...parts: Uint8Array[]): Uint8Array => box(name, u32((version << 24) | flags), ...parts)
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000)

export function writeMp4(track: Track): Uint8Array {
  const { width, height, fps, samples } = track
  const scale = Math.round(fps * 1000)
  const duration = samples.length * 1000
  // How much later than its turn each picture is shown. All of them wait for the latest one
  const late = samples.map((s, i) => (s.shown ?? i) - i)
  const wait = Math.max(0, ...late.map((x) => -x))
  const keys = samples.flatMap((s, i) => (s.key ? [i + 1] : []))
  const head = box('ftyp', text('isom'), u32(0x200), text('isomiso2avc1mp41'))

  const avc1 = box(
    'avc1',
    new Uint8Array(6), u16(1),
    new Uint8Array(16),
    u16(width, height),
    u32(0x480000, 0x480000, 0),
    u16(1),
    new Uint8Array(32),
    u16(24, 0xffff),
    box('avcC', track.avcC),
    // Full brightness range is off, and the colours are those of HD video (BT.709)
    box('colr', text('nclx'), u16(1, 1, 1), u8(0)),
  )
  const moov = (offset: number): Uint8Array =>
    box(
      'moov',
      full('mvhd', 0, 0, u32(0, 0, scale, duration, 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, new Uint8Array(24), u32(2)),
      box(
        'trak',
        full('tkhd', 0, 3, u32(0, 0, 1, 0, duration, 0, 0), u16(0, 0, 0, 0), MATRIX, u32(width * 65536, height * 65536)),
        ...(wait > 0 ? [box('edts', full('elst', 0, 0, u32(1, duration, wait * 1000), u16(1, 0)))] : []),
        box(
          'mdia',
          full('mdhd', 0, 0, u32(0, 0, scale, duration), u16(0x55c4, 0)),
          full('hdlr', 0, 0, u32(0), text('vide'), new Uint8Array(12), text('Video\0')),
          box(
            'minf',
            full('vmhd', 0, 1, new Uint8Array(8)),
            box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
            box(
              'stbl',
              full('stsd', 0, 0, u32(1), avc1),
              full('stts', 0, 0, u32(1, samples.length, 1000)),
              ...(late.some((x) => x !== 0) ? [full('ctts', 0, 0, u32(samples.length, ...late.flatMap((x) => [1, (x + wait) * 1000])))] : []),
              ...(keys.length === samples.length ? [] : [full('stss', 0, 0, u32(keys.length, ...keys))]),
              full('stsc', 0, 0, u32(1, 1, samples.length, 1)),
              full('stsz', 0, 0, u32(0, samples.length, ...samples.map((s) => s.data.length))),
              full('stco', 0, 0, u32(1, offset)),
            ),
          ),
        ),
      ),
    )
  const size = moov(0).length
  const bytes = samples.reduce((n, s) => n + s.data.length, 0)
  if (bytes + size > 0xf0000000) throw new Error('The film is larger than 4 GB. Make it shorter or smaller.')
  const start = head.length + size + 8
  return join([head, moov(start), u32(bytes + 8), text('mdat'), ...samples.map((s) => s.data)])
}
