"""
내 컴퓨터에서 트리플 듀얼을 시험하는 서버.

실행 방법 (finaldual 폴더 안에서):
    python3 dev_server.py
그다음 브라우저 창 두 개로 http://localhost:8000 을 연다.

Redis 대신 메모리에 저장하므로, 이 프로그램을 끄면 방이 모두 사라진다.
Vercel에 배포할 때는 이 파일을 쓰지 않는다(.vercelignore 에서 뺐다).
"""

import importlib.util
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
os.environ.setdefault("FINALDUAL_MEMORY", "1")

# api/room.py 를 불러온다 (Vercel에서 도는 것과 같은 코드)
spec = importlib.util.spec_from_file_location("room", os.path.join(HERE, "api", "room.py"))
room = importlib.util.module_from_spec(spec)
spec.loader.exec_module(room)


class DevHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=HERE, **kwargs)

    def do_GET(self):
        if self.path.startswith("/api/room"):
            room.respond(self, "GET")
        else:
            super().do_GET()

    def do_POST(self):
        if self.path.startswith("/api/room"):
            room.respond(self, "POST")
        else:
            self.send_error(404)

    def log_message(self, fmt, *args):
        # 1초마다 오는 방 읽기 요청은 화면에 찍지 않는다.
        if "/api/room?" not in (args[0] if args else ""):
            super().log_message(fmt, *args)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    print("트리플 듀얼 시험 서버: http://localhost:%d  (끄려면 Ctrl+C)" % port)
    ThreadingHTTPServer(("127.0.0.1", port), DevHandler).serve_forever()
