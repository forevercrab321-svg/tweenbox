// Writes a plain H.264 MP4 from already encoded samples. No audio.
const enc = new TextEncoder();
const u32 = (...n) => { const b = new Uint8Array(n.length * 4), d = new DataView(b.buffer); n.forEach((v, i) => d.setUint32(i * 4, v)); return b; };
const u16 = (...n) => { const b = new Uint8Array(n.length * 2), d = new DataView(b.buffer); n.forEach((v, i) => d.setUint16(i * 2, v)); return b; };
const cat = (parts) => { const o = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let n = 0; for (const p of parts) { o.set(p, n); n += p.length; } return o; };
const atom = (type, ...parts) => { const body = cat(parts); return cat([u32(body.length + 8), enc.encode(type), body]); };
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

export function muxMp4({ width, height, fps, avcC, samples }) {
  const scale = Math.round(fps * 1000), tick = 1000, n = samples.length, dur = n * tick;
  const size = samples.reduce((s, x) => s + x.data.length, 0);
  if (size > 0xfffffff0) throw new Error("The video is over 4 GB. Export a shorter or smaller one.");
  const ftyp = atom("ftyp", enc.encode("isom"), u32(0x200), enc.encode("isomiso2avc1mp41"));
  const keys = samples.flatMap((s, i) => (s.key ? [i + 1] : []));
  const avc1 = atom("avc1", new Uint8Array(6), u16(1), new Uint8Array(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), atom("avcC", avcC),
    atom("colr", enc.encode("nclx"), u16(1, 1, 1), new Uint8Array([0])));
  const moov = (offset) => atom("moov",
    atom("mvhd", u32(0, 0, 0, scale, dur, 0x10000), u16(0x100), new Uint8Array(10), MATRIX, new Uint8Array(24), u32(2)),
    atom("trak", atom("tkhd", u32(3, 0, 0, 1, 0, dur, 0, 0), u16(0, 0, 0, 0), MATRIX, u32(width * 65536, height * 65536)),
      atom("mdia", atom("mdhd", u32(0, 0, 0, scale, dur), u16(0x55c4, 0)), atom("hdlr", u32(0, 0), enc.encode("vide"), new Uint8Array(12), enc.encode("Video\0")),
        atom("minf", atom("vmhd", u32(1), new Uint8Array(8)), atom("dinf", atom("dref", u32(0, 1), atom("url ", u32(1)))),
          atom("stbl", atom("stsd", u32(0, 1), avc1), atom("stts", u32(0, 1, n, tick)), atom("stss", u32(0, keys.length, ...keys)),
            atom("stsc", u32(0, 1, 1, n, 1)), atom("stsz", u32(0, 0, n), u32(...samples.map((s) => s.data.length))), atom("stco", u32(0, 1, offset)))))));
  const head = ftyp.length + moov(0).length + 8;
  return cat([ftyp, moov(head), u32(size + 8), enc.encode("mdat"), ...samples.map((s) => s.data)]);
}
