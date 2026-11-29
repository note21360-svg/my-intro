"""
방 서버(api/room.py) 규칙 시험.

실행 방법 (finaldual 폴더 안에서):
    python3 -m unittest discover tests
"""

import importlib.util
import os
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.environ["FINALDUAL_MEMORY"] = "1"
os.environ.pop("KV_REST_API_URL", None)
os.environ.pop("UPSTASH_REDIS_REST_URL", None)

spec = importlib.util.spec_from_file_location("room", os.path.join(HERE, "api", "room.py"))
room = importlib.util.module_from_spec(spec)
spec.loader.exec_module(room)

SEED = "0123456789abcdef"


class RoomTest(unittest.TestCase):
    def setUp(self):
        room._memory_store = None  # 시험마다 빈 저장소로 시작

    def post(self, body, ip="1.1.1.1"):
        return room.handle("POST", {}, body, ip)

    def make_room(self):
        status, host = self.post({"action": "create", "timer": True, "seed": SEED})
        self.assertEqual(status, 200)
        status, guest = self.post({"action": "join", "code": host["code"]})
        self.assertEqual(status, 200)
        return host, guest

    def test_create_and_join(self):
        host, guest = self.make_room()
        self.assertRegex(host["code"], r"^\d{4}$")
        self.assertEqual(guest["seed"], SEED)
        self.assertEqual(guest["settings"], {"timer": True})

    def test_room_full(self):
        host, _ = self.make_room()
        status, data = self.post({"action": "join", "code": host["code"]})
        self.assertEqual(status, 409)

    def test_missing_room(self):
        status, _ = self.post({"action": "join", "code": "abcd"})
        self.assertEqual(status, 400)

    def test_push_and_read_both_sides(self):
        host, guest = self.make_room()
        for who, log in ((host, "p1,p2"), (guest, "p1")):
            status, _ = self.post({"action": "push", "code": who["code"], "role": who["role"],
                                   "token": who["token"], "log": log})
            self.assertEqual(status, 200)
        for who in (host, guest):
            status, data = room.handle("GET", {"code": who["code"], "role": who["role"],
                                               "token": who["token"]}, {}, "x")
            self.assertEqual(status, 200)
            self.assertEqual(data["logs"], {"host": "p1,p2", "guest": "p1"})
            self.assertNotIn("hostToken", str(data))  # 비밀 열쇠는 돌려주지 않음

    def test_wrong_token_rejected(self):
        host, guest = self.make_room()
        status, _ = self.post({"action": "push", "code": host["code"], "role": "host",
                               "token": guest["token"], "log": "p1"})
        self.assertEqual(status, 403)

    def test_log_only_grows(self):
        host, _ = self.make_room()
        base = {"action": "push", "code": host["code"], "role": "host", "token": host["token"]}
        self.assertEqual(self.post(dict(base, log="p1,p2"))[0], 200)
        self.assertEqual(self.post(dict(base, log="p9"))[0], 409)

    def test_bad_log_rejected(self):
        host, _ = self.make_room()
        base = {"action": "push", "code": host["code"], "role": "host", "token": host["token"]}
        self.assertEqual(self.post(dict(base, log="<script>"))[0], 400)
        self.assertEqual(self.post(dict(base, log="a" * 20001))[0], 400)

    def test_create_rate_limit(self):
        for _ in range(room.CREATES_PER_MIN):
            self.assertEqual(self.post({"action": "create", "timer": False, "seed": SEED}, ip="9")[0], 200)
        self.assertEqual(self.post({"action": "create", "timer": False, "seed": SEED}, ip="9")[0], 429)


if __name__ == "__main__":
    unittest.main()
