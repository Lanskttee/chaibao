# 电脑本机预览：python dev/serve.py  然后浏览器打开 http://127.0.0.1:8765
# （Windows 自带的 Python 服务器会把 .js 当成纯文本，所以这里手动指定类型）
import http.server, functools, os
H = http.server.SimpleHTTPRequestHandler
H.extensions_map.update({'.js': 'text/javascript', '.cjs': 'text/javascript', '.wasm': 'application/wasm',
                         '.webmanifest': 'application/manifest+json', '.html': 'text/html; charset=utf-8', '.json': 'application/json'})
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
print('拆包本机预览：http://127.0.0.1:8765   自测页：http://127.0.0.1:8765/dev/test.html')
http.server.ThreadingHTTPServer(('127.0.0.1', 8765), functools.partial(H, directory=root)).serve_forever()
