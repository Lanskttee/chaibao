# 开发工具

| 文件 | 用途 |
|---|---|
| `serve.py` | 本机预览：`python dev/serve.py` → http://127.0.0.1:8765（修正了 Windows 上 .js 的 MIME 类型） |
| `test.html` | 浏览器自测：打开 http://127.0.0.1:8765/dev/test.html ，加 `?mem` 测内存模式 |
| 调试开关 | 主页面网址加 `?mem`（强制内存输出）、`?copy`（强制先在页面把文件读进内存，模拟后台不能读文件的浏览器），可以同时用 |
| `make-test-files.cjs` | 重新生成 `test-files/` 和 `expected.json`：`node dev/make-test-files.cjs`（只依赖仓库自带的 7zz，无需 npm install） |
| `test-files/` | 测试包：DZIP 三层套娃 + 两层密码 + 改坏的后缀、7z 分卷、GBK 中文名 ZIP |

## 架构

- `index.html`：界面；把选中的文件交给 `worker.js`
- `worker.js`：每次调用都新建一个 7-Zip WebAssembly 实例（`7zz.umd.js` + `7zz.wasm`，来自 npm `7z-wasm` 1.2.0）
  - 输入：用 WORKERFS 直接挂载用户选的 File，按需读取，不整读进内存
  - 输出：`7z x -so` 写到自定义 stdout 设备，按列表里的大小切分，边解边写进 OPFS（同步访问句柄）
  - 浏览器不支持 OPFS（如华为浏览器）时，退回内存模式：每 8MB 打包成一个 Blob
  - DZIP：`dzipToZip()` 用 Blob 切片把签名虚拟改回 PK
  - 套娃：解完一层后按文件头判断，是压缩包就递归，中间层删掉
- `sw.js`：离线缓存。页面和脚本优先联网获取，3 秒连不上就用缓存；wasm 直接用缓存
