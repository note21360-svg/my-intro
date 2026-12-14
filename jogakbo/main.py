"""
조각보 잇기 - 화면(tkinter) 파일

실행 방법:  python main.py
(tkinter는 파이썬에 기본으로 들어 있어서 따로 설치할 것이 없습니다)

조작법
  - 아래 시장에서 밝게 표시된 조각(앞의 3개) 중 하나를 클릭
  - 내 보드 위에 마우스를 올리면 미리보기 (초록=가능, 빨강=불가)
  - 클릭하면 놓기
  - R 키 / 마우스 오른쪽 클릭 : 회전,  F 키 : 뒤집기,  Esc : 선택 취소
"""

import tkinter as tk
from tkinter import messagebox

import logic
from logic import BOARD_SIZE, TRACK_END, INCOME_SPACES, SCRAP_SPACES

CELL = 34                 # 보드 한 칸 크기(픽셀)
BOARD_PX = CELL * BOARD_SIZE
BOARD_Y = 140             # 보드가 시작하는 y 위치
BOARD_X = [40, 520]       # 두 보드의 x 위치
MARKET_Y = 490            # 조각 시장 y 위치
BG = "#fdf6ec"

RULES = f"""[목표] 9x9 보드를 조각으로 채우고 실타래를 많이 모으세요.

[차례] 시간 트랙에서 뒤처진 사람이 둡니다.
같은 칸이면 나중에 도착한 사람이 먼저 둡니다.

[행동 1: 조각 사기]
말(▼) 앞의 조각 3개 중 하나를 골라 실타래로 사고,
보드에 놓은 뒤 조각의 '시간'만큼 트랙을 전진합니다.

[행동 2: 건너뛰기]
상대 바로 앞 칸으로 가고, 움직인 칸 수만큼 실타래를 받습니다.

[장날 ◎] {INCOME_SPACES} 칸을 지날 때
내 보드 조각들의 매듭(●) 수만큼 실타래를 받습니다.

[자투리 ■] {SCRAP_SPACES} 칸을 먼저 지나면
1칸짜리 조각을 받아 바로 놓습니다.

[보너스] 5x5를 빈틈없이 먼저 채우면 +{logic.BONUS_POINTS}점.

[점수] 실타래 - 빈 칸 x {logic.EMPTY_PENALTY} + 보너스
둘 다 {TRACK_END}칸에 도착하면 끝!"""


class App:
    def __init__(self, root):
        self.root = root
        root.title("조각보 잇기")
        root.configure(bg=BG)

        # 위쪽 버튼 줄
        top = tk.Frame(root, bg=BG)
        top.pack(fill="x", padx=10, pady=6)
        tk.Button(top, text="새 게임 (컴퓨터와)", command=lambda: self.new_game(True)).pack(side="left", padx=3)
        tk.Button(top, text="새 게임 (2인)", command=lambda: self.new_game(False)).pack(side="left", padx=3)
        tk.Button(top, text="규칙", command=lambda: messagebox.showinfo("규칙", RULES)).pack(side="left", padx=3)
        self.pass_btn = tk.Button(top, text="건너뛰기", command=self.on_pass, bg="#ffe8a3")
        self.pass_btn.pack(side="right", padx=3)
        tk.Button(top, text="뒤집기 (F)", command=self.flip).pack(side="right", padx=3)
        tk.Button(top, text="회전 (R)", command=self.rotate).pack(side="right", padx=3)

        self.canvas = tk.Canvas(root, width=1000, height=740, bg=BG, highlightthickness=0)
        self.canvas.pack()

        self.canvas.bind("<Motion>", self.on_move)
        self.canvas.bind("<Button-1>", self.on_click)
        self.canvas.bind("<Button-3>", lambda e: self.rotate())
        root.bind("<r>", lambda e: self.rotate())
        root.bind("<R>", lambda e: self.rotate())
        root.bind("<f>", lambda e: self.flip())
        root.bind("<F>", lambda e: self.flip())
        root.bind("<Escape>", lambda e: self.cancel())

        self.new_game(True)

    # ───────── 게임 상태 ─────────
    def new_game(self, vs_ai):
        self.game = logic.Game(vs_ai=vs_ai)
        self.selected = None      # 고른 조각 번호
        self.shape = None         # 고른 조각의 현재 방향 모양
        self.hover = None         # 마우스가 가리키는 보드 칸 (행, 열)
        self.market_boxes = []    # 시장 조각 클릭 영역
        self.redraw()
        self.maybe_ai_turn()

    def acting_player(self):
        """지금 행동해야 하는 사람 (자투리 놓기가 우선)"""
        return self.game.player_with_scrap() or self.game.current_player()

    def cancel(self):
        self.selected = None
        self.shape = None
        self.redraw()

    def rotate(self):
        if self.shape:
            self.shape = list(logic.rotate(self.shape))
            self.redraw()

    def flip(self):
        if self.shape:
            self.shape = list(logic.flip(self.shape))
            self.redraw()

    # ───────── 입력 처리 ─────────
    def board_cell(self, x, y, player_index):
        """화면 좌표 → 보드 칸 (보드 밖이면 None)"""
        bx = BOARD_X[player_index]
        if bx <= x < bx + BOARD_PX and BOARD_Y <= y < BOARD_Y + BOARD_PX:
            return (int((y - BOARD_Y) // CELL), int((x - bx) // CELL))
        return None

    def human_turn(self):
        return not self.game.is_over() and not self.acting_player().is_ai

    def on_move(self, event):
        if not self.human_turn():
            return
        idx = self.game.players.index(self.acting_player())
        cell = self.board_cell(event.x, event.y, idx)
        if cell != self.hover:
            self.hover = cell
            self.redraw()

    def on_click(self, event):
        if not self.human_turn():
            return
        game = self.game
        player = self.acting_player()
        idx = game.players.index(player)

        # 1) 자투리 놓기 차례
        if game.player_with_scrap():
            cell = self.board_cell(event.x, event.y, idx)
            if cell and game.place_scrap(*cell):
                self.after_action()
            return

        # 2) 시장에서 조각 고르기
        for (x1, y1, x2, y2, piece_index) in self.market_boxes:
            if x1 <= event.x <= x2 and y1 <= event.y <= y2:
                piece = game.pieces[piece_index]
                if piece.cost > player.spools:
                    self.flash(f"실타래가 부족해요! (필요 {piece.cost}, 보유 {player.spools})")
                    return
                self.selected = piece_index
                self.shape = list(piece.cells)
                self.redraw()
                return

        # 3) 보드에 놓기
        cell = self.board_cell(event.x, event.y, idx)
        if cell and self.selected is not None:
            top, left = self.anchor(cell)
            if game.buy(self.selected, self.shape, top, left):
                self.selected = None
                self.shape = None
                self.after_action()
            else:
                self.flash("거기에는 놓을 수 없어요.")

    def anchor(self, cell):
        """마우스 칸이 조각의 가운데쯤 오도록 왼쪽 위 위치를 계산"""
        h = max(r for r, c in self.shape) + 1
        w = max(c for r, c in self.shape) + 1
        return cell[0] - (h - 1) // 2, cell[1] - (w - 1) // 2

    def on_pass(self):
        if not self.human_turn() or self.game.player_with_scrap():
            return
        self.selected = None
        self.shape = None
        self.game.pass_turn()
        self.after_action()

    def after_action(self):
        self.game.skip_scraps_if_full()
        self.redraw()
        if self.game.is_over():
            self.show_result()
        else:
            self.maybe_ai_turn()

    def maybe_ai_turn(self):
        if not self.game.is_over() and self.acting_player().is_ai:
            self.root.after(700, self.ai_step)

    def ai_step(self):
        game = self.game
        scrap_player = game.player_with_scrap()
        if scrap_player:
            game.place_scrap(*logic.ai_scrap_spot(scrap_player))
        else:
            action = logic.ai_choose(game)
            if action[0] == "buy":
                game.buy(*action[1:])
            else:
                game.pass_turn()
        self.after_action()

    def flash(self, text):
        self.message = text
        self.redraw()
        self.message = None

    def show_result(self):
        p1, p2 = self.game.players
        lines = []
        for p in (p1, p2):
            lines.append(f"{p.name}: 실타래 {p.spools} - 빈칸 {p.empty_count()}x{logic.EMPTY_PENALTY}"
                         f" + 보너스 {p.bonus} = {p.score()}점")
        if p1.score() == p2.score():
            lines.append("\n무승부!")
        else:
            winner = p1 if p1.score() > p2.score() else p2
            lines.append(f"\n🎉 {winner.name} 승리!")
        messagebox.showinfo("게임 끝", "\n".join(lines))

    # ───────── 그리기 ─────────
    message = None

    def redraw(self):
        c = self.canvas
        c.delete("all")
        self.draw_track()
        for i, p in enumerate(self.game.players):
            self.draw_board(i, p)
        self.draw_market()
        self.draw_status()

    def draw_track(self):
        c = self.canvas
        size = 19
        x0, y0 = 30, 20
        c.create_text(x0, y0 - 10, text="시간 트랙", anchor="w", font=("Arial", 10, "bold"))
        for i in range(TRACK_END + 1):
            x = x0 + i * size
            fill = "#ffffff"
            if i in INCOME_SPACES:
                fill = "#cde7f0"
            c.create_rectangle(x, y0, x + size, y0 + size, fill=fill, outline="#b9a88f")
            if i in INCOME_SPACES:
                c.create_text(x + size / 2, y0 + size / 2, text="◎", fill="#1d6fa5")
            if i in SCRAP_SPACES and i not in self.game.claimed_scraps:
                c.create_rectangle(x + 5, y0 + 5, x + size - 5, y0 + size - 5, fill="#5c4033")
            if i % 8 == 0:
                c.create_text(x + size / 2, y0 + size + 8, text=str(i), font=("Arial", 8))
        # 플레이어 말 (같은 칸이면 위아래로 나눠 그림)
        colors = ["#d62828", "#1d3557"]
        for i, p in enumerate(self.game.players):
            x = x0 + p.pos * size + size / 2
            y = y0 + size + 22 + i * 14
            c.create_oval(x - 6, y - 6, x + 6, y + 6, fill=colors[i], outline="white")
            c.create_text(x + 10, y, text=f"P{i + 1}", anchor="w", font=("Arial", 8), fill=colors[i])

    def draw_board(self, i, player):
        c = self.canvas
        bx = BOARD_X[i]
        game = self.game
        acting = self.acting_player() is player and not game.is_over()

        # 정보 줄
        title = f"{player.name}{' 🤖' if player.is_ai else ''}"
        c.create_text(bx, BOARD_Y - 34, text=title, anchor="w",
                      font=("Arial", 13, "bold"), fill="#d62828" if i == 0 else "#1d3557")
        info = (f"실타래 {player.spools}   매듭 ● {player.knots}   빈칸 {player.empty_count()}"
                f"   점수 {player.score()}" + ("   ★보너스" if player.bonus else ""))
        c.create_text(bx, BOARD_Y - 13, text=info, anchor="w", font=("Arial", 10))

        # 차례인 보드는 테두리 강조
        c.create_rectangle(bx - 4, BOARD_Y - 4, bx + BOARD_PX + 4, BOARD_Y + BOARD_PX + 4,
                           outline="#f4a261" if acting else BG, width=3)
        for r in range(BOARD_SIZE):
            for col in range(BOARD_SIZE):
                x, y = bx + col * CELL, BOARD_Y + r * CELL
                fill = player.board[r][col] or "#fffaf3"
                c.create_rectangle(x, y, x + CELL, y + CELL, fill=fill, outline="#d8cbb5")

        # 미리보기
        if acting and self.hover and not player.is_ai:
            if game.player_with_scrap():
                cells, top, left = [(0, 0)], self.hover[0], self.hover[1]
            elif self.shape:
                cells = self.shape
                top, left = self.anchor(self.hover)
            else:
                return
            ok = player.can_place(cells, top, left)
            for r, col in cells:
                rr, cc = top + r, left + col
                if 0 <= rr < BOARD_SIZE and 0 <= cc < BOARD_SIZE:
                    x, y = bx + cc * CELL, BOARD_Y + rr * CELL
                    c.create_rectangle(x + 2, y + 2, x + CELL - 2, y + CELL - 2,
                                       fill="#7bd389" if ok else "#ef8a8a", stipple="gray50",
                                       outline="#2b9348" if ok else "#c1121f", width=2)

    def draw_piece(self, piece, cells, x, y, unit):
        for r, col in cells:
            self.canvas.create_rectangle(x + col * unit, y + r * unit,
                                         x + (col + 1) * unit, y + (r + 1) * unit,
                                         fill=piece.color, outline="#5a4a3a")
        # 매듭 표시: 앞쪽 칸들에 작은 동그라미
        for (r, col) in list(cells)[:piece.knots]:
            cx, cy = x + col * unit + unit / 2, y + r * unit + unit / 2
            self.canvas.create_oval(cx - 3, cy - 3, cx + 3, cy + 3, fill="#1d1d1d")

    def draw_market(self):
        c = self.canvas
        game = self.game
        self.market_boxes = []
        c.create_text(40, MARKET_Y - 18, anchor="w", font=("Arial", 11, "bold"),
                      text="조각 시장 (▼ 말 다음 3개만 살 수 있어요)   가격/시간/매듭")
        order = [(game.marker + i) % len(game.pieces) for i in range(min(12, len(game.pieces)))]
        x = 40
        unit = 13
        player = self.acting_player()
        for n, piece_index in enumerate(order):
            piece = game.pieces[piece_index]
            w = (max(col for r, col in piece.cells) + 1) * unit
            h = (max(r for r, col in piece.cells) + 1) * unit
            box_w = max(w, 44) + 14
            buyable = n < 3
            y = MARKET_Y
            bg = "#fff3c4" if buyable else "#efe7dc"
            if piece_index == self.selected:
                bg = "#ffd166"
            c.create_rectangle(x, y, x + box_w, y + 120, fill=bg,
                               outline="#e09f3e" if buyable else "#cfc4b5", width=2 if buyable else 1)
            if n == 0:
                c.create_text(x + 8, y - 4, text="▼", fill="#d62828", font=("Arial", 12, "bold"))
            self.draw_piece(piece, piece.cells, x + 7, y + 8, unit)
            afford = piece.cost <= player.spools
            c.create_text(x + box_w / 2, y + 95, font=("Arial", 9, "bold"),
                          fill="#222" if afford else "#b00020",
                          text=f"{piece.cost} / {piece.time} / {piece.knots}")
            c.create_text(x + box_w / 2, y + 110, text=piece.name, font=("Arial", 8), fill="#555")
            if buyable:
                self.market_boxes.append((x, y, x + box_w, y + 120, piece_index))
            x += box_w + 8
            if x > 940:
                break

        # 고른 조각 크게 보기 (회전/뒤집기 확인용)
        if self.selected is not None and self.shape:
            piece = game.pieces[self.selected]
            c.create_text(40, MARKET_Y + 140, anchor="w", font=("Arial", 10),
                          text=f"선택: '{piece.name}'  (R 회전 · F 뒤집기 · Esc 취소)")
            self.draw_piece(piece, self.shape, 40, MARKET_Y + 155, 16)

    def draw_status(self):
        game = self.game
        if game.is_over():
            text = "게임 끝! 위의 '새 게임'을 눌러 다시 시작하세요."
        else:
            p = self.acting_player()
            if game.player_with_scrap():
                text = f"{p.name}: 자투리 1칸 조각을 보드 빈 칸에 놓으세요."
            elif p.is_ai:
                text = f"{p.name} 생각 중..."
            elif self.selected is None:
                text = f"{p.name} 차례: 조각을 고르거나 '건너뛰기'를 누르세요."
            else:
                text = f"{p.name} 차례: 보드를 클릭해 놓으세요."
        if self.message:
            text = self.message
        self.canvas.create_text(520, MARKET_Y + 150, anchor="w", text=text,
                                font=("Arial", 11, "bold"), fill="#7a3e00", width=460)
        # 최근 기록 3줄
        for i, line in enumerate(game.log[-3:]):
            self.canvas.create_text(520, MARKET_Y + 180 + i * 18, anchor="w", text=line,
                                    font=("Arial", 9), fill="#555")


if __name__ == "__main__":
    root = tk.Tk()
    App(root)
    root.mainloop()
