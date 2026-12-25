# 📦 拆包 · 套娃压缩包一键全拆

手机、平板、电脑都能用的轻量解压工具。**能解「解压专家」的 .dzip**，以及 zip / 7z / rar 等常见格式；压缩包里套压缩包会自动一层层拆完。

**👉 直接使用：https://lanskttee.github.io/chaibao/**

- 文件只在你自己的设备上处理，**不会上传**到任何地方
- 装到主屏幕后像 App 一样用，**断网也能用**
- 整个程序约 1.8 MB，不用注册、没有广告

---

## 它能做什么

| 情况 | 拆包怎么处理 |
|---|---|
| `.dzip`（解压专家格式） | 直接解 |
| zip / 7z / rar / tar / gz / xz / bz2 / zst / iso / cab … | 直接解（用的是 7-Zip 引擎） |
| 压缩包里还是压缩包（套娃） | 自动继续拆，最多 12 层，中间层自动删掉 |
| 后缀被改坏了：`xxx.z删i除p`、`xxx.7z.删除`、后缀干脆不对 | 不看后缀，看文件内容识别，还会把名字改回正常 |
| 分卷：`.001 .002…`、`.part1.rar…`、`.zip + .z01…` | 一次把所有分卷都选上就行 |
| 有密码 | 先自动试你存过的密码；不对就弹窗问你，输对后自动记住 |
| 中文文件名变乱码（老软件打的 zip） | 自动纠正 |
| 解出来的视频/图片没有后缀 | 自动补上 `.mp4` `.jpg` 等 |

解出来的文件可以 **播放**、**保存**（下载到手机），或者 **分享**（iPhone 上选「存储视频」就进相册）。用完点「全部清空」释放空间。

---

## 装到手机上（像 App 一样用）

**iPhone / iPad**（需要 iOS 16.4 以上）
1. 用 **Safari** 打开 https://lanskttee.github.io/chaibao/
2. 点屏幕下方的「分享」按钮（方框加向上箭头）
3. 往下翻，点「**添加到主屏幕**」→「添加」

**安卓手机 / 平板**
1. 用 **Chrome** 或手机自带浏览器打开 https://lanskttee.github.io/chaibao/
2. 点右上角「⋮」菜单 →「**添加到主屏幕**」或「**安装应用**」

> 华为浏览器等少数浏览器限制网页使用本地存储或读取文件，拆包会自动改用「内存模式」，照样能解，只是特别大的文件可能吃力。
>
> **页面标题旁边显示版本号**（如 v5）。如果版本号不是最新的，刷新一两次即可。遇到问题时点日志旁边的「**诊断**」，把结果截图发给开发者。

---

## 自己部署一份（可选，3 分钟，不用写代码）

上面的网址谁都能直接用。如果想要一个**完全属于自己的网址**，任选一种：

### 方法一：GitHub Pages（推荐，免费）

1. 注册并登录 [GitHub](https://github.com)
2. 打开 https://github.com/Lanskttee/chaibao ，点右上角的 **Fork** → 再点绿色的 **Create fork**
3. 在你 Fork 出来的仓库里，点上方的 **Settings**（齿轮）→ 左边栏点 **Pages**
4. 「Branch」那里选 **main**，旁边保持 **/ (root)**，点 **Save**
5. 等 1～2 分钟刷新这个页面，上方会出现你的网址：`https://你的用户名.github.io/chaibao/`

### 方法二：一键部署按钮

点下面任意一个按钮，用 GitHub 账号登录，一路点「下一步 / Deploy」就行：

[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/Lanskttee/chaibao)
[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FLanskttee%2Fchaibao)

（不需要填任何设置；构建命令留空，发布目录用默认的根目录。）

### 方法三：拖文件上传

点本页绿色的 **Code** →「**Download ZIP**」，解压后把整个文件夹拖进任意静态网站托管（如 Cloudflare Pages 的「上传资产」）即可。

> 手机必须通过 **https 网址**打开才能安装和使用，所以不能直接双击 `index.html`。

---

## 常见问题

**解压失败 / 提示「无法识别」？** 日志里会显示「文件头」一串字符，连同「诊断」结果一起截图反馈。

**解出来的文件存在哪？** 先存在浏览器给网页的专用空间里（不占相册），点「保存」或「分享」才会导出。

**安全吗？** 所有解压都在你的设备上完成，网页不会把任何文件传到网络上。代码全部公开，就在这个仓库里。

---

## 给开发者

- `index.html` 界面、`worker.js` 解压逻辑、`sw.js` 离线缓存，没有任何构建步骤，改完直接部署
- 本机预览：`python dev/serve.py` → http://127.0.0.1:8765
- 自测：打开 `/dev/test.html`（加 `?mem` 测内存模式）；重新生成测试包：`node dev/make-test-files.cjs`
- DZIP 格式说明见 [docs/DZIP格式.md](docs/DZIP格式.md)
- 发布新版本时把 `sw.js` 里的 `CACHE` 和 `index.html` 里的 `VERSION` 一起 +1；旧版页面会自动刷新到新版
- 调试开关：网址加 `?mem` 强制内存模式，加 `?copy` 强制「先读进内存」模式（模拟华为浏览器等受限环境）

## 许可

本项目代码采用 [MIT](LICENSE) 许可。解压引擎为 [7-Zip](https://www.7-zip.org/)（Igor Pavlov）的 WebAssembly 版本，来自 npm 包 [`7z-wasm`](https://www.npmjs.com/package/7z-wasm) 1.2.0，遵循 GNU LGPL 及 unRAR 许可，见 [licenses/](licenses/)。
