"""
트리플 듀얼 방 서버 (Vercel 파이썬 함수)

주소: /api/room

이 서버가 하는 일은 PRD 6.3에 적힌 두 가지뿐이다.
  1. 기록 올리기 (POST, action="push")
  2. 방 읽기     (GET)
방을 만들고 참가하는 것도 '방 기록을 처음 쓰는 일'이라 같은 파일에서 처리한다.
  - POST action="create" : 방 만들기
  - POST action="join"   : 코드로 참가

게임 규칙은 서버가 모른다. 서버는 두 사람의 행동 기록(짧은 문자열)을
보관했다가 돌려줄 뿐이고, 게임 상태는 각 기기가 기록을 재생해서 만든다.

저장소는 Upstash Redis다. Vercel에서 연결하면 아래 환경 변수가 자동으로 생긴다.
  KV_REST_API_URL, KV_REST_API_TOKEN
  (또는 UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN)
내 컴퓨터에서 시험할 때는 dev_server.py가 FINALDUAL_MEMORY=1 을 켜서
Redis 대신 메모리에 저장한다.
"""

import json
import os
import random
import re
import secrets
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlparse

# ---------------------------------------------------------------
# 설정값 (상한)
# ---------------------------------------------------------------
ROOM_TTL_SEC = 24 * 60 * 60      # 방 데이터는 하루 뒤 자동 삭제
MAX_LOG_LEN = 20000              # 한 사람 기록의 최대 글자 수
MAX_BODY_BYTES = 25000           # 요청 본문 최대 크기
READS_PER_MIN = 200              # 한 사람이 1분에 보낼 수 있는 요청 수 (1초 간격이면 60)
CREATES_PER_MIN = 10             # 한 접속 주소가 1분에 만들 수 있는 방 수

# 기록에 쓸 수 있는 글자: 영문, 숫자, 몇 가지 기호만 허용
LOG_PATTERN = re.compile(r"^[A-Za-z0-9,.:;|_\-+*/^=!?#~]*$")
CODE_PATTERN = re.compile(r"^[0-9]{4}$")
SEED_PATTERN = re.compile(r"^[0-9a-f]{8,32}$")
TOKEN_PATTERN = re.compile(r"^[0-9a-f]{32}$")
ROLES = ("host", "guest")


class ApiError(Exception):
    """사용자에게 보여 줄 오류. status는 HTTP 상태 코드."""

    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


# ---------------------------------------------------------------
# 저장소: 진짜(Upstash)와 시험용(메모리) 두 가지
# 둘 다 pipeline(명령 목록) 하나로 Redis 명령을 실행한다.
# ---------------------------------------------------------------
class UpstashStore:
    name = "upstash"

    def __init__(self, url, token):
        self.url = url.rstrip("/")
        self.token = token

    def pipeline(self, commands):
        """Redis 명령 여러 개를 한 번의 요청으로 보낸다. 결과 목록을 돌려준다."""
        # Redis 명령의 값은 모두 글자로 보낸다 (숫자도 "123" 처럼)
        commands = [[str(part) for part in cmd] for cmd in commands]
        data = json.dumps(commands).encode("utf-8")
        req = urllib.request.Request(
            self.url + "/pipeline",
            data=data,
            headers={
                "Authorization": "Bearer " + self.token,
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=8) as res:
                answers = json.loads(res.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, ValueError):
            raise ApiError(503, "저장소에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.")
        results = []
        for answer in answers:
            if "error" in answer:
                raise ApiError(500, "저장소 오류가 났습니다.")
            results.append(answer.get("result"))
        return results


class MemoryStore:
    """내 컴퓨터 시험용. 프로그램을 끄면 모두 사라진다."""

    name = "memory"

    def __init__(self):
        self.data = {}      # 키 -> 값(문자열 또는 dict)
        self.expires = {}   # 키 -> 만료 시각

    def _alive(self, key):
        if key in self.expires and self.expires[key] < time.time():
            self.data.pop(key, None)
            self.expires.pop(key, None)
        return key in self.data

    def pipeline(self, commands):
        results = []
        for cmd in commands:
            op, key, args = cmd[0].upper(), cmd[1], cmd[2:]
            alive = self._alive(key)
            if op == "HSETNX":
                table = self.data.setdefault(key, {})
                if args[0] in table:
                    results.append(0)
                else:
                    table[args[0]] = str(args[1])
                    results.append(1)
            elif op == "HSET":
                table = self.data.setdefault(key, {})
                for i in range(0, len(args), 2):
                    table[args[i]] = str(args[i + 1])
                results.append(len(args) // 2)
            elif op == "HGETALL":
                table = self.data.get(key, {}) if alive else {}
                flat = []
                for field, value in table.items():
                    flat += [field, value]
                results.append(flat)
            elif op == "INCR":
                value = int(self.data.get(key, "0") if alive else "0") + 1
                self.data[key] = str(value)
                results.append(value)
            elif op == "EXPIRE":
                if alive:
                    self.expires[key] = time.time() + int(args[0])
                results.append(1 if alive else 0)
            else:
                raise ApiError(500, "시험용 저장소가 모르는 명령입니다: " + op)
        return results


_memory_store = None


def get_store():
    global _memory_store
    url = os.environ.get("KV_REST_API_URL") or os.environ.get("UPSTASH_REDIS_REST_URL")
    token = os.environ.get("KV_REST_API_TOKEN") or os.environ.get("UPSTASH_REDIS_REST_TOKEN")
    if url and token:
        return UpstashStore(url, token)
    if os.environ.get("FINALDUAL_MEMORY") == "1":
        if _memory_store is None:
            _memory_store = MemoryStore()
        return _memory_store
    raise ApiError(500, "저장소(Upstash Redis)가 아직 연결되지 않았습니다.")


# ---------------------------------------------------------------
# 도움 함수
# ---------------------------------------------------------------
def now_ms():
    return int(time.time() * 1000)


def room_key(code):
    return "room:" + code


def to_dict(flat):
    """Redis HGETALL 결과 [필드, 값, 필드, 값...] 를 dict로 바꾼다."""
    flat = flat or []
    return {flat[i]: flat[i + 1] for i in range(0, len(flat), 2)}


def check_rate(store, counter_key, limit):
    """1분 동안 요청 수를 세고, 너무 많으면 거절한다."""
    minute = int(time.time() // 60)
    key = "rl:" + counter_key + ":" + str(minute)
    count = store.pipeline([["INCR", key]])[0]
    if count == 1:
        store.pipeline([["EXPIRE", key, 120]])
    if count > limit:
        raise ApiError(429, "요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.")


def need_code(value):
    if not isinstance(value, str) or not CODE_PATTERN.match(value):
        raise ApiError(400, "방 코드는 숫자 4자리입니다.")
    return value


def need_player(params):
    """code, role, token 을 검사하고 돌려준다."""
    code = need_code(params.get("code"))
    role = params.get("role")
    token = params.get("token")
    if role not in ROLES:
        raise ApiError(400, "역할 값이 올바르지 않습니다.")
    if not isinstance(token, str) or not TOKEN_PATTERN.match(token):
        raise ApiError(400, "접속 열쇠 값이 올바르지 않습니다.")
    return code, role, token


def load_room(store, code):
    room = to_dict(store.pipeline([["HGETALL", room_key(code)]])[0])
    if not room.get("created"):
        raise ApiError(404, "방이 없습니다. 코드를 다시 확인해 주세요.")
    return room


def check_token(room, role, token):
    saved = room.get(role + "Token", "")
    if not saved or not secrets.compare_digest(saved, token):
        raise ApiError(403, "이 방의 참가자가 아닙니다.")


def public_room(room, code, role):
    """비밀 열쇠(토큰)는 빼고, 화면에 필요한 것만 돌려준다."""
    return {
        "code": code,
        "role": role,
        "seed": room.get("seed", ""),
        "settings": json.loads(room.get("settings", "{}")),
        "guestJoined": bool(room.get("guestToken")),
        "logs": {"host": room.get("hostLog", ""), "guest": room.get("guestLog", "")},
        "seen": {
            "host": int(room.get("hostSeen", "0") or 0),
            "guest": int(room.get("guestSeen", "0") or 0),
        },
        "now": now_ms(),
    }


# ---------------------------------------------------------------
# 기능별 처리
# ---------------------------------------------------------------
def do_create(store, body, ip):
    check_rate(store, "create:" + ip, CREATES_PER_MIN)
    timer = body.get("timer")
    if not isinstance(timer, bool):
        raise ApiError(400, "시간 제한 값이 올바르지 않습니다.")
    seed = body.get("seed")
    if not isinstance(seed, str) or not SEED_PATTERN.match(seed):
        raise ApiError(400, "시드 값이 올바르지 않습니다.")

    # 비어 있는 4자리 코드를 찾는다. HSETNX는 '없을 때만 쓰기'라서 두 사람이 같은 코드를 받지 않는다.
    for _ in range(40):
        code = "%04d" % random.randint(0, 9999)
        key = room_key(code)
        if store.pipeline([["HSETNX", key, "created", now_ms()]])[0] == 1:
            break
    else:
        raise ApiError(503, "빈 방 코드를 찾지 못했습니다. 다시 시도해 주세요.")

    token = secrets.token_hex(16)
    store.pipeline([
        ["HSET", key,
         "settings", json.dumps({"timer": timer}),
         "seed", seed,
         "hostToken", token,
         "hostLog", "",
         "guestLog", "",
         "hostSeen", now_ms(),
         "guestSeen", 0],
        ["EXPIRE", key, ROOM_TTL_SEC],
    ])
    return {"code": code, "role": "host", "token": token, "seed": seed, "settings": {"timer": timer}}


def do_join(store, body, ip):
    check_rate(store, "join:" + ip, CREATES_PER_MIN * 3)
    code = need_code(body.get("code"))
    room = load_room(store, code)
    token = secrets.token_hex(16)
    # 참가자 자리가 비어 있을 때만 앉는다.
    if store.pipeline([["HSETNX", room_key(code), "guestToken", token]])[0] != 1:
        raise ApiError(409, "이미 두 사람이 들어간 방입니다.")
    store.pipeline([["HSET", room_key(code), "guestSeen", now_ms()]])
    return {
        "code": code,
        "role": "guest",
        "token": token,
        "seed": room.get("seed", ""),
        "settings": json.loads(room.get("settings", "{}")),
    }


def do_push(store, body):
    code, role, token = need_player(body)
    log = body.get("log")
    if not isinstance(log, str) or len(log) > MAX_LOG_LEN or not LOG_PATTERN.match(log):
        raise ApiError(400, "기록 형식이 올바르지 않습니다.")
    check_rate(store, "player:" + code + ":" + role, READS_PER_MIN)
    room = load_room(store, code)
    check_token(room, role, token)
    # 기록은 뒤에 덧붙이기만 한다. 앞부분이 바뀌면 거절한다.
    old = room.get(role + "Log", "")
    if not log.startswith(old):
        raise ApiError(409, "저장된 기록과 맞지 않습니다.")
    store.pipeline([["HSET", room_key(code), role + "Log", log, role + "Seen", now_ms()]])
    return {"ok": True, "length": len(log)}


def do_read(store, params):
    code, role, token = need_player(params)
    check_rate(store, "player:" + code + ":" + role, READS_PER_MIN)
    room = load_room(store, code)
    check_token(room, role, token)
    # 읽을 때마다 '마지막 접속 시각'을 남긴다. 상대 접속 표시에 쓴다.
    store.pipeline([["HSET", room_key(code), role + "Seen", now_ms()]])
    room[role + "Seen"] = str(now_ms())
    return public_room(room, code, role)


def handle(method, params, body, ip):
    """요청 하나를 처리해 (상태 코드, 응답 dict)를 돌려준다."""
    try:
        if method == "GET" and not params.get("code"):
            # 연결 상태 확인용: /api/room
            return 200, {"ok": True, "store": get_store().name}
        store = get_store()
        if method == "GET":
            return 200, do_read(store, params)
        if method == "POST":
            action = body.get("action")
            if action == "create":
                return 200, do_create(store, body, ip)
            if action == "join":
                return 200, do_join(store, body, ip)
            if action == "push":
                return 200, do_push(store, body)
            raise ApiError(400, "알 수 없는 요청입니다.")
        raise ApiError(405, "지원하지 않는 방식입니다.")
    except ApiError as err:
        return err.status, {"error": err.message}


def respond(request, method):
    """BaseHTTPRequestHandler 객체를 받아 요청을 읽고 답을 보낸다.
    Vercel(아래 handler)과 내 컴퓨터 시험 서버(dev_server.py)가 함께 쓴다."""
    params = {k: v[0] for k, v in parse_qs(urlparse(request.path).query).items()}
    body = {}
    status = None
    if method == "POST":
        length = int(request.headers.get("Content-Length") or 0)
        if length > MAX_BODY_BYTES:
            status, data = 413, {"error": "요청이 너무 큽니다."}
        else:
            try:
                body = json.loads(request.rfile.read(length).decode("utf-8") or "{}")
                if not isinstance(body, dict):
                    raise ValueError
            except ValueError:
                status, data = 400, {"error": "요청 형식이 올바르지 않습니다."}
    if status is None:
        ip = (request.headers.get("x-forwarded-for") or "local").split(",")[0].strip()[:64]
        status, data = handle(method, params, body, ip)

    payload = json.dumps(data, ensure_ascii=False).encode("utf-8")
    request.send_response(status)
    request.send_header("Content-Type", "application/json; charset=utf-8")
    request.send_header("Cache-Control", "no-store")
    request.send_header("Content-Length", str(len(payload)))
    request.end_headers()
    request.wfile.write(payload)


class handler(BaseHTTPRequestHandler):
    """Vercel이 찾는 이름. 클래스 이름이 꼭 handler 여야 한다."""

    def do_GET(self):
        respond(self, "GET")

    def do_POST(self):
        respond(self, "POST")
