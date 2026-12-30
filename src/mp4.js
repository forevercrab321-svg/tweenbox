// Writes a plain MP4 from already encoded samples: H.264 video and, if there is sound, AAC audio.
const enc = new TextEncoder();
const u32 = (...n) => { const b = new Uint8Array(n.length * 4), d = new DataView(b.buffer); n.forEach((v, i) => d.setUint32(i * 4, v)); return b; };
const u16 = (...n) => { const b = new Uint8Array(n.length * 2), d = new DataView(b.buffer); n.forEach((v, i) => d.setUint16(i * 2, v)); return b; };
const cat = (parts) => { const o = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let n = 0; for (const p of parts) { o.set(p, n); n += p.length; } return o; };
const atom = (type, ...parts) => { const body = cat(parts); return cat([u32(body.length + 8), enc.encode(type), body]); };
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

const desc = (tag, ...parts) => { const b = cat(parts); return cat([new Uint8Array([tag, b.length]), b]); };

// audio (optional): { asc, rate, channels, skip, length, samples: [Uint8Array] }, 1024 frames of sound per sample; skip is the encoder's silent start.
export function muxMp4({ width, height, fps, avcC, samples, audio }) {
  const scale = Math.round(fps * 1000), tick = 1000, n = samples.length, dur = n * tick;
  const size = samples.reduce((s, x) => s + x.data.length, 0) + (audio ? audio.samples.reduce((s, x) => s + x.length, 0) : 0);
  if (size > 0xf0000000) throw new Error("The video is over 4 GB. Export a shorter or smaller one.");
  const ftyp = atom("ftyp", enc.encode("isom"), u32(0x200), enc.encode("isomiso2avc1mp41"));
  // With sound, one second of video and one of sound take turns, so players need not jump around the file.
  const V = samples.map((s) => s.data), A = audio ? audio.samples : [], vStep = audio ? Math.max(1, Math.round(fps)) : n, aStep = audio ? Math.max(1, Math.round((audio.rate * vStep) / fps / 1024)) : 1, order = [], chunks = { v: [], a: [] };
  let at = 0; const put = (list, k, from, count) => { const part = list.slice(from, from + count); if (!part.length) return; chunks[k].push([at, part.length]); for (const p of part) { order.push(p); at += p.length; } };
  for (let i = 0; i * vStep < V.length || i * aStep < A.length; i++) { put(V, "v", i * vStep, vStep); put(A, "a", i * aStep, aStep); }
  const tables = (k, list, delta, offset) => { const c = chunks[k], runs = c.flatMap(([, m], i) => (i && c[i - 1][1] === m ? [] : [i + 1, m, 1]));
    return [atom("stts", u32(0, 1, list.length, delta)), atom("stsc", u32(0, runs.length / 3, ...runs)), atom("stsz", u32(0, 0, list.length), cat(list.map((x) => u32(x.length)))), atom("stco", u32(0, c.length, ...c.map(([o]) => o + offset)))]; };
  const dinf = atom("dinf", atom("dref", u32(0, 1), atom("url ", u32(1))));
  const keys = samples.flatMap((s, i) => (s.key ? [i + 1] : []));
  const avc1 = atom("avc1", new Uint8Array(6), u16(1), new Uint8Array(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), atom("avcC", avcC),
    atom("colr", enc.encode("nclx"), u16(1, 1, 1), new Uint8Array([0])));
  const sound = (offset) => {
    const { asc, rate, channels, skip, length } = audio, long = Math.min(dur, Math.round((length / rate) * scale));
    const esds = atom("esds", u32(0), desc(3, u16(0), new Uint8Array([0]), desc(4, new Uint8Array([0x40, 0x15, 0, 0, 0]), u32(0, 0), desc(5, asc)), desc(6, new Uint8Array([2]))));
    const mp4a = atom("mp4a", new Uint8Array(6), u16(1), new Uint8Array(8), u16(channels, 16, 0, 0), u32(rate * 65536), esds);
    return atom("trak", atom("tkhd", u32(3, 0, 0, 2, 0, long, 0, 0), u16(0, 1, 0x100, 0), MATRIX, u32(0, 0)), atom("edts", atom("elst", u32(0, 1, long, skip, 0x10000))),
      atom("mdia", atom("mdhd", u32(0, 0, 0, rate, A.length * 1024), u16(0x55c4, 0)), atom("hdlr", u32(0, 0), enc.encode("soun"), new Uint8Array(12), enc.encode("Sound\0")),
        atom("minf", atom("smhd", u32(0, 0)), dinf, atom("stbl", atom("stsd", u32(0, 1), mp4a), ...tables("a", A, 1024, offset)))));
  };
  const moov = (offset) => atom("moov",
    atom("mvhd", u32(0, 0, 0, scale, dur, 0x10000), u16(0x100), new Uint8Array(10), MATRIX, new Uint8Array(24), u32(audio ? 3 : 2)),
    atom("trak", atom("tkhd", u32(3, 0, 0, 1, 0, dur, 0, 0), u16(0, 0, 0, 0), MATRIX, u32(width * 65536, height * 65536)),
      atom("mdia", atom("mdhd", u32(0, 0, 0, scale, dur), u16(0x55c4, 0)), atom("hdlr", u32(0, 0), enc.encode("vide"), new Uint8Array(12), enc.encode("Video\0")),
        atom("minf", atom("vmhd", u32(1), new Uint8Array(8)), dinf, atom("stbl", atom("stsd", u32(0, 1), avc1), atom("stss", u32(0, keys.length, ...keys)), ...tables("v", V, tick, offset))))),
    ...(audio ? [sound(offset)] : []));
  const head = ftyp.length + moov(0).length + 8;
  return cat([ftyp, moov(head), u32(size + 8), enc.encode("mdat"), ...order]);
}
