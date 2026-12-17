"""의약품 표준코드 파일(CSV 또는 엑셀 .xlsx) → 앱에 넣을 data/products.json 만들기

사용법 (barcode 폴더에서):
    python3 tools/build_products.py 내려받은파일.xlsx
    python3 tools/build_products.py 내려받은파일.csv --version 2026-12-01

결과:
    data/products.json  … 제품 목록 (앱이 처음 열릴 때 한 번 받아 휴대폰 안에 저장)
    data/meta.json      … 버전·건수 (앱이 이 버전이 바뀌었을 때만 목록을 다시 받음)

열 이름은 app의 CSV 가져오기와 같은 규칙으로 자동으로 찾습니다
(표준코드, 한글상품명/제품명, 업체명, 전문일반, 일반명/주성분, 규격, 제품총수량·포장형태, 취소일자).
"""

import argparse
import csv
import datetime
import io
import json
import os
import re
import sys

# 열 이름 후보 (앞에 있는 것을 우선) — store.js 의 COLUMN_RULES 와 같게 유지
COLUMN_RULES = {
    "code": ["표준코드", "바코드", "GTIN", "상품코드"],
    "name": ["한글상품명", "제품명", "상품명", "품목명"],
    "company": ["업체명", "제조사", "제조업체명", "회사명"],
    "category": ["전문일반", "전문/일반", "전문일반구분", "의약품구분"],
    "ingredient": ["일반명", "주성분명", "주성분", "성분명"],
    "spec": ["약품규격", "규격"],
    "qty": ["제품총수량", "총수량", "포장수량", "포장단위", "포장량"],
    "packType": ["포장형태", "포장단위형태", "포장종류"],
    "cancel": ["취소일자", "표준코드취소일자", "취소일"],
    "itemSeq": ["품목기준코드", "품목일련번호"],
}
FIELDS = ["code", "name", "company", "category", "ingredient", "spec", "pack", "cancel", "itemSeq"]


def cell_text(v):
    """엑셀 칸 값 → 글자. 엑셀이 숫자로 저장한 코드(8.806418058013E+12)도 13자리 글자로 되돌림"""
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    if isinstance(v, (datetime.date, datetime.datetime)):
        return v.strftime("%Y-%m-%d")
    return str(v).strip()


def detect_columns(header):
    """머리줄에서 각 항목이 몇 번째 열인지 찾기 (정확히 같은 이름 → 이름에 포함 순서)"""
    h = [re.sub(r"\s", "", cell_text(x)) for x in header]
    found = {}
    for key, cands in COLUMN_RULES.items():
        idx = -1
        for c in cands:
            if c in h:
                idx = h.index(c)
                break
        if idx == -1:
            for c in cands:
                for i, x in enumerate(h):
                    if c in x and not x.startswith("영문"):
                        idx = i
                        break
                if idx != -1:
                    break
        if idx != -1:
            found[key] = idx
    return found


def read_rows(path):
    """파일의 모든 행을 [[칸, 칸, ...], ...] 로 읽기"""
    if path.lower().endswith((".xlsx", ".xlsm")):
        import openpyxl  # pip install openpyxl

        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        first = []
        for ws in wb.worksheets:  # 머리줄('표준코드'+'제품명')이 있는 첫 시트를 사용
            sheet_rows = [list(r) for r in ws.iter_rows(values_only=True)]
            if header_index(sheet_rows) is not None:
                return sheet_rows
            first = first or sheet_rows
        return first
    raw = open(path, "rb").read()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp949")  # 엑셀에서 저장한 한글 CSV
    return list(csv.reader(io.StringIO(text)))


def header_index(rows):
    """'표준코드'와 '제품명' 열이 함께 있는 첫 줄 (위쪽 제목 줄 건너뛰기)"""
    for i, r in enumerate(rows[:30]):
        c = detect_columns(r)
        if "code" in c and "name" in c and c["code"] != c["name"]:
            return i
    return None


def main():
    ap = argparse.ArgumentParser(description="의약품 표준코드 파일 → data/products.json")
    ap.add_argument("file", help="내려받은 표준코드 파일 (.xlsx 또는 .csv)")
    ap.add_argument("--version", help="데이터 기준일 (예: 2026-12-01). 없으면 오늘 날짜")
    ap.add_argument("--source", default="건강보험심사평가원 의약품 표준코드", help="출처 표시 문구")
    ap.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "..", "data"))
    args = ap.parse_args()

    rows = read_rows(args.file)
    hi = header_index(rows)
    if hi is None:
        sys.exit("❌ '표준코드'와 '제품명(한글상품명)' 열이 함께 있는 머리줄을 찾지 못했습니다.")
    cols = detect_columns(rows[hi])
    print("인식한 열:", {k: cell_text(rows[hi][i]) for k, i in cols.items()})

    products = {}  # 코드 → 행. 같은 코드가 여러 번 나오면 '취소되지 않은' 행을 우선
    skipped = 0
    for r in rows[hi + 1:]:
        def get(k):
            i = cols.get(k)
            return cell_text(r[i]) if i is not None and i < len(r) else ""

        code = re.sub(r"\D", "", get("code"))
        if len(code) not in (13, 14):
            skipped += 1
            continue
        # 포장단위 = 제품총수량 + 포장형태 (예: "30 · PTP")
        pack = " · ".join(dict.fromkeys(x for x in (get("qty"), get("packType")) if x and x != "0"))
        values = {k: get(k) for k in FIELDS[1:]}
        values["pack"] = pack
        values["itemSeq"] = re.sub(r"\D", "", values["itemSeq"])  # 식약처 품목기준코드 (허가정보 조회용)
        item = [code] + [values[k] for k in FIELDS[1:]]
        old = products.get(code)
        ci = FIELDS.index("cancel")
        if old is None or (old[ci] and not item[ci]):
            products[code] = item

    if not products:
        sys.exit("❌ 13자리 표준코드가 있는 행이 없습니다.")

    version = args.version or datetime.date.today().isoformat()
    os.makedirs(args.out, exist_ok=True)
    data = {"version": version, "source": args.source, "fields": FIELDS, "rows": list(products.values())}
    out_file = os.path.join(args.out, "products.json")
    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    size = os.path.getsize(out_file)
    meta = {"version": version, "source": args.source, "count": len(products), "bytes": size}
    with open(os.path.join(args.out, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)

    cancelled = sum(1 for p in products.values() if p[FIELDS.index("cancel")])
    print(f"✅ {len(products):,}건 저장 (취소 표시 {cancelled:,}건, 건너뛴 행 {skipped:,}) → {out_file} ({size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
