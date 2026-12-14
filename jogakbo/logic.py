"""
조각보 잇기 - 게임 규칙(로직)만 담은 파일

화면(tkinter)과 분리해 두었기 때문에, 이 파일만 읽으면
"게임이 어떻게 돌아가는지"를 이해할 수 있습니다.
"""

import random

# ─────────────────────────────────────────────
# 1. 게임 설정값 (숫자를 바꾸면 규칙이 바뀝니다)
# ─────────────────────────────────────────────
BOARD_SIZE = 9                       # 개인 보드: 9 x 9 칸
TRACK_END = 48                       # 시간 트랙의 마지막 칸
INCOME_SPACES = [8, 16, 24, 32, 40, 48]   # 이 칸을 지나면 "장날": 매듭 수만큼 실타래 수입
SCRAP_SPACES = [20, 28, 36, 44]           # 이 칸을 먼저 지나면 1칸짜리 자투리 조각 획득
START_SPOOLS = 5                     # 시작 실타래(돈)
BONUS_SQUARE = 5                     # 5x5 를 빈틈없이 먼저 채우면
BONUS_POINTS = 6                     # 보너스 6점
EMPTY_PENALTY = 2                    # 게임 끝에 빈 칸 하나당 -2점

# 조각 목록: (이름, 모양, 가격, 시간, 매듭)
#   모양에서 X = 천이 있는 칸, . = 빈 칸
PIECE_DATA = [
    ("모서리",   "X.\nXX",             2, 1, 0),
    ("두칸",     "XX",                 1, 2, 0),
    ("세칸",     "XXX",                3, 1, 0),
    ("네칸",     "XXXX",               4, 3, 1),
    ("다섯칸",   "XXXXX",              6, 4, 1),
    ("네모",     "XX\nXX",             5, 5, 2),
    ("기역",     "XXX\nX..",           3, 3, 1),
    ("큰니은",   "X..\nX..\nXXX",      6, 3, 2),
    ("티",       "XXX\n.X.",           3, 2, 1),
    ("번개",     "XX.\n.XX",           4, 2, 1),
    ("계단",     "X..\nXX.\n.XX",      7, 5, 2),
    ("십자",     ".X.\nXXX\n.X.",      5, 4, 2),
    ("유",       "X.X\nXXX",           2, 3, 0),
    ("긴티",     "XXXX\n.X..",         4, 4, 1),
    ("긴번개",   "XXX.\n..XX",         5, 3, 2),
    ("큰네모",   "XXX\nXXX",           8, 6, 3),
    ("깃발",     "XX\nXX\nX.",         6, 2, 1),
    ("의자",     "XX.\n.XX\n.X.",      3, 4, 1),
    ("다리",     "XXXX\nX..X",         1, 5, 1),
    ("에이치",   "X.X\nXXX\nX.X",      6, 5, 2),
    ("갈고리",   "XXX\nX.X\nX..",      4, 6, 1),
    ("뱀",       "XX..\n.XXX",         2, 2, 0),
    ("큰티",     "XXX\n.X.\n.X.",      6, 3, 2),
    ("작은계단", "X.\nXX\n.X",         3, 1, 1),
    ("화살",     ".X.\nXXX\nX.X",      2, 4, 1),
    ("긴기역",   "XXXX\nX...",         7, 2, 2),
    ("고리",     "XXX\nX.X\nXXX",      9, 6, 3),
    ("지팡이",   "XX\nX.\nX.\nX.",     5, 4, 1),
    ("지그재그", "X..\nXXX\n..X",      4, 3, 1),
    ("넓은판",   "XXXX\nXXXX",        10, 5, 3),
    ("작은티",   "XX\nX.",             1, 3, 0),
    ("긴막대",   "XXXXXX",             7, 5, 2),
    ("오리",     ".XX\nXXX",           4, 2, 1),
    ("큰기역",   "XXX\nX..\nX..",      5, 5, 2),
    ("물결",     "X.X.\nXXXX",         3, 3, 1),
    ("왕관",     "X.X\nXXX\n.X.",      5, 2, 1),
    ("기둥",     "XX\nXX\nXX",         7, 4, 2),
    ("열쇠",     "XXX.\nX.XX",         2, 4, 0),
    ("새",       ".X..\nXXXX\n..X.",   6, 4, 2),
    ("벽돌",     "XXX\n.XX",           4, 1, 1),
]

# 조각 색깔 (조각보 느낌의 파스텔 톤)
COLORS = ["#e76f51", "#f4a261", "#e9c46a", "#2a9d8f", "#8ab17d",
          "#b5838d", "#6d6875", "#457b9d", "#e5989b", "#a3c4f3",
          "#ffb4a2", "#90be6d", "#f9844a", "#4d908e", "#c9ada7"]


# ─────────────────────────────────────────────
# 2. 조각(Piece)
# ─────────────────────────────────────────────
def shape_to_cells(text):
    """'X.\\nXX' 같은 글자 모양을 [(행, 열), ...] 좌표 목록으로 바꿉니다."""
    cells = []
    for r, line in enumerate(text.split("\n")):
        for c, ch in enumerate(line):
            if ch == "X":
                cells.append((r, c))
    return cells


def normalize(cells):
    """좌표를 왼쪽 위(0,0) 기준으로 당기고 정렬합니다. (같은 모양 비교용)"""
    min_r = min(r for r, c in cells)
    min_c = min(c for r, c in cells)
    return tuple(sorted((r - min_r, c - min_c) for r, c in cells))


def rotate(cells):
    """시계 방향 90도 회전: (r, c) -> (c, -r)"""
    return normalize([(c, -r) for r, c in cells])


def flip(cells):
    """좌우 뒤집기: (r, c) -> (r, -c)"""
    return normalize([(r, -c) for r, c in cells])


def all_orientations(cells):
    """회전 4번 x 뒤집기 2번 = 최대 8가지 방향 (중복 제거)"""
    result = []
    shape = normalize(cells)
    for _ in range(2):
        for _ in range(4):
            if shape not in result:
                result.append(shape)
            shape = rotate(shape)
        shape = flip(shape)
    return result


class Piece:
    def __init__(self, name, cells, cost, time, knots, color):
        self.name = name
        self.cells = normalize(cells)   # 현재 방향의 모양
        self.cost = cost                # 가격(실타래)
        self.time = time                # 시간 트랙에서 전진하는 칸 수
        self.knots = knots              # 매듭 수 (장날마다 수입)
        self.color = color

    @property
    def size(self):
        return len(self.cells)


def make_pieces(seed=None):
    """조각 목록을 만들고 무작위로 섞어서 돌려줍니다."""
    rng = random.Random(seed)
    pieces = []
    for i, (name, text, cost, time, knots) in enumerate(PIECE_DATA):
        color = COLORS[i % len(COLORS)]
        pieces.append(Piece(name, shape_to_cells(text), cost, time, knots, color))
    rng.shuffle(pieces)
    return pieces


# ─────────────────────────────────────────────
# 3. 플레이어(Player)
# ─────────────────────────────────────────────
class Player:
    def __init__(self, name, is_ai=False):
        self.name = name
        self.is_ai = is_ai
        # 보드: 빈 칸은 None, 채운 칸은 색깔 문자열
        self.board = [[None] * BOARD_SIZE for _ in range(BOARD_SIZE)]
        self.spools = START_SPOOLS   # 실타래(돈 겸 점수)
        self.pos = 0                 # 시간 트랙 위치
        self.knots = 0               # 보드 위 조각들의 매듭 합계
        self.arrived = 0             # 이 칸에 도착한 순서 (같은 칸이면 늦게 온 사람이 먼저 함)
        self.pending_scraps = 0      # 놓아야 할 자투리 조각 수
        self.bonus = 0

    def empty_count(self):
        return sum(1 for row in self.board for cell in row if cell is None)

    def can_place(self, cells, top, left):
        """모양 cells 를 (top, left) 위치에 놓을 수 있는지 검사"""
        for r, c in cells:
            rr, cc = top + r, left + c
            if not (0 <= rr < BOARD_SIZE and 0 <= cc < BOARD_SIZE):
                return False          # 보드 밖
            if self.board[rr][cc] is not None:
                return False          # 이미 채워진 칸
        return True

    def place(self, cells, top, left, color):
        for r, c in cells:
            self.board[top + r][left + c] = color

    def has_filled_square(self, n):
        """n x n 정사각형이 빈틈없이 채워진 곳이 있는지"""
        for top in range(BOARD_SIZE - n + 1):
            for left in range(BOARD_SIZE - n + 1):
                if all(self.board[top + r][left + c] is not None
                       for r in range(n) for c in range(n)):
                    return True
        return False

    def score(self):
        return self.spools - EMPTY_PENALTY * self.empty_count() + self.bonus


# ─────────────────────────────────────────────
# 4. 게임(Game) - 차례 진행 규칙
# ─────────────────────────────────────────────
class Game:
    def __init__(self, vs_ai=True, seed=None):
        self.players = [Player("플레이어 1"),
                        Player("컴퓨터" if vs_ai else "플레이어 2", is_ai=vs_ai)]
        self.pieces = make_pieces(seed)   # 동그랗게 놓인 조각들(원형 목록)
        self.marker = 0                   # 말(marker) 위치: 여기부터 3개를 고를 수 있음
        self.claimed_scraps = set()       # 이미 누가 가져간 자투리 칸
        self.bonus_taken = False
        self.arrive_counter = 0
        self.log = []                     # 진행 기록 (화면 아래에 표시)

    # ── 누구 차례인가? ──
    def current_player(self):
        """시간 트랙에서 뒤처진 사람이 둡니다. 같은 칸이면 나중에 도착한 사람이 둡니다."""
        p1, p2 = self.players
        if p1.pos != p2.pos:
            return p1 if p1.pos < p2.pos else p2
        return p1 if p1.arrived > p2.arrived else p2

    def other(self, player):
        return self.players[1] if player is self.players[0] else self.players[0]

    def player_with_scrap(self):
        """자투리 조각을 놓아야 하는 사람이 있으면 그 사람을 먼저 처리"""
        for p in self.players:
            if p.pending_scraps > 0:
                return p
        return None

    def is_over(self):
        return (all(p.pos >= TRACK_END for p in self.players)
                and self.player_with_scrap() is None)

    # ── 고를 수 있는 조각 3개 ──
    def options(self, count=3):
        """말 위치부터 순서대로 count 개 (원형이므로 끝나면 처음으로)"""
        n = len(self.pieces)
        return [(self.marker + i) % n for i in range(min(count, n))]

    # ── 시간 이동 (수입/자투리 처리 포함) ──
    def advance(self, player, steps):
        old = player.pos
        new = min(old + steps, TRACK_END)
        for space in INCOME_SPACES:
            if old < space <= new and player.knots > 0:
                player.spools += player.knots
                self.log.append(f"{player.name}: 장날! 매듭 {player.knots}개 → 실타래 +{player.knots}")
        for space in SCRAP_SPACES:
            if old < space <= new and space not in self.claimed_scraps:
                self.claimed_scraps.add(space)
                player.pending_scraps += 1
                self.log.append(f"{player.name}: {space}칸 자투리 조각 획득!")
        player.pos = new
        self.arrive_counter += 1
        player.arrived = self.arrive_counter

    def check_bonus(self, player):
        if not self.bonus_taken and player.has_filled_square(BONUS_SQUARE):
            self.bonus_taken = True
            player.bonus = BONUS_POINTS
            self.log.append(f"{player.name}: 5x5 완성 보너스 +{BONUS_POINTS}점!")

    # ── 행동 1: 조각 사기 ──
    def buy(self, piece_index, cells, top, left):
        """조각을 사서 보드에 놓습니다. 성공하면 True"""
        player = self.current_player()
        piece = self.pieces[piece_index]
        if piece_index not in self.options():
            return False
        if piece.cost > player.spools:
            return False
        if sorted(cells) not in [list(o) for o in all_orientations(piece.cells)]:
            return False   # 다른 모양을 몰래 놓는 것 방지
        if not player.can_place(cells, top, left):
            return False

        player.place(cells, top, left, piece.color)
        player.spools -= piece.cost
        player.knots += piece.knots
        self.pieces.pop(piece_index)
        # 산 조각 자리에 말을 옮김 (pop 했으므로 같은 번호가 다음 조각)
        self.marker = piece_index % len(self.pieces) if self.pieces else 0
        self.log.append(f"{player.name}: '{piece.name}' 구입 (실타래 -{piece.cost}, 시간 +{piece.time})")
        self.check_bonus(player)
        self.advance(player, piece.time)
        return True

    # ── 행동 2: 건너뛰기 ──
    def pass_turn(self):
        """상대 바로 앞 칸으로 이동하고, 움직인 칸 수만큼 실타래를 받습니다."""
        player = self.current_player()
        target = min(self.other(player).pos + 1, TRACK_END)
        steps = target - player.pos
        player.spools += steps
        self.log.append(f"{player.name}: 건너뛰기 ({steps}칸 전진, 실타래 +{steps})")
        self.advance(player, steps)

    # ── 자투리 조각(1칸) 놓기 ──
    def place_scrap(self, top, left):
        player = self.player_with_scrap()
        if player is None or not player.can_place([(0, 0)], top, left):
            return False
        player.place([(0, 0)], top, left, "#5c4033")
        player.pending_scraps -= 1
        self.check_bonus(player)
        return True

    def skip_scraps_if_full(self):
        """보드가 꽉 차서 자투리를 놓을 수 없으면 버립니다."""
        p = self.player_with_scrap()
        if p is not None and p.empty_count() == 0:
            p.pending_scraps = 0

    # ── 이 조각을 지금 살 수 있는가? ──
    def can_buy_somewhere(self, player, piece):
        if piece.cost > player.spools:
            return False
        return self.best_spot(player, piece) is not None

    def best_spot(self, player, piece):
        """놓을 수 있는 자리 중 '주변이 많이 막힌' 자리를 고릅니다(빈틈을 덜 만듦)."""
        best = None
        for shape in all_orientations(piece.cells):
            for top in range(BOARD_SIZE):
                for left in range(BOARD_SIZE):
                    if player.can_place(shape, top, left):
                        s = touch_score(player, shape, top, left)
                        if best is None or s > best[0]:
                            best = (s, shape, top, left)
        return best


def touch_score(player, shape, top, left):
    """조각 주변이 벽이나 다른 조각과 얼마나 맞닿는지 (컴퓨터가 자리 고를 때 사용)"""
    own = {(top + r, left + c) for r, c in shape}
    score = 0
    for r, c in own:
        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            rr, cc = r + dr, c + dc
            if (rr, cc) in own:
                continue
            if not (0 <= rr < BOARD_SIZE and 0 <= cc < BOARD_SIZE):
                score += 1            # 벽에 닿음
            elif player.board[rr][cc] is not None:
                score += 1            # 다른 조각에 닿음
    return score


# ─────────────────────────────────────────────
# 5. 컴퓨터 상대 (간단한 계산으로 고름)
# ─────────────────────────────────────────────
def ai_choose(game):
    """
    컴퓨터의 행동을 정합니다.
    조각 가치 = 칸 수 x 2 (빈 칸 벌점 회피) + 매듭 x 남은 장날 수 - 가격 - 시간
    가장 좋은 조각의 가치가 0보다 작으면 건너뜁니다.
    반환값: ("buy", 조각번호, 모양, top, left) 또는 ("pass",)
    """
    player = game.current_player()
    incomes_left = sum(1 for s in INCOME_SPACES if s > player.pos)
    best = None
    for idx in game.options():
        piece = game.pieces[idx]
        if piece.cost > player.spools:
            continue
        spot = game.best_spot(player, piece)
        if spot is None:
            continue
        time_used = min(piece.time, TRACK_END - player.pos)
        value = piece.size * 2 + piece.knots * incomes_left - piece.cost - time_used
        value += spot[0] * 0.1     # 빈틈 없이 잘 들어가는 자리면 살짝 가산
        if best is None or value > best[0]:
            best = (value, idx, spot)
    if best is None or best[0] < 0:
        return ("pass",)
    _, idx, (_, shape, top, left) = best
    return ("buy", idx, list(shape), top, left)


def ai_scrap_spot(player):
    """자투리 1칸은 사방이 가장 많이 막힌 빈 칸에 놓습니다."""
    best = None
    for r in range(BOARD_SIZE):
        for c in range(BOARD_SIZE):
            if player.board[r][c] is None:
                s = touch_score(player, [(0, 0)], r, c)
                if best is None or s > best[0]:
                    best = (s, r, c)
    return best[1], best[2]
