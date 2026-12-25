// 生成自测用的压缩包：node dev/make-test-files.cjs   （只依赖仓库自带的 7zz，无需 npm install）
// 产物在 dev/test-files/，并写出 expected.json（每个最终文件的 SHA-256），供 dev/test.html 校验。
const path = require('path'), fs = require('fs'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const SevenZip = require(path.join(ROOT, '7zz.umd.js'));
const OUT = path.join(__dirname, 'test-files'), TMP = path.join(__dirname, '.tmp');

// 把普通 ZIP 转成 DZIP：所有签名的 PK 改成 UA，末尾附 64 字节（与解压专家的结构一致）
function zipToDzip(buf) {
  const d = Buffer.from(buf);
  const e = d.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  const cdSize = d.readUInt32LE(e + 12), cdOff = d.readUInt32LE(e + 16);
  const at = []; at.push(e);
  let o = cdOff;
  while (o < cdOff + cdSize) {
    at.push(o);
    const csize = d.readUInt32LE(o + 20), lho = d.readUInt32LE(o + 42);
    const nl = d.readUInt16LE(o + 28), el = d.readUInt16LE(o + 30), cl = d.readUInt16LE(o + 32);
    at.push(lho);
    if (d.readUInt16LE(lho + 6) & 8) {
      const dd = lho + 30 + d.readUInt16LE(lho + 26) + d.readUInt16LE(lho + 28) + csize;
      if (d.readUInt32LE(dd) === 0x08074b50) at.push(dd);
    }
    o += 46 + nl + el + cl;
  }
  for (const p of at) { d[p] = 0x55; d[p + 1] = 0x41; }
  return Buffer.concat([d, crypto.randomBytes(64)]);
}

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(TMP, { recursive: true });
  const mod = await WebAssembly.compile(fs.readFileSync(path.join(ROOT, '7zz.wasm')));
  const run = async (args) => {
    const sz = await SevenZip({ instantiateWasm(i, cb) { WebAssembly.instantiate(mod, i).then(x => cb(x)); return {}; }, print: () => {}, printErr: console.error });
    sz.FS.mkdir('/w'); sz.FS.mount(sz.NODEFS, { root: __dirname }, '/w'); sz.FS.chdir('/w');
    let c; try { c = sz.callMain(args); } catch (e) { c = 'exception'; }
    if (c !== 0) throw new Error('7z failed: ' + args.join(' '));
  };
  const W = (n, b) => fs.writeFileSync(path.join(TMP, n), b);
  const sha = b => crypto.createHash('sha256').update(b).digest('hex');
  const expected = {};

  // 1) 三层套娃：DZIP → 改名的 ZIP（密码 abc）→ 改名的 7z（密码 123，加密文件名）→ 视频 + 无后缀图片
  const video = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom'), crypto.randomBytes(300000)]);
  const jpg = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), crypto.randomBytes(2000)]);
  W('第3集.mp4', video); W('封面', jpg);
  await run(['a', '-p123', '-mhe=on', '.tmp/l3.7z', './.tmp/第3集.mp4', './.tmp/封面']);
  fs.renameSync(path.join(TMP, 'l3.7z'), path.join(TMP, '里层.7删z'));
  await run(['a', '-tzip', '-pabc', '-mem=ZipCrypto', '.tmp/l2.zip', './.tmp/里层.7删z']);
  fs.renameSync(path.join(TMP, 'l2.zip'), path.join(TMP, '中间.z删i除p'));
  await run(['a', '-tzip', '.tmp/l1.zip', './.tmp/中间.z删i除p']);
  fs.writeFileSync(path.join(OUT, '套娃测试.dzip'), zipToDzip(fs.readFileSync(path.join(TMP, 'l1.zip'))));
  expected['套娃测试.dzip'] = { passwords: ['abc', '123'], files: { '第3集.mp4': sha(video), '封面.jpg': sha(jpg) } };

  // 2) 分卷 7z
  const big = crypto.randomBytes(700000); W('分卷视频.mp4', Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom'), big]));
  await run(['a', '-v300k', 'test-files/分卷.7z', './.tmp/分卷视频.mp4']);
  expected['分卷.7z.001'] = { volumes: fs.readdirSync(OUT).filter(f => f.startsWith('分卷.7z.')), files: { '分卷视频.mp4': sha(fs.readFileSync(path.join(TMP, '分卷视频.mp4'))) } };

  // 3) GBK 中文名、没打 UTF-8 标记的 ZIP（Windows 老软件常见）
  {
    const name = Buffer.from([0xB5, 0xE7, 0xD3, 0xB0, 0x2F, 0xB5, 0xDA, 0xD2, 0xBB, 0xBC, 0xAF, 0x2E, 0x74, 0x78, 0x74]); // 电影/第一集.txt (GBK)
    const data = Buffer.from('GBK filename test');
    const crc = (() => { let c, t = [], r = 0xFFFFFFFF; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } for (const x of data) r = t[(r ^ x) & 255] ^ (r >>> 8); return (r ^ 0xFFFFFFFF) >>> 0; })();
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
    const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(name.length, 28);
    const local = Buffer.concat([lh, name, data]), central = Buffer.concat([cd, name]);
    const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10); eocd.writeUInt32LE(central.length, 12); eocd.writeUInt32LE(local.length, 16);
    fs.writeFileSync(path.join(OUT, 'gbk中文名.zip'), Buffer.concat([local, central, eocd]));
    expected['gbk中文名.zip'] = { files: { '第一集.txt': sha(data) } };
  }

  fs.writeFileSync(path.join(OUT, 'expected.json'), JSON.stringify(expected, null, 2));
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log('生成完毕：', fs.readdirSync(OUT).join('  '));
})().catch(e => { console.error(e); process.exit(1); });
