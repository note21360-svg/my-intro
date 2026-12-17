// tools/ingr-english.mjs — 한글 성분명에 영문 성분명을 "확실할 때만" 붙이는 함수들
//
// 문제: 허가정보의 영문 주성분(MAIN_INGR_ENG)은 알파벳순이라, 한글 성분(MATERIAL_NAME) 순서와 다르다.
//       순서대로 짝지으면 엉뚱한 이름이 붙는다.
// 방법: 1) 성분이 하나뿐인 품목에서 "성분코드[M…]·한글명 → 영문명"을 확실하게 모은다(사전).
//       2) 성분이 여럿인 품목에서는 사전으로 아는 것을 먼저 짝짓고, 하나만 남으면 남은 영문명과 짝짓는다(반복).
//       3) 붙인 영문명이 그 품목의 영문 목록에 실제로 있을 때만 사용한다. 모르면 비워 둔다.

export const norm = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();

export function splitEng(raw) {
  return String(raw || '').split('/').map((x) => x.trim()).filter(Boolean);
}

/** "[M040702]포도당|[M040426]염화나트륨" → [{code:'M040702', name:'포도당'}, …] */
export function parseMainKo(raw) {
  return String(raw || '').split('|').map((p) => {
    const m = p.trim().match(/^\[([^\]]+)\]\s*(.*)$/);
    return m ? { code: m[1], name: m[2].trim() } : { code: '', name: p.trim() };
  }).filter((x) => x.name);
}

/** 품목들 [{mainKo, eng, materials:[한글명]}] → 사전 {code: Map, ko: Map} (값: 영문명별 득표수) */
export function buildEngDict(rows) {
  const code = new Map();
  const ko = new Map();
  const vote = (map, k, e, w = 1) => {
    if (!k || !e) return;
    if (!map.has(k)) map.set(k, new Map());
    map.get(k).set(e, (map.get(k).get(e) || 0) + w);
  };
  // 1) 성분 하나짜리 품목
  for (const r of rows) {
    if (r.eng.length !== 1) continue;
    if (r.mainKo.length === 1) { vote(code, r.mainKo[0].code, r.eng[0], 2); vote(ko, norm(r.mainKo[0].name), r.eng[0], 2); }
    if (r.materials.length === 1) vote(ko, norm(r.materials[0]), r.eng[0], 2);
  }
  // 2) 여럿인 품목에서 하나만 모를 때 소거법 (새로 알게 된 것이 없을 때까지 반복, 최대 6번)
  const dict = { code, ko };
  for (let pass = 0; pass < 6; pass++) {
    let added = 0;
    for (const r of rows) {
      if (r.mainKo.length < 2 || r.mainKo.length !== r.eng.length) continue;
      const engSet = new Map(r.eng.map((e) => [e.toLowerCase(), e]));
      const unknown = [];
      for (const m of r.mainKo) {
        const e = lookup(dict, m.code, m.name);
        if (e && engSet.has(e.toLowerCase())) engSet.delete(e.toLowerCase());
        else unknown.push(m);
      }
      if (unknown.length === 1 && engSet.size === 1) {
        const e = [...engSet.values()][0];
        if (!lookup(dict, unknown[0].code, unknown[0].name)) added++;
        vote(code, unknown[0].code, e);
        vote(ko, norm(unknown[0].name), e);
      }
    }
    if (!added) break;
  }
  return dict;
}

function best(map, k) {
  const votes = k && map.get(k);
  if (!votes) return '';
  let top = '', n = 0;
  for (const [e, c] of votes) if (c > n) { top = e; n = c; }
  return top;
}
export function lookup(dict, code, name) {
  return best(dict.code, code) || best(dict.ko, norm(name));
}

/** 한 품목의 한글 성분 목록 → 같은 순서의 영문명 목록 (모르면 '') */
export function assignEnglish(materials, mainKo, eng, dict) {
  const engSet = new Map(eng.map((e) => [e.toLowerCase(), e]));
  if (materials.length === 1 && eng.length === 1) return [eng[0]];
  const out = materials.map((name) => {
    const m = mainKo.find((x) => norm(x.name) === norm(name));
    const e = lookup(dict, m?.code, name);
    if (e && engSet.has(e.toLowerCase())) {
      const real = engSet.get(e.toLowerCase());
      engSet.delete(e.toLowerCase());
      return real;
    }
    return '';
  });
  // 하나만 남았으면 남은 영문명과 짝지음
  const empty = out.map((e, i) => (e ? -1 : i)).filter((i) => i >= 0);
  if (empty.length === 1 && engSet.size === 1 && materials.length === eng.length) out[empty[0]] = [...engSet.values()][0];
  return out;
}
