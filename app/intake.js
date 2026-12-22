// Reads folders, files and .zip archives in the browser. No library, no network.
import { isIgnored, isReadable } from '../engine/parse.js';
const MAX = 8 * 1024 * 1024;

async function unzip(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf), dec = new TextDecoder(), out = [];
  let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This .zip file could not be read.');
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0 && v.getUint32(p, true) === 0x02014b50; i--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), full = v.getUint32(p + 24, true), n = v.getUint16(p + 28, true), x = v.getUint16(p + 30, true), c = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const path = dec.decode(u.subarray(p + 46, p + 46 + n)); p += 46 + n + x + c;
    if (path.endsWith('/') || isIgnored(path)) continue;
    if (!isReadable(path) || full > MAX) { out.push({ path, text: null }); continue; }
    const s = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), raw = u.subarray(s, s + size);
    const bytes = method === 0 ? raw : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    out.push({ path, text: dec.decode(bytes) });
  }
  return out;
}
async function one(path, file) {
  if (/\.zip$/i.test(path)) return unzip(await file.arrayBuffer());
  if (isIgnored(path)) return [];
  return [{ path, text: isReadable(path) && file.size <= MAX ? await file.text() : null }];
}
export async function fromInput(list) {
  const out = []; for (const f of list) out.push(...await one(f.webkitRelativePath || f.name, f)); return tidy(out);
}
export async function fromDrop(dt) {
  const roots = [...dt.items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  if (!roots.length) return fromInput(dt.files);
  const out = [], walk = async (e, path) => {
    if (isIgnored(path + (e.isDirectory ? '/' : ''))) return;
    if (e.isFile) { out.push(...await one(path, await new Promise((a, b) => e.file(a, b)))); return; }
    const r = e.createReader(); for (;;) { const l = await new Promise((a, b) => r.readEntries(a, b)); if (!l.length) break; for (const x of l) await walk(x, path + '/' + x.name); }
  };
  for (const e of roots) await walk(e, e.name); return tidy(out);
}
// Drop a shared top folder, so paths match the ones in CI.
function tidy(files) {
  const top = files.length && files[0].path.split('/')[0];
  const shared = files.length && files.every(f => f.path.startsWith(top + '/'));
  return { name: shared ? top : files.length === 1 ? files[0].path : 'Your files', files: shared ? files.map(f => ({ ...f, path: f.path.slice(top.length + 1) })) : files };
}
