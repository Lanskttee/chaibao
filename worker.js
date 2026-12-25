/* 解压引擎：7-Zip(WASM) + OPFS 流式写盘，内存只占缓冲区大小 */
importScripts('7zz.umd.js');

let wasmMod = null;
async function getMod() {
  if (wasmMod) return wasmMod;
  try { wasmMod = await WebAssembly.compileStreaming(fetch('7zz.wasm')); }
  catch (e) { wasmMod = await WebAssembly.compile(await (await fetch('7zz.wasm')).arrayBuffer()); }
  return wasmMod;
}

const post = (m) => self.postMessage(m);
const log = (text, cls) => post({ type: 'log', text, cls });

/* 每次调用都新建一个 7z 实例（7z 的 main 不可重入；实例很轻，用完即被回收） */
async function run7z(args, vols, sink) {
  const mod = await getMod();
  const out = [], err = [];
  const sz = await SevenZip({
    instantiateWasm(imports, cb) { WebAssembly.instantiate(mod, imports).then(i => cb(i)); return {}; },
    print: s => out.push(s), printErr: s => err.push(s),
  });
  const FS = sz.FS;
  FS.mkdir('/in');
  FS.mount(sz.WORKERFS, { blobs: vols.map(v => ({ name: v.name, data: v.blob })) }, '/in');
  FS.chdir('/in');
  if (sink) {
    // 把 stdout(fd 1) 换成自定义设备，7z -so 的输出按块直接写到磁盘
    const dev = FS.makedev(64, 0);
    FS.registerDevice(dev, {
      open() {}, close() {}, read() { return 0; },
      write(st, buf, off, len) { sink(buf.subarray(off, off + len)); return len; },
    });
    FS.mkdev('/sink', dev);
    FS.close(FS.getStream(1));
    FS.open('/sink', 'w');
  }
  let code;
  try { code = sz.callMain(args); } catch (e) { code = -1; err.push(String(e && e.message || e)); }
  return { code, out: out.join('\n'), err: err.join('\n') };
}

/* ---------- 文件名清洗：xxx.z删i除p → xxx.zip ---------- */
const ARC_EXT = ['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'xz', 'txz', 'bz2', 'tbz', 'zst', 'cab', 'iso', 'lzh', 'arj', 'wim', 'dzip', 'zipx'];
const MEDIA_EXT = ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'flv', 'wmv', 'ts', 'm2ts', 'mts', 'rmvb', 'rm', 'mpg', 'mpeg', '3gp',
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'bmp', 'mp3', 'm4a', 'aac', 'flac', 'wav', 'ogg', 'pdf', 'txt', 'srt', 'ass', 'url', 'html', 'htm'];
const KNOWN_EXT = new Set([...ARC_EXT, ...MEDIA_EXT]);
const isVolExt = s => /^(\d{3}|z\d{2}|r\d{2}|part\d+)$/i.test(s);

function cleanName(n) {
  n = n.split(/[\\/]/).pop().replace(/[\u0000-\u001f]/g, '').trim() || 'file';
  const parts = n.split('.');
  if (parts.length < 2) return n;
  // 去掉结尾不含任何字母数字的伪后缀：xxx.7z.删除
  while (parts.length > 2 && !/[A-Za-z0-9]/.test(parts[parts.length - 1])) parts.pop();
  for (let i = parts.length - 1; i >= Math.max(1, parts.length - 3); i--) {
    const s = parts[i], t = s.replace(/[^A-Za-z0-9]/g, '');
    if (t !== s && t && (KNOWN_EXT.has(t.toLowerCase()) || isVolExt(t))) parts[i] = t;
  }
  return parts.join('.');
}
const extOf = n => { const m = n.match(/\.([^.]+)$/); return m ? m[1].toLowerCase() : ''; };

/* ---------- 文件头识别 ---------- */
function sniff(h) {
  const s = (o, str) => { for (let i = 0; i < str.length; i++) if (h[o + i] !== str.charCodeAt(i)) return false; return true; };
  if (h[0] === 0x50 && h[1] === 0x4B && (h[2] === 3 || h[2] === 5 || h[2] === 7)) return { arc: 'zip' };
  if (h[0] === 0x55 && h[1] === 0x41 && (h[2] === 3 || h[2] === 5) && h[3] === h[2] + 1) return { arc: 'dzip' };
  if (s(0, '7z\xBC\xAF\x27\x1C')) return { arc: '7z' };
  if (s(0, 'Rar!\x1A\x07')) return { arc: 'rar' };
  if (h[0] === 0x1F && h[1] === 0x8B) return { arc: 'gz' };
  if (s(0, '\xFD7zXZ\x00')) return { arc: 'xz' };
  if (s(0, 'BZh') && h[3] >= 0x31 && h[3] <= 0x39) return { arc: 'bz2' };
  if (s(0, '\x28\xB5\x2F\xFD')) return { arc: 'zst' };
  if (s(257, 'ustar')) return { arc: 'tar' };
  if (s(0, 'MSCF')) return { arc: 'cab' };
  if (s(4, 'ftyp')) {
    const b = String.fromCharCode(h[8], h[9], h[10], h[11]);
    if (b === 'qt  ') return { media: 'mov', ok: ['mov', 'mp4'] };
    if (b === 'M4A ') return { media: 'm4a', ok: ['m4a'] };
    if (/heic|heix|mif1/.test(b)) return { media: 'heic', ok: ['heic', 'heif'] };
    return { media: 'mp4', ok: ['mp4', 'm4v', 'mov', '3gp'] };
  }
  if (s(0, '\x1A\x45\xDF\xA3')) {
    const t = String.fromCharCode(...h.subarray(0, 64));
    return t.includes('webm') ? { media: 'webm', ok: ['webm', 'mkv'] } : { media: 'mkv', ok: ['mkv', 'webm', 'mka'] };
  }
  if (s(0, 'RIFF') && s(8, 'AVI ')) return { media: 'avi', ok: ['avi'] };
  if (s(0, 'RIFF') && s(8, 'WAVE')) return { media: 'wav', ok: ['wav'] };
  if (s(0, 'RIFF') && s(8, 'WEBP')) return { media: 'webp', ok: ['webp'] };
  if (s(0, 'FLV')) return { media: 'flv', ok: ['flv'] };
  if (s(0, '\x30\x26\xB2\x75\x8E\x66\xCF\x11')) return { media: 'wmv', ok: ['wmv', 'asf', 'wma'] };
  if (s(0, '.RMF')) return { media: 'rmvb', ok: ['rmvb', 'rm'] };
  if (h[0] === 0x47 && h[188] === 0x47) return { media: 'ts', ok: ['ts', 'mts', 'm2ts'] };
  if (s(0, '\x00\x00\x01\xBA')) return { media: 'mpg', ok: ['mpg', 'mpeg', 'vob'] };
  if (s(0, '\xFF\xD8\xFF')) return { media: 'jpg', ok: ['jpg', 'jpeg'] };
  if (s(0, '\x89PNG')) return { media: 'png', ok: ['png'] };
  if (s(0, 'GIF8')) return { media: 'gif', ok: ['gif'] };
  if (s(0, '%PDF')) return { media: 'pdf', ok: ['pdf'] };
  if (s(0, 'ID3')) return { media: 'mp3', ok: ['mp3'] };
  if (s(0, 'fLaC')) return { media: 'flac', ok: ['flac'] };
  if (s(0, 'OggS')) return { media: 'ogg', ok: ['ogg', 'ogv', 'opus'] };
  return {};
}
const NO_RECURSE = new Set(['docx', 'xlsx', 'pptx', 'apk', 'ipa', 'jar', 'epub', 'odt', 'ods', 'xapk', 'aab']);
function archiveLike(name, info) {
  const e = extOf(name);
  if (NO_RECURSE.has(e)) return false;
  if (info.arc) return true;
  if (info.media) return false;
  return ARC_EXT.includes(e) || isVolExt(e) || /\.part\d+\.rar$/i.test(name);
}
async function head(blob, n = 512) { return new Uint8Array(await blob.slice(0, n).arrayBuffer()); }
const hex = u => Array.from(u.subarray(0, 16), b => b.toString(16).padStart(2, '0')).join(' ');

/* 分卷：只从“第一卷”打开，其余卷作为同目录文件挂载 */
function isPrimary(name) {
  let m;
  if ((m = name.match(/\.(\d{3})$/))) return +m[1] === 1;
  if ((m = name.match(/\.part(\d+)\.rar$/i))) return +m[1] === 1;
  if (/\.(z|r)\d{2}$/i.test(name)) return false;
  return true;
}
function volBase(name) {
  return name.replace(/\.\d{3}$/, '').replace(/\.part\d+\.rar$/i, '.rar').replace(/\.(z|r)\d{2}$/i, (x) => x[1].toLowerCase() === 'z' ? '.zip' : '.rar').toLowerCase();
}

/* ---------- DZIP（解压专家格式）----------
   实测结构：标准 ZIP，但所有签名的 "PK" 换成了 "UA"，EOCD 之后另附 64 字节尾巴，
   中央目录里有 0x1A51 扩展字段（存文件的 SHA-256）。
   做法：不改原文件，用 Blob 切片拼出一个“签名改回 PK”的虚拟 ZIP（零拷贝、不占内存）。 */
async function dzipToZip(blob) {
  const tl = Math.min(blob.size, 65557 + 4096);
  const tailOff = blob.size - tl;
  const tail = new Uint8Array(await blob.slice(tailOff).arrayBuffer());
  const dv = new DataView(tail.buffer);
  const isSig = (u, i, a, b) => u[i] === 0x55 && u[i + 1] === 0x41 && u[i + 2] === a && u[i + 3] === b;
  let p = -1;
  for (let i = tl - 22; i >= 0; i--) if (isSig(tail, i, 5, 6)) { p = i; break; }
  if (p < 0) return null;
  const eocd = tailOff + p;
  const end = eocd + 22 + dv.getUint16(p + 20, true);
  const patches = [eocd];
  let cdSize = dv.getUint32(p + 12, true), cdOff = dv.getUint32(p + 16, true), cdEnd = eocd;
  if (p >= 20 && isSig(tail, p - 20, 6, 7)) {            // ZIP64
    patches.push(eocd - 20);
    const z64 = Number(dv.getBigUint64(p - 12, true));
    const r = new Uint8Array(await blob.slice(z64, z64 + 56).arrayBuffer()), rv = new DataView(r.buffer);
    if (isSig(r, 0, 6, 6)) { patches.push(z64); cdSize = Number(rv.getBigUint64(40, true)); cdOff = Number(rv.getBigUint64(48, true)); cdEnd = z64; }
  }
  const cdStart = cdEnd - cdSize, shift = cdStart - cdOff;
  if (cdStart < 0) return null;
  const cd = new Uint8Array(await blob.slice(cdStart, cdEnd).arrayBuffer()), cv = new DataView(cd.buffer);
  let o = 0;
  while (o + 46 <= cd.length && isSig(cd, o, 1, 2)) {
    patches.push(cdStart + o);
    let csize = cv.getUint32(o + 20, true), lho = cv.getUint32(o + 42, true);
    const usz = cv.getUint32(o + 24, true);
    const nl = cv.getUint16(o + 28, true), el = cv.getUint16(o + 30, true), cl = cv.getUint16(o + 32, true);
    // ZIP64 扩展字段
    let e = o + 46 + nl; const ee = e + el;
    while (e + 4 <= ee) {
      const id = cv.getUint16(e, true), sz = cv.getUint16(e + 2, true);
      if (id === 1) { let q = e + 4; if (usz === 0xFFFFFFFF) q += 8; if (csize === 0xFFFFFFFF) { csize = Number(cv.getBigUint64(q, true)); q += 8; } if (lho === 0xFFFFFFFF) lho = Number(cv.getBigUint64(q, true)); }
      e += 4 + sz;
    }
    const loc = lho + shift;
    const lh = new Uint8Array(await blob.slice(loc, loc + 30).arrayBuffer());
    if (lh.length === 30 && isSig(lh, 0, 3, 4)) {
      patches.push(loc);
      const lv = new DataView(lh.buffer);
      if (lv.getUint16(6, true) & 8) {                    // 数据描述符
        const dd = loc + 30 + lv.getUint16(26, true) + lv.getUint16(28, true) + csize;
        const db = new Uint8Array(await blob.slice(dd, dd + 4).arrayBuffer());
        if (isSig(db, 0, 7, 8)) patches.push(dd);
      }
    }
    o += 46 + nl + el + cl;
  }
  patches.sort((a, b) => a - b);
  const PK = new Uint8Array([0x50, 0x4B]);
  const parts = []; let last = 0;
  for (const q of patches) { if (q < last) continue; parts.push(blob.slice(last, q), PK); last = q + 2; }
  parts.push(blob.slice(last, end));
  return new Blob(parts);
}

/* ---------- 7z 列表解析 ---------- */
function parseList(txt) {
  const items = []; let cur = null;
  for (const line of txt.split('\n')) {
    const m = line.match(/^([A-Za-z ]+?) = (.*)$/);
    if (!m) { if (cur && !line.trim()) { items.push(cur); cur = null; } continue; }
    if (m[1] === 'Path') { if (cur) items.push(cur); cur = {}; }
    if (cur) cur[m[1]] = m[2];
  }
  if (cur) items.push(cur);
  return items.filter(it => it.Path !== undefined).map(it => {
    const a = (it.Attributes || '').trim();
    return {
      path: it.Path, size: it.Size === undefined || it.Size === '' ? NaN : Number(it.Size),
      dir: it.Folder === '+' || a.startsWith('D') || /(^|\s)d[rwx-]{9}/.test(a),
      enc: it.Encrypted === '+',
    };
  });
}

/* ZIP 里没标 UTF-8 的中文名（GBK）：自己读中央目录解码 */
async function zipNames(blob) {
  try {
    const tl = Math.min(blob.size, 65557);
    const tail = new Uint8Array(await blob.slice(blob.size - tl).arrayBuffer());
    const dv = new DataView(tail.buffer);
    let p = -1;
    for (let i = tl - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { p = i; break; }
    if (p < 0) return null;
    let cdSize = dv.getUint32(p + 12, true);
    const eocdAbs = blob.size - tl + p;
    if (cdSize === 0xFFFFFFFF && p >= 20 && dv.getUint32(p - 20, true) === 0x07064b50) {
      const z64 = Number(dv.getBigUint64(p - 12, true));
      const zb = new DataView(await blob.slice(blob.size - tl + 0, blob.size).arrayBuffer());
      const rel = z64 - (blob.size - tl);
      if (rel >= 0) cdSize = Number(zb.getBigUint64(rel + 40, true));
      else return null;
    }
    let cdStart = eocdAbs - cdSize;
    if (cdStart < 0) return null;
    // zip64 时 EOCD 前还有 zip64 记录，向前找中央目录签名
    let cd = new Uint8Array(await blob.slice(cdStart, eocdAbs).arrayBuffer());
    let cv = new DataView(cd.buffer);
    if (cv.byteLength < 4 || cv.getUint32(0, true) !== 0x02014b50) {
      const back = Math.min(cdStart, 76);
      cd = new Uint8Array(await blob.slice(cdStart - back, eocdAbs).arrayBuffer()); cv = new DataView(cd.buffer);
      let f = -1; for (let i = 0; i <= back; i++) if (cv.getUint32(i, true) === 0x02014b50) { f = i; break; }
      if (f < 0) return null; cd = cd.subarray(f); cv = new DataView(cd.buffer, cd.byteOffset);
    }
    const u8 = new TextDecoder('utf-8', { fatal: true }); let gbk;
    try { gbk = new TextDecoder('gbk'); } catch (e) { gbk = new TextDecoder('utf-8'); }
    const names = []; let o = 0;
    while (o + 46 <= cd.length && cv.getUint32(o, true) === 0x02014b50) {
      const flags = cv.getUint16(o + 8, true), nl = cv.getUint16(o + 28, true), el = cv.getUint16(o + 30, true), cl = cv.getUint16(o + 32, true);
      const raw = cd.subarray(o + 46, o + 46 + nl);
      let name;
      if (flags & 0x800) name = new TextDecoder().decode(raw);
      else { try { name = u8.decode(raw); } catch (e) { name = gbk.decode(raw); } }
      names.push(name); o += 46 + nl + el + cl;
    }
    return names;
  } catch (e) { return null; }
}

/* ---------- 密码 ---------- */
let pwList = [];        // 已保存的密码（主线程传入）
let pwWaiter = null;
function askPw(name, wrong) {
  return new Promise(res => { pwWaiter = res; post({ type: 'askPw', name, wrong }); });
}

/* ---------- 输出存储：优先 OPFS（边解边写硬盘）；浏览器不支持时退回内存模式 ---------- */
let jobDir, jobName, manifest, dirCounter, memMode = false, stage = '准备';

// 内存模式：每 8MB 打包成一个 Blob（Chromium 会把大 Blob 换到磁盘），尽量少占内存
class MemOut {
  constructor() { this.truncate(); }
  truncate() { this.parts = []; this.buf = []; this.bufLen = 0; this.blob = null; }
  write(chunk) { this.buf.push(chunk.slice()); this.bufLen += chunk.length; if (this.bufLen >= 8 << 20) this.flush(); }
  flush() { if (this.buf.length) { this.parts.push(new Blob(this.buf)); this.buf = []; this.bufLen = 0; } }
  close() { this.flush(); this.blob = new Blob(this.parts); }
}
async function opfsProblem() {
  try {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle('.probe', { create: true });
    const h = await fh.createSyncAccessHandle();
    h.write(new Uint8Array([1]), { at: 0 }); h.close();
    await root.removeEntry('.probe');
    return null;
  } catch (e) { return e || new Error('unknown'); }
}
async function mkDir(name) {
  return memMode ? { files: new Map() } : jobDir.getDirectoryHandle(name, { create: true });
}
async function openOut(dir, name) {
  if (memMode) { const o = new MemOut(); dir.files.set(name, o); return { h: o, getFile: async () => new File([o.blob], name) }; }
  const fh = await dir.getFileHandle(name, { create: true });
  const h = await fh.createSyncAccessHandle();
  return { h, getFile: () => fh.getFile() };
}
async function removeOut(dir, name) {
  if (memMode) { dir.files.delete(name); return; }
  try { await dir.removeEntry(name); } catch (e) {}
}
async function diagnose() {
  const L = ['浏览器：' + navigator.userAgent];
  if (lastPicked.length) await (async () => {
    try { new FileReaderSync().readAsArrayBuffer(lastPicked[0].slice(0, 16)); L.push('✅ 后台读取刚选的文件'); }
    catch (e) { L.push('❌ 后台读取刚选的文件：' + e.name + ': ' + e.message); }
  })();
  const t = async (name, fn) => {
    try { const r = await fn(); L.push('✅ ' + name + (r ? '：' + r : '')); }
    catch (e) { L.push('❌ ' + name + '：' + (e && e.name ? e.name + ': ' + e.message : String(e))); }
  };
  await t('7-Zip 引擎（WebAssembly）', async () => { const r = await run7z(['i'], []); if (r.code !== 0) throw new Error('返回码 ' + r.code); });
  await t('读取所选文件（FileReaderSync）', async () => { new FileReaderSync().readAsArrayBuffer(new Blob([new Uint8Array(4)])); });
  await t('本地存储目录（OPFS）', async () => { await navigator.storage.getDirectory(); });
  await t('本地存储写入（边解边写）', async () => { const e = await opfsProblem(); if (e) throw e; });
  await t('可用空间', async () => { const e = await navigator.storage.estimate(); return (e.quota / 1073741824).toFixed(1) + ' GB'; });
  return L;
}

async function writeManifest() {
  if (memMode) return;
  const fh = await jobDir.getFileHandle('manifest.json', { create: true });
  const h = await fh.createSyncAccessHandle();
  const data = new TextEncoder().encode(JSON.stringify(manifest));
  h.truncate(0); h.write(data, { at: 0 }); h.flush(); h.close();
}

async function listArchive(vols, primary, isTop) {
  const info = sniff(await head(primary.blob, 600));
  const tryList = async pw => {
    const r = await run7z(['l', '-slt', '-ba', '-bsp0', '-p' + pw, primary.name], vols);
    return r.code === 0 ? parseList(r.out) : null;
  };
  let items = await tryList('\u0001'), usedPw = null;
  if (!items) {
    // 可能是加密了文件名（7z -mhe / rar -hp），只有确认像压缩包时才尝试密码
    if (!(info.arc === '7z' || info.arc === 'rar' || (isTop && !info.media))) return null;
    for (const pw of pwList) { items = await tryList(pw); if (items) { usedPw = pw; break; } }
    if (!items && (info.arc === '7z' || info.arc === 'rar')) {
      let wrong = false;
      for (;;) {
        const pw = await askPw(primary.name, wrong);
        if (pw === null) return { cancelled: true };
        items = await tryList(pw); if (items) { usedPw = pw; post({ type: 'pwOK', pw }); break; }
        wrong = true;
      }
    }
    if (!items) return null;
  }
  if (info.arc === 'zip') {
    const names = await zipNames(primary.blob);
    if (names && names.length === items.length) items.forEach((it, i) => { it.path = names[i]; });
  }
  return { items, usedPw, info };
}

async function processArchive(vols, primary, depth, label) {
  let isDzip = false;
  if (sniff(await head(primary.blob, 600)).arc === 'dzip') {
    const z = await dzipToZip(primary.blob);
    if (z) { primary.blob = z; isDzip = true; } else log(`⚠️ ${label} 像是 DZIP，但结构不完整`, 'warn');
  }
  stage = '读取 ' + label;
  const L = await listArchive(vols, primary, depth === 0);
  if (!L) return 'na';
  if (L.cancelled) { log(`已跳过（未输入密码）：${label}`, 'warn'); return 'fail'; }
  const files = L.items.filter(it => !it.dir);
  log(`${'  '.repeat(depth)}📦 ${label}（${isDzip ? 'DZIP' : (L.info.arc || '压缩包')}，${files.length} 个文件）`);
  if (!files.length) return 'ok';

  const dname = 'd' + (dirCounter++);
  stage = '创建输出文件 ' + label;
  const dir = await mkDir(dname);
  const used = new Set();
  for (const f of files) {
    let n = cleanName(f.path), base = n, k = 1;
    while (used.has(n.toLowerCase())) { const m = base.match(/^(.*?)(\.[^.]*)?$/); n = `${m[1]}(${k++})${m[2] || ''}`; }
    used.add(n.toLowerCase()); f.out = n;
    f.o = await openOut(dir, n);
    f.h = f.o.h;
  }
  stage = '解压 ' + label;
  const total = files.reduce((a, f) => a + (isNaN(f.size) ? 0 : f.size), 0);
  const known = files.every(f => !isNaN(f.size));
  const needPw = files.some(f => f.enc);

  const attempt = async (pw) => {
    for (const f of files) f.h.truncate(0);
    let idx = 0, pos = 0, written = 0, last = 0;
    const sink = chunk => {
      while (chunk.length) {
        while (idx < files.length - 1 && files[idx].size === pos) { idx++; pos = 0; }
        const f = files[idx]; if (!f) return;
        const room = isNaN(f.size) || idx === files.length - 1 ? chunk.length : Math.min(chunk.length, f.size - pos);
        f.h.write(chunk.subarray(0, room), { at: pos });
        pos += room; written += room; chunk = chunk.subarray(room);
      }
      const now = Date.now();
      if (now - last > 250) { last = now; post({ type: 'prog', label, done: written, total }); }
    };
    const r = await run7z(['x', '-so', '-bsp0', '-p' + pw, primary.name], vols, sink);
    post({ type: 'prog', label, done: written, total, end: true });
    return r.code === 0 && (!known || written === total);
  };

  let ok = false;
  if (L.usedPw !== null) ok = await attempt(L.usedPw);
  else if (!needPw) ok = await attempt('\u0001');
  else {
    for (const pw of pwList) { if (await attempt(pw)) { ok = true; L.usedPw = pw; break; } }
    let wrong = false;
    while (!ok) {
      const pw = await askPw(label, wrong);
      if (pw === null) break;
      if (await attempt(pw)) { ok = true; post({ type: 'pwOK', pw }); }
      wrong = true;
    }
  }
  for (const f of files) { try { f.h.flush(); f.h.close(); } catch (e) {} }
  if (!ok) {
    log(`❌ 解压失败：${label}${needPw ? '（密码错误或文件损坏）' : '（文件可能损坏或分卷不全）'}`, 'err');
    for (const f of files) await removeOut(dir, f.out);
    return 'fail';
  }

  // 检查解出来的东西：还是压缩包就继续拆（套娃）
  const children = [];
  for (const f of files) {
    const file = await f.o.getFile();
    f.info = sniff(await head(file, 600));
    f.blob = file;
    if (depth < 12 && archiveLike(f.out, f.info)) children.push(f);
  }
  const consumed = new Set();
  if (children.length) {
    const cv = children.map(c => ({ name: c.out, blob: c.blob, base: volBase(c.out) }));
    for (const p of cv.filter(c => isPrimary(c.name))) {
      const group = cv.filter(c => c.base === p.base || c === p);
      const res = await processArchive(group, p, depth + 1, p.name);
      if (res === 'ok') group.forEach(g => consumed.add(g.name));
    }
  }
  for (const f of files) {
    if (consumed.has(f.out)) { await removeOut(dir, f.out); continue; }
    let name = f.out;
    if (f.info.media && !f.info.ok.includes(extOf(name))) name += '.' + f.info.media;
    const rec = { path: [dname, f.out], name, size: f.blob.size, from: label, media: f.info.media || extOf(name) };
    manifest.files.push(rec);
    post({ type: 'file', job: jobName, rec: memMode ? { ...rec, blob: f.blob } : rec });
  }
  await writeManifest();
  return 'ok';
}

async function start(files, forceMem, copied, forceCopy) {
  // 有的浏览器（如部分华为浏览器）不允许后台线程读取用户选的文件：先试读，不行就让页面先读进内存
  if (!copied) {
    try { if (forceCopy) throw new Error('网址带了 ?copy'); for (const f of files) new FileReaderSync().readAsArrayBuffer(f.slice(0, 16)); }
    catch (e) { post({ type: 'needCopy', reason: (e && e.name ? e.name + ': ' + e.message : String(e)) }); return; }
  }
  stage = '检查本地存储';
  jobName = 'job-' + Date.now();
  const problem = forceMem ? { name: 'Forced', message: '网址带了 ?mem' } : await opfsProblem();
  memMode = !!problem;
  if (memMode) {
    log(`⚠️ 这个浏览器不允许网页写本地存储（${problem.name}: ${problem.message}），已改用内存模式：照样能解，但特别大的文件可能失败，结果关掉页面后不保留。`, 'warn');
    jobDir = null;
  } else {
    jobDir = await (await navigator.storage.getDirectory()).getDirectoryHandle(jobName, { create: true });
  }
  manifest = { time: Date.now(), files: [] }; dirCounter = 1;
  stage = '读取所选文件';
  const used = new Set();
  const vols = files.map(f => {
    let n = cleanName(f.name), k = 1; const b = n;
    while (used.has(n)) n = `${k++}_${b}`;
    used.add(n);
    return { name: n, blob: f, base: volBase(n) };
  });
  if (vols.length > 1) log(`选择了 ${vols.length} 个文件`);
  for (const p of vols.filter(v => isPrimary(v.name))) {
    const group = vols.filter(v => v.base === p.base);
    const res = await processArchive(group, p, 0, p.name);
    if (res === 'na') log(`❓ 无法识别为压缩包：${p.name}　文件头：${hex(await head(p.blob))}`, 'err');
  }
  if (!vols.some(v => isPrimary(v.name))) log('❓ 只选了分卷的后半部分，请把第一卷（.001 / .part1.rar / .zip）一起选上', 'err');
  await writeManifest();
  post({ type: 'done', job: jobName, count: manifest.files.length });
}

let lastPicked = [];
self.addEventListener('unhandledrejection', e => { const r = e.reason; log(`未处理的错误（${stage}）：${r && r.name ? r.name + ': ' + r.message : r}`, 'err'); });
self.addEventListener('error', e => log(`脚本错误（${stage}）：${e.message} @${e.lineno}`, 'err'));
self.onmessage = async e => {
  const m = e.data;
  if (m.type === 'start') {
    pwList = m.passwords || []; lastPicked = m.files;
    try { await start(m.files, m.forceMem, m.copied, m.forceCopy); }
    catch (err) {
      let t = err && err.name ? `${err.name}: ${err.message}` : String(err);
      if (/QuotaExceeded/i.test(t)) t += '（空间不够了，先「全部清空」）';
      log(`出错了（${stage}）：${t}`, 'err');
      post({ type: 'done', job: jobName, count: manifest ? manifest.files.length : 0 });
    }
  } else if (m.type === 'diag') {
    post({ type: 'diag', lines: await diagnose() });
  } else if (m.type === 'pw') {
    const w = pwWaiter; pwWaiter = null; if (w) w(m.value);
  }
};
