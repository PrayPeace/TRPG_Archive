/* TRPG Archive 엔진 · 5분마다 정리 · 요약 · 요약대기
 * 엔진은 Code.gs(키·설정·공통) + engine/e01~e13 파일로 나뉘어 있다 (12-02, 예전 Code.gs 한 파일을 나눈 것).
 * 앱 스크립트에서는 모든 파일이 같은 전역 공간을 쓰고 Code.gs → e01 → … → e13 순서로 읽힌다. 순서를 바꾸지 말 것. */
/* ───────────── 5분마다 (그 사이에는 "지금 요약" 버튼으로 누구나 요청) ───────────── */
// maxMs: 이번에 쓸 수 있는 시간 (엔진 방식 tickAll이 남은 실행 시간을 나눠 준다). 없으면 평소대로
function tick(maxMs) {
  const t0 = Date.now();
  if (roomDone()) return tickMark(t0, '완결 (자동 정리 쉼)');     // 완결한 방: 시트를 읽기만 하고 아무것도 쓰지 않는다 (드라이브 최근 항목에 올라오지 않게)
  try {
    const q = quietSkip();
    tickMark(t0, q === 'idle' ? '쉬는 방' : q ? '요약 건너뜀' : '요약');
    if (q === 'idle') return;                                    // 쉬는 방: 캐릭터시트 다시 읽기도 건너뛴다 (세션이 시작되면 다시 돈다)
    if (!q) { const r = processNow(false, maxMs); if (r && r.ok && r.more && r.progress) scheduleMore(); if (r && !r.ok && !r.busy && r.error) serverErr('자동 요약', r.error); }
  } catch (e) { Logger.log(e); serverErr('자동 요약', e); }
  try { if ((!maxMs || Date.now() - t0 < maxMs) && Date.now() - Number(getConf('lastCharCheck') || 0) > 30 * 60 * 1000) refreshCharacters(false); } catch (e) { Logger.log(e); serverErr('캐릭터시트 읽기', e); }
  tickMark(t0);
}
/* 🏁 완결: 세션이 다 끝난 방. 자동 정리를 쉬고(시트에 쓰지 않음), 방 이름 끝에 (완)을 붙이고, 로비는 "지난 기록"으로 내린다.
 * 기록은 그대로 두고 언제든 다시 열 수 있다. 값 = 완결한 날짜 (비면 진행 중) */
function roomDone() { try { return String(getConf('roomDone') || ''); } catch (e) { return ''; } }
function kDone(on) {
  if (on === undefined || on === null) return { ok: true, done: roomDone() };
  const day = on ? now().slice(0, 10) : '';
  setConf('roomDone', day);
  try {                                                         // 시트(파일) 이름 끝의 (완)
    const ss = SS(), nm = String(ss.getName() || ''), bare = nm.replace(DONE_MARK_RE, '');
    const want = on ? bare + ' (완)' : bare; if (want !== nm) ss.rename(want);
  } catch (e) { Logger.log('완결 이름 바꾸기: ' + e); }
  return { ok: true, done: day };
}
// 마지막 자동 실행 시각·걸린 시간·결과 (진단에서 보여 준다)
function tickMark(t0, what) {
  try { const c = roomCache(), o = JSON.parse(c.get('lastTick') || '{}'); o.at = t0; o.ms = Date.now() - t0; o.ver = CODE_VER; if (what) o.what = what; c.put('lastTick', JSON.stringify(o), 21600); } catch (e) {}
}
// 서버 쪽 오류도 '오류기록' 탭에 남긴다 (같은 오류가 몰리면 10분에 10건까지)
function serverErr(where, e) {
  try {
    const c = roomCache(), n = Number(c.get('serr') || 0); if (n >= 10) return; c.put('serr', String(n + 1), 600);
    const s = ensureSheet('오류기록');
    s.appendRow([now(), enc('(서버) ' + where), CODE_VER, enc(String(e && (e.stack || e.message) || e).slice(0, 500))]);
    if (s.getLastRow() > 520) s.deleteRows(2, s.getLastRow() - 501);
  } catch (x) {}
}
/* 마스터 탭 '진단': 실제 방에서 핵심 규칙 점검 + 지금 상태를 한 번에 보여 준다 (AI 호출 없음) */
function diag() {
  const core = selfTestCore();
  let trig = -1; try { trig = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === (_hosted ? 'tickAll' : 'tick')).length; } catch (e) {}
  const pend = confJson('pending', null), es = SS().getSheetByName('오류기록');
  const errs = es && es.getLastRow() > 1 ? es.getRange(Math.max(2, es.getLastRow() - 4), 1, Math.min(5, es.getLastRow() - 1), 4).getValues().reverse().map(r => [String(r[0]), decS(r[1]), String(r[2]), decS(r[3]).slice(0, 200)]) : [];
  let last = null; try { last = JSON.parse(roomCache().get('lastTick') || 'null'); } catch (e) {}
  return { ok: core.ok, core: core.log, ver: CODE_VER, info: {
    lines: totalLines(), processed: Number(getConf('processedId') || 0), pendingError: pend && pend.lastError || '',
    notesQ: notesQ().length, notesFail: notesFail().length, triggers: trig, hosted: _hosted, stuck: stuckInfo(), lastTick: last, errors: errs, errorRows: es ? Math.max(0, es.getLastRow() - 1) : 0 } };
}


/* 자동 요약을 이번엔 쉴지: 새 대화가 조금뿐이거나(SUM_MIN_CHARS 미만) 마스터 발언이 없으면 쉰다.
 * 그래도 마지막 자동 요약에서 SUM_MAX_WAIT가 지났거나, 새 대화가 아예 없거나(AI를 부르지 않음), 정리 대기가 있으면 평소처럼 돈다.
 * 손으로 누르는 "지금 요약"과 밀린 것을 잇는 tickMore는 이 검사를 거치지 않는다. */
function quietSkip() {
  const c = roomCache();
  const last = Number(c.get('lastAutoSum') || 0);
  const go = () => { c.put('lastAutoSum', String(Date.now()), 21600); return false; };
  if (notesQ().length) return go();
  const processed = Number(getConf('processedId') || 0), total = totalLines();
  if (total <= processed && last) return 'idle';                // 새 대화도 정리 대기도 없음: 잠금·AI 없이 바로 끝 (빈 방이 트리거 시간을 쓰지 않게)
  if (!last || Date.now() - last >= SUM_MAX_WAIT) return go();
  if (total <= processed) return go();
  const rows = readLines(processed, Math.min(total - processed, 400));
  return sumWait(rows, String(getConf('keeperName') || '').trim(), total - processed) ? true : go();
}
/* 쌓인 새 대화를 보고 이번 자동 요약을 쉴지(true) 정한다. 시트를 읽지 않아서 selfTestCore로 점검할 수 있다 */
function sumWait(rows, keeper, pending) {
  const chars = rows.reduce((n, l) => n + (isFiller(l.text) ? 0 : String(l.text).replace(/\s+/g, '').length), 0);      // 추임새를 뺀 실제 발언 글자 수
  const keeperSpoke = !keeper || rows.some(l => l.name === keeper);
  if (chars >= SUM_MIN_CHARS && keeperSpoke) return false;
  if (pending >= WINDOW_LINES) return false;                     // 줄 수가 이미 한 구간만큼 쌓였으면 기다리지 않는다
  return true;
}

// 밀렸을 때: 다음 5분 정각을 기다리지 않고 1분 뒤에 이어서 정리한다 (진전이 있을 때만 이어 예약 → 계속 실패하면 반복하지 않는다)
function scheduleMore() {
  try {
    const h = _hosted ? 'tickAllMore' : 'tickMore';           // 엔진 방식이면 엔진이 1분 뒤 등록된 방을 한 바퀴 더 돈다
    if (ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === h)) return;
    ScriptApp.newTrigger(h).timeBased().after(60 * 1000).create();
  } catch (e) { Logger.log('이어서 정리 예약 실패: ' + e); }
}
function tickMore() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'tickMore') ScriptApp.deleteTrigger(t); });
  if (roomDone()) return;
  try { const r = processNow(false); if (r && r.ok && r.more && r.progress) scheduleMore(); } catch (e) { Logger.log(e); }
}

const NOTES_RULE =
  '정리(notes) 규칙: places=[{id,name,aka,desc,found_add,src}] 장소와 거기서 일어난 일·발견한 것. 기존 장소의 found(지금까지 적힌 내용)는 다시 쓰지 말고, 이번 대화에서 새로 일어난 일·발견한 것만 found_add에 한두 문장으로 적어라(덧붙여 저장된다). desc는 바뀔 때만 적어라. ' +
  'npcs=[{id,name,aka,affil,age,traits,said,relation,src}] NPC의 소속·직업(affil), 나이(age, 언급됐을 때만), 캐릭터성(성격·말투·행동 습관을 쉼표로 구분한 짧은 말들. 대화에서 드러난 것만), 가장 인상적인 대사 한두 개(said), 탐사자들과의 관계, ' +
  'pcs=[{id,name,aka,player,traits,said,relation,src}] 탐사자(플레이어 캐릭터)의 특징. name은 "플레이어 = 캐릭터" 목록의 캐릭터 이름(목록에 없으면 플레이어 이름), player는 플레이어 이름, ' +
  'traits는 그 플레이어 본인의 발언·결정(캐릭터로서 한 말과 행동, 선택)에서 드러난 성격·말투·행동 습관·판단 성향을 쉼표로 구분한 짧은 말들(최대 8개), said는 가장 인상적인 발언 1~2개, relation은 동료·NPC와의 관계. ' +
  '마스터의 묘사나 판정 요구만으로는 탐사자의 특징을 적지 마라. 이번 대화에서 새로 드러난 특징이 있을 때만 출력하고, 출력할 때는 기존 특징과 합쳐 전체를 다시 써라. ' +
  'clues=[{id,text,status,kind,src}] 얻은 정보와 단서. status는 "미해결" 또는 "해결". ' +
  'kind는 "확인"(마스터 묘사나 판정 결과로 확인된 사실), "주장"(NPC가 한 말이라 사실인지 모름. text에 "OO는 ~라고 주장함"처럼 누가 말했는지 적는다), "추측"(탐사자의 추리·의심) 중 하나. ' +
  'handouts=[{id,title,text,src}] 핸드아웃 내용. ' +
  'aka(장소·NPC·탐사자)=그 대상이 대화에서 정식 이름 말고 다르게 불린 말을 쉼표로: 이름만·성만(예: "루시 프레이저"→"루시, 프레이저"), 별명·호칭(예: "프레이저 양"), 받아쓰기·발음 차이로 다르게 적힌 표기(예: "해켓"↔"헤켓", "브라이든"↔"브라이던"), 장소의 줄임말(예: "보든 암스 호텔"→"호텔, 보든 암스"), 방·층(예: "312호")은 aka가 아니라 따로 장소로. 새로 드러난 것만 적으면 기존 것에 더해진다. 다른 대상과 헷갈릴 말은 넣지 마라. ' +
  'src는 그 내용의 근거가 된 발언 번호 배열(예: [12,15], 1~5개, 대화에 #번호로 표시됨). 대화가 아니라 이미지에서 나온 내용이면 src는 비운다. ' +
  '기존 항목은 id를 그대로 유지하고, 새 항목은 id를 비워라. 바뀐 항목과 새 항목만 출력하고, 바뀐 항목은 id와 바뀐 칸만 적어라(적지 않은 칸은 그대로 남는다). 바뀌지 않은 항목은 출력하지 마라. 같은 대상을 새 항목으로 또 만들지 말고 기존 id에 보강하라. ' +
  '"locked":true 인 항목은 사람이 직접 확정한 내용이니 출력하지 말고 건드리지 마라. ' +
  'deleted 목록에 있는 대상은 사람이 지운 것이니 다시 만들지 마라.';

const FACT_RULES =
  '사실 구분 규칙 (매우 중요): ' +
  '① 마스터의 상황 묘사·지문은 이야기 속 사실로 적는다. ' +
  '② 마스터가 NPC로서 한 말은 사실이 아니라 그 NPC의 주장이다. "OO는 ~라고 말함/주장함"으로 적고 사실처럼 단정하지 마라. ' +
  '예: 마스터가 집사로서 "난 서재에 안 갔어" → "집사는 서재에 가지 않았다고 주장함". ' +
  '③ 플레이어(탐사자)의 추리·의심·가설은 사실로 적지 말고 "(추측)"을 붙여라. 예: "(추측) 프레이피스는 집사가 범인이라고 의심함". ' +
  '④ 판정은 성공/실패나 수치 변화가 말로 선언된 것만 "[판정]"을 붙여 적는다. 예: "[판정] 프레이피스 도서관 이용 성공". 선언되지 않은 결과를 짐작하지 마라. 성공과 실패를 뒤바꾸지 마라. ' +
  '⑤ 농담, 게임 밖 잡담, 규칙 상의, "만약 ~하면 어떨까" 같은 가정은 캐릭터가 실제로 한 행동으로 적지 마라. 하기로 정하고 마스터가 받아들인 행동만 행동으로 적는다. ' +
  '⑥ "※ 받아쓰기 끊김"으로 시작하는 줄은 기계가 남긴 안내다. 발언이나 사건으로 적지 말고, 그 구간에 빠진 말을 지어내지도 마라. ' +
  '⑦ 끝에 "(확정 전)"이 붙은 줄은 받아쓰기가 확정하지 못한 채 끊긴 말이라 잘못 들린 낱말이 섞였을 수 있다. 앞뒤 말과 맞을 때만 근거로 쓰고, 표시 자체는 요약에 옮기지 마라. ';

function keeperRules() {
  return R().hint + '가장 중요한 원칙: 마스터의 발언은 이야기의 정보 그 자체다. 마스터가 말한 묘사, NPC 대사, 장소·물건·단서 정보, 판정 요구와 그 결과는 ' +
    '문장을 다듬어 줄이더라도 내용은 하나도 빠뜨리지 말고 요약과 정리에 담아라. 플레이어 발언은 행동과 결정 위주로 줄여도 된다. ';
}
function correctionsText() {
  const c = confJson('corrections', []);
  return c.length ? c.map(x => '- ' + x.text).join('\n') : '(없음)';
}
// 캐릭터시트에 연결된 "플레이어 = 캐릭터" 짝
function charPairs() {
  try {
    return sheet(SH.CHAR).getDataRange().getValues().slice(1).map(r => { let c = {}; try { c = JSON.parse(decS(r[2]) || '{}'); } catch (e) {} return { player: String(decS(r[1]) || '').trim(), name: String(c.name || decS(r[0]) || '').trim() }; }).filter(x => x.player || x.name);
  } catch (e) { return []; }
}
// 카드의 이름(캐릭터 이름일 수도, 플레이어 이름일 수도)으로 실제로 말한 사람(플레이어 이름)을 찾는다
function pcPlayerOf(x) {
  x = String(x || '').trim(); if (!x) return '';
  const pairs = charPairs();
  if (pairs.some(p => p.player === x)) return x;
  const hit = pairs.find(p => p.name && (p.name === x || p.name.split(/\s+/)[0] === x || x.split(/\s+/)[0] === p.name.split(/\s+/)[0]));
  return hit && hit.player ? hit.player : x;
}
// 세션마다 플레이어별로 자동으로 탐사자 특징을 만든다: 이 세션에서 25줄 넘게 말하면 1번, 150줄을 넘기면 1번 더 (플레이어마다 세션당 최대 2번)
const PC_AUTO = [25, 150];
function autoPcQueue() {
  const s = sheet(SH.LINES), last = s.getLastRow();
  if (last < 2) return;
  const sess = String(getConf('session') || '1'), keeper = String(getConf('keeperName') || '').trim();
  const from = Math.max(2, last - 2000 + 1);
  const cnt = {};
  s.getRange(from, 3, last - from + 1, 3).getValues().forEach(r => {
    if (String(r[0]) !== sess) return;
    const nm = String(decS(r[1]) || '').trim(), t = String(decS(r[2]) || '').trim();
    if (!nm || nm === keeper || t.length < 4) return;
    cnt[nm] = (cnt[nm] || 0) + 1;
  });
  // 마스터가 누구인지 모르면 마스터 말을 탐사자로 착각할 수 있다: 캐릭터시트에 연결된 플레이어만, 그것도 없으면 건너뛴다
  const pl = charPairs().map(p => p.player).filter(Boolean);
  let names = Object.keys(cnt);
  if (pl.length && names.some(n => pl.indexOf(n) >= 0)) names = names.filter(n => pl.indexOf(n) >= 0);
  else if (!keeper) return;
  withLock(20000, () => {
    let st = confJson('pcAuto', null);
    if (!st || st.s !== sess) st = { s: sess, d: {} };
    let changed = false;
    names.sort((a, b) => cnt[b] - cnt[a]).slice(0, 8).forEach(nm => {
      const stage = PC_AUTO.filter(n => cnt[nm] >= n).length;
      if (stage > (st.d[nm] || 0)) { queueNotes({ pc: 1, player: nm }); st.d[nm] = stage; changed = true; }
    });
    if (changed) setJson('pcAuto', st);
  });
}
function pcNameOf(player) { const p = charPairs().find(x => x.player === player); return p && p.name ? p.name : ''; }
function charsText() {
  return sheet(SH.CHAR).getDataRange().getValues().slice(1)
    .map(r => { try { const c = JSON.parse(decS(r[2]) || '{}'); return (decS(r[1]) || '?') + ' = ' + (c.name || decS(r[0])); } catch (e) { return ''; } })
    .filter(Boolean).join('\n');
}
function summaryKeys() {
  const s = sheet(SH.SUM), last = s.getLastRow();
  const set = new Set();
  if (last >= 2) s.getRange(2, 6, last - 1, 1).getValues().forEach(r => { if (r[0]) set.add(String(r[0])); });
  return set;
}
// AI가 적은 근거 번호를 발언ID로 바꾼다 (초기화로 번호가 다시 1부터 시작해도 근거가 엇갈리지 않게)
function srcToUids(notes, idMap) {
  if (!notes) return notes;
  SECTIONS.forEach(sec => (notes[sec] || []).forEach(x => {
    if (!x || typeof x !== 'object') return;
    const arr = Array.isArray(x.src) ? x.src : (x.src != null ? [x.src] : []);
    x.src = arr.map(v => idMap[Number(String(v).replace(/[^0-9]/g, ''))]).filter(Boolean).slice(0, 5);
  }));
  return notes;
}

/* ───────────── 요약 ─────────────
 * 1) 짧게 잠그고 "지금 정리 중" 표시를 남긴 뒤 바로 푼다 → 정리하는 동안에도 받아쓰기는 계속 저장된다.
 * 2) 처리할 구간(번호 from~to)을 기억해 둔다 → 실패 후 다시 시도해도 같은 구간을 같은 구간키로 처리.
 * 3) 구간 안의 줄을 실제 세션 번호별로 나눠서 각각 요약한다.
 * 4) 저장할 때 다시 짧게 잠그고, 그 사이 초기화가 없었고 내 정리 표시가 그대로일 때만 저장한다.
 *    같은 구간키의 요약이 이미 있으면 다시 저장하지 않는다. */
/* ───────────── 요약대기: AI 결과를 먼저 보관하고 단계별로 반영 ─────────────
 * 한 행 = 한 구간키. [구간키, 요약 반영, 줄거리 반영, 정리 반영, AI 결과 JSON(여러 칸)]
 * 중간에 실패하면 다음 실행이 같은 AI 결과로 남은 단계만 마저 한다 → AI를 다시 부르지 않고, 중복도 없다. */
const STAGE_HEADER = ['구간키', '요약 반영', '줄거리 반영', '정리 반영', 'AI 결과 (나눠 저장)'];
function stageSheet() {
  const ss = SS();
  let s = ss.getSheetByName(SH.STAGE);
  if (!s) { s = ss.insertSheet(SH.STAGE); s.appendRow(STAGE_HEADER); }
  return s;
}
function stageFind(key) {
  const s = stageSheet(), last = s.getLastRow();
  if (last < 2) return null;
  const keys = s.getRange(2, 1, last - 1, 1).getValues();
  let first = null; const bad = [];
  for (let i = 0; i < keys.length; i++) if (String(keys[i][0]) === key) {
    const row = i + 2, w = Math.max(5, s.getLastColumn());
    const r = s.getRange(row, 1, 1, w).getValues()[0];
    let res = null;
    try { res = JSON.parse(fromCells(r.slice(4))); } catch (e) {}
    if (res && typeof res !== 'object') res = null;
    const on = x => String(x) === '1';
    const o = { row, sum: on(r[1]), story: on(r[2]), notes: on(r[3]), res };
    if (res) { o.bad = bad; return o; }                 // 같은 키의 깨진 줄은 건너뛰고 제대로 읽히는 줄을 쓴다
    bad.push(row); if (!first) first = o;
  }
  if (first) first.bad = bad;
  return first;
}
// 같은 키의 깨진 보관 줄(AI 결과를 읽을 수 없는 줄)을 모두 지운다 (아래 줄부터)
function stageDropBad(st) { if (!st || !st.bad) return; st.bad.slice().sort((a, b) => b - a).forEach(r => stageSheet().deleteRows(r, 1)); }
function stagePut(key, res) {
  const s = stageSheet(), parts = toCells(JSON.stringify(res));
  const row = s.getLastRow() + 1;
  s.getRange(row, 1, 1, 4 + parts.length).setNumberFormat('@').setValues([[key, '', '', ''].concat(parts)]);
}
function stageMark(row, col) { stageSheet().getRange(row, col).setValue('1'); }
function stageDeleteWindow(prefix) {
  const s = stageSheet(), last = s.getLastRow();
  if (last < 2) return;
  const keys = s.getRange(2, 1, last - 1, 1).getValues();
  for (let i = keys.length - 1; i >= 0; i--) if (String(keys[i][0]).indexOf(prefix) === 0) s.deleteRows(i + 2, 1);
}
function stageHasWindow(prefix) {
  const s = stageSheet(), last = s.getLastRow();
  if (last < 2) return false;
  return s.getRange(2, 1, last - 1, 1).getValues().some(r => String(r[0]).indexOf(prefix) === 0);
}

function processNow(manual, maxMs) {
  const job = acquireJob('summary', manual ? 15000 : 0);
  if (!job) {
    const j = liveJob();
    return { ok: false, busy: true, error: (j && j.kind === 'correct' ? 'AI 정정을 처리하는 중이에요.' : '이미 다른 정리가 진행 중이에요.') + ' 잠시 뒤 다시 확인해 주세요' };
  }
  _lockPatient = true;
  const t0 = Date.now(), budget = Math.min(manual ? 150000 : 200000, maxMs > 0 ? maxMs : Infinity);
  _prog = { job, l0: Math.max(0, totalLines() - Number(getConf('processedId') || 0)), lines: 0, nb: 55, ns: 38 };
  setProg(job, '대화를 읽을 준비 중', 2, 4);
  let lines = 0, segs = 0, more = false, err = null, stale = false, nDone = 0, nWarn = '';
  try {
    // ① 요약 (밀렸으면 시간이 허락하는 만큼 구간을 계속 이어서)
    while (true) {
      const r = processWindow(job, t0, budget);
      lines += r.lines; segs += r.segs; _prog.lines += r.lines;
      if (r.stale) { stale = true; break; }
      if (!r.more) break;
      if (Date.now() - t0 > budget) { more = true; break; }
    }
  } catch (e) { err = String(e && e.message || e); }
  // ② NPC·장소·단서 정리 (요약이 막혔어도 따로 진행. 여기서 실패해도 요약 결과에는 영향이 없다)
  if (!stale && Date.now() - t0 < budget) {
    try { autoPcQueue(); } catch (e) { Logger.log('탐사자 자동 정리 예약 실패: ' + e); }
    try {
      const nr = processNotesQueue(job, t0, budget);
      if (nr.stale) stale = true; else { nDone = nr.done; nWarn = nr.warn || ''; }
    } catch (e) { nWarn = '정리 처리 중 오류: ' + String(e && e.message || e).slice(0, 160); }
  }
  if (!err && !stale && (Date.now() - t0 < budget || (Date.now() - t0 < 270000 && storySplit(storyText()).tail.length > STORY_TAIL_MAX * 2))) {     // 줄거리가 많이 길면 요약 시간을 다 썼어도 줄인다 (6분 한도 안)
    try { setProg(job, '누적 줄거리를 다듬는 중', 94, 98); confLoad(true); compactStory(job); } catch (e) { Logger.log('줄거리 줄이기 실패: ' + e); }
  }
  releaseJob(job);
  _lockPatient = false; _prog = null;

  if (stale) return { ok: false, error: '정리하는 사이 기록이 초기화돼서 결과를 버렸어요' };
  confLoad(true);
  const left = Math.max(0, totalLines() - Number(getConf('processedId') || 0));
  const nLeft = notesQ().length;
  const progress = lines + nDone;
  if (err) {
    setStatus({ ok: false, error: err, left, nLeft });
    return { ok: false, error: '요약 실패: ' + err + (lines ? ' (그 전에 ' + lines + '줄은 정리됨)' : '') + ' · 다음 자동 정리 때 같은 구간부터 다시 시도해요', left, nLeft };
  }
  const msg = (lines ? lines + '줄을 ' + segs + '개 요약으로 정리했어요' + (more || left ? ' · 남은 ' + left + '줄은 이어서 정리해요' : '') : '새로 정리할 대화가 없어요')
    + (nDone ? ' · NPC·장소·단서 ' + nDone + '건 정리' : '') + (nLeft ? ' · 정리 대기 ' + nLeft + '건' : '');
  if (lines || nDone || manual || nWarn) setStatus(Object.assign({ ok: true, message: msg, left, nLeft }, nWarn ? { warn: nWarn } : {}));
  return { ok: true, message: msg, left, nLeft, progress, lines, more: more || left > 0 || nLeft > 0 };
}

function windowEnd(from, to) {
  const rows = readLines(from, to - from);
  let sum = 0, n = 0, end = from;
  for (; n < rows.length; n++) {
    // 한 구간에는 한 세션만 담는다: 세션이 섞이면 앞 세션 결과만 보관된 채 뒤 세션이 실패했을 때 구간을 줄일 수 없어 같은 곳에서 계속 막힌다
    if (n > 0 && rows.length && String(rows[n].session) !== String(rows[0].session)) break;
    sum += String(rows[n].text).length + String(rows[n].name).length + 12;
    if (sum > WINDOW_CHARS && n >= 8) break;
    end = rows[n].last || rows[n].id;                              // 나뉜 긴 말은 마지막 조각까지 한 구간에
  }
  return Math.max(end, from + 1);
}

/* 요약이 같은 구간에서 계속 실패하고 더 줄일 수도 없을 때 (예: 한 발언만 남았는데 AI가 계속 실패).
 * 마스터 탭에 그 구간 원문을 보여 주고, '다시 시도' 또는 '원문만 남기고 넘어가기'를 고르게 한다. 원문(대화 탭)은 어느 쪽이든 그대로 남는다. */
const STUCK_FAILS = 3;
// 처리 번호(processedId)보다 뒤에 있지만 이미 요약한 발언 번호 (보통 비어 있다)
// 저장 모양: 3,000개까지는 번호 배열(예전 판도 읽는다). 그보다 많으면 번호를 버리지 않고 이어진 번호를 [처음,끝] 쌍으로 묶어 적는다
function sumDoneSet() {
  const a = confJson('sumDone', []), s = new Set();
  (Array.isArray(a) ? a : []).forEach(x => { if (Array.isArray(x)) { for (let i = Number(x[0]); i <= Number(x[1]); i++) s.add(i); } else if (isFinite(Number(x))) s.add(Number(x)); });
  return s;
}
function sumDonePut(set) {
  const a = Array.from(set).sort((x, y) => x - y);
  if (a.length <= 3000) { setJson('sumDone', a.length ? a : null); return; }
  const r = []; a.forEach(i => { const l = r[r.length - 1]; if (l && i === l[1] + 1) l[1] = i; else r.push([i, i]); });
  const j = JSON.stringify(r);
  if (j.length > 45000) throw new Error('이미 요약한 번호가 너무 많아 기억하지 못했어요 (' + a.length + '개). 번호를 버리지 않고 여기서 멈춰요');     // 한 칸 한도(5만 자). 조용히 잘라 내면 같은 말을 두 번 요약하게 된다
  setConf('sumDone', j);
}
function sumDoneAdd(ids) { if (!ids.length) return; const s = sumDoneSet(); ids.forEach(i => s.add(Number(i))); sumDonePut(s); }
function sumDonePrune(upTo) { const s = sumDoneSet(); if (!s.size) return; sumDonePut(new Set(Array.from(s).filter(i => i > upTo))); }
function stuckInfo() {
  const p = confJson('pending', null);
  if (!p || !(p.stuck || (p.fails || 0) >= STUCK_FAILS)) return null;
  const lines = readLines(p.from, Math.min(p.to - p.from, 5)).map(l => ({ id: l.id, session: l.session, name: l.name, text: String(l.text).slice(0, 300), len: String(l.text).length }));
  return { from: p.from, to: p.to, fails: p.fails || 0, error: String(p.lastError || '').slice(0, 200), lines, more: p.to - p.from > lines.length };
}
function pendingRetry() {
  withLock(20000, () => { const p = confJson('pending', null); if (p) { p.fails = 0; delete p.stuck; setJson('pending', p); } });
  return processNow(true);
}
function pendingSkip(from) {
  const r = withLock(30000, () => {
    const p = confJson('pending', null);
    if (!p || p.from !== Number(from) || Number(getConf('processedId') || 0) !== p.from) return { ok: false, error: '그 사이 정리 상태가 바뀌었어요. 새로 고침 뒤 다시 확인해 주세요' };
    if (liveJob()) return { ok: false, error: '지금 다른 정리가 돌고 있어요. 잠시 뒤 다시 눌러 주세요' };
    const rv = getConf('resetVer') || '0', prefix = p.pfx || (rv + ':' + p.from + '-' + p.to + ':');
    const cov = sumDoneSet();
    const rows = readLines(p.from, p.to - p.from).filter(l => String(l.text).trim() && !cov.has(l.id));
    const bySess = {}; rows.forEach(l => { (bySess[l.session] = bySess[l.session] || []).push(l); });
    const have = summaryKeys(), ms = sheet(SH.SUM);
    Object.keys(bySess).sort((a, b) => Number(a) - Number(b)).forEach(sess => {
      const g = bySess[sess], k = prefix + 's' + sess;
      if (have.has(k)) return;
      const text = '- (AI가 이 부분을 요약하지 못해 원문만 남겼어요: #' + g[0].id + (g.length > 1 ? '~#' + (g[g.length - 1].last || g[g.length - 1].id) : '') + ' ' + g.length + '줄)';
      ms.getRange(ms.getLastRow() + 1, 1, 1, 6).setNumberFormat('@').setValues([[String(sess), g[0].time, g[g.length - 1].time, enc(text), now(), k]]);
      queueNotes({ k, s: String(sess), f: p.from, t: p.to });      // 단서 정리는 따로 한 번 더 해 본다 (실패하면 실패 목록에 남는다)
    });
    setConf('processedId', String(p.to)); setJson('pending', null); sumDonePrune(p.to);
    stageDeleteWindow(prefix); bump('sumVer');
    return { ok: true, message: '#' + (p.from + 1) + '~#' + p.to + ' 구간은 원문만 남기고 넘어갔어요. 대화 기록은 그대로예요' };
  });
  return r;
}
function processWindow(job, t0, budget) {
  // 구간 정하기 (짧게 잠금)
  const win = withLock(20000, () => {
    if (!jobAlive(job)) return { stale: true };
    const processed = Number(getConf('processedId') || 0), total = totalLines();
    if (processed > total) { setConf('processedId', '0'); setJson('pending', null); return { empty: true }; }
    let p = confJson('pending', null);
    if (!p || p.rv !== job.rv || p.from !== processed || p.to <= processed || p.to > total) {
      if (total <= processed) { setJson('pending', null); return { empty: true }; }
      // 최근에 구간을 줄여서야 풀렸으면(AI 답이 자꾸 잘림) 그 크기의 두 배부터 시작한다. 잘 되면 다시 늘어난다
      const cap = Math.max(1, Math.min(WINDOW_LINES, Number(getConf('winCap') || 0) * 2 || WINDOW_LINES));
      p = { from: processed, to: windowEnd(processed, Math.min(total, processed + cap)), rv: job.rv, fails: 0, done: [] };
      setJson('pending', p);
    }
    if (p.to - p.from > WINDOW_LINES && !p.pfx && !stageHasWindow(job.rv + ':' + p.from + '-' + p.to + ':')) { p.to = windowEnd(p.from, p.from + WINDOW_LINES); p.fails = 0; setJson('pending', p); }
    return { p, total };
  });
  if (win.stale) return { stale: true, lines: 0, segs: 0 };
  if (win.empty) return { lines: 0, segs: 0, more: false };
  const p = win.p;

  // 이미 앞 구간에서 요약한 줄(구간 끝을 당길 때 그 뒤에 있던 끝난 세션의 줄)은 다시 넣지 않는다: 발언마다 요약은 정확히 한 번
  const covered = sumDoneSet();
  const rows = readLines(p.from, p.to - p.from).filter(l => !covered.has(l.id));
  const idMap = {}; rows.forEach(l => { idMap[l.id] = l.uid || ('id:' + job.rv + ':' + l.id); });
  const groups = {}, order = [];
  rows.forEach(l => { if (!String(l.text).trim()) return; if (!groups[l.session]) { groups[l.session] = []; order.push(l.session); } groups[l.session].push(l); });
  order.sort((a, b) => Number(a) - Number(b));
  const existing = summaryKeys();
  // 보관 이름(prefix)은 구간을 처음 정할 때의 것을 계속 쓴다: 아래에서 구간 끝을 당겨도 이미 보관한 AI 결과를 그대로 찾게
  const prefix = p.pfx || (job.rv + ':' + p.from + '-' + p.to + ':');
  let segs = 0, halved = false, curSess = null;

  try {
    for (let gi = 0; gi < order.length; gi++) {
      const sess = order[gi]; curSess = sess;
      const segKey = prefix + 's' + sess;
      let st = stageFind(segKey), fresh = null;
      if (!st && existing.has(segKey)) continue;                 // 예전 버전에서 이미 끝낸 구간
      if (st && st.sum && st.story && st.notes) continue;        // 세 단계 모두 반영됨
      if (!st || !st.res) {
        // AI 결과가 아직 없을 때만 AI를 부른다
        if (segs > 0 && Date.now() - t0 > budget) return { lines: 0, segs, more: true };
        const g = groups[sess].slice().sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.id - b.id));
        setProg(job, '회의록 요약 중', pSum(0), pSum(g.length), '대화 ' + g.length + '줄을 읽고 요약해요');
        const res = summarizeGroup(g, sess);
        const keep = { summary: res.summary || '- (잡담 위주, 진행 없음)', storyAdd: res.storyAdd || '', notes: null,
                       session: sess, from: g[0].time, to: g[g.length - 1].time };
        const put = withLock(30000, () => {
          if (!jobAlive(job) || Number(getConf('processedId') || 0) !== p.from) return 'stale';
          const cur = stageFind(segKey);
          if (cur && cur.res) return 'ok';                        // 그 사이 다른 실행이 보관함
          stageDropBad(cur);                                      // 깨진 보관분은 모두 지우고 다시
          stagePut(segKey, keep);
          return 'ok';
        });
        if (put === 'stale') return { stale: true, lines: 0, segs };
        fresh = keep;
      }
      // 보관된 AI 결과를 단계별로 반영 (각 단계 끝에 표시 → 실패하면 다음 실행이 남은 단계부터)
      const applied = withLock(30000, () => {
        if (!jobAlive(job) || Number(getConf('processedId') || 0) !== p.from) return 'stale';
        let cur = stageFind(segKey);
        if ((!cur || !cur.res) && fresh) {                        // 보관본을 다시 못 읽었지만 방금 받은 AI 답이 있다: 한 번 더 보관하고, 그래도 안 되면 그대로 반영
          stageDropBad(cur); stagePut(segKey, fresh); cur = stageFind(segKey);
          if (!cur || !cur.res) { Logger.log('요약대기 보관본을 읽지 못해 메모리의 결과로 바로 반영: ' + segKey); cur = { row: 0, sum: false, story: false, notes: false, res: fresh }; }
        }
        if (!cur || !cur.res) throw new Error('보관된 AI 결과를 찾지 못했어요 (다음 정리 때 이 구간을 다시 요약해요)');
        const r = cur.res;
        const mark = (c) => { if (cur.row) stageMark(cur.row, c); };
        if (!cur.sum) {
          if (!summaryKeys().has(segKey)) {
            const ms = sheet(SH.SUM);
            ms.getRange(ms.getLastRow() + 1, 1, 1, 6).setNumberFormat('@').setValues([[String(r.session), r.from, r.to, enc(String(r.summary)), now(), segKey]]);
          }
          mark(2);
        }
        if (!cur.story) {
          storyApply(segKey, r);          // 줄거리 내용과 "이 구간은 반영함" 표시를 한 칸에 한 번에 쓴다
          mark(3);
        }
        if (!cur.notes) {
          if (r.notes) mergeWriteNotes(r.notes);                       // 예전 버전이 보관해 둔 결과
          else queueNotes({ k: segKey, s: String(r.session), f: p.from, t: p.oto || p.to });   // NPC·장소·단서 정리는 따로(요약을 막지 않게)
          mark(4);
        }
        bump('sumVer');
        return 'ok';
      });
      if (applied === 'stale') return { stale: true, lines: 0, segs };
      segs++;
      setProg(job, '요약을 저장했어요', pSum(0), pSum(0));
    }
  } catch (e) {
    // 같은 구간에서 두 번 넘게 실패하고 아직 보관된 AI 결과가 없으면 구간을 반으로 줄여 본다 (AI 답 잘림 대비)
    try {
      withLock(20000, () => {
        const pp = confJson('pending', null);
        if (!pp || pp.from !== p.from || pp.to !== p.to) return;
        pp.fails = (pp.fails || 0) + 1; pp.lastError = String(e && e.message || e).slice(0, 300);
        const cut = e && (e.kind === 'truncated' || e.kind === 'parse');     // 답이 길어 끊김: 기다리지 않고 바로 반으로 줄인다
        const gi = order.indexOf(curSess);
        if ((cut || pp.fails >= 2) && !stageHasWindow(prefix) && pp.to - pp.from > 1) {
          const lines = rows.filter(l => String(l.text).trim());
          const half = pp.from + Math.floor((pp.to - pp.from) / 2);
          // 반으로 자를 때 나뉜 긴 말 중간에서 자르지 않는다
          const cutAt = lines.reduce((b, l) => (l.id <= half && (l.last || l.id) > b ? (l.last || l.id) : b), pp.from);
          pp.to = cutAt > pp.from ? cutAt : (lines[0] ? (lines[0].last || lines[0].id) : pp.from + 1);
          if (pp.to >= p.to) pp.to = p.to;          // 한 줄(긴 말 하나)뿐이라 더 줄일 수 없음
          else { pp.fails = 0; pp.cut = 1; halved = true; }
        } else if (pp.fails >= 2 && gi > 0 && groups[curSess] && groups[curSess].length) {
          // 예전 판이 두 세션을 한 구간에 묶었고 앞 세션만 보관된 채 뒤 세션이 실패하는 경우:
          // 구간 끝을 실패한 세션의 첫 줄 앞으로 당겨 끝난 세션을 먼저 마무리한다 (보관 이름은 그대로). 뒤 세션은 다음 구간에서 따로(반으로 줄이기 가능)
          const first = groups[curSess].reduce((m, l) => Math.min(m, l.id), Infinity);
          if (first - 1 > pp.from) {
            // 끝난 세션(앞 세션들)의 줄 중 당긴 끝 뒤에 있는 것은 이미 요약에 들어갔다 → 발언 번호로 기억해서 다음 구간에서 빼고
            const done = []; order.slice(0, gi).forEach(ss => (groups[ss] || []).forEach(l => { if (l.id > first - 1) done.push(l.id); }));
            sumDoneAdd(done);
            pp.oto = pp.oto || pp.to; pp.pfx = prefix; pp.to = first - 1; pp.fails = 0; halved = true;
          }
        }
        if (!halved && pp.fails >= STUCK_FAILS) pp.stuck = 1;                  // 더 줄일 수 없는데 계속 실패: 마스터 탭에 원문과 함께 보여 주고 고르게 한다
        setJson('pending', pp);
      });
    } catch (e2) {}
    if (halved) return { lines: 0, segs, more: true };      // 같은 실행 안에서 줄인 구간으로 바로 다시
    throw e;
  }

  // 구간 전체를 마쳤을 때만 처리 번호를 넘긴다
  const fin = withLock(20000, () => {
    if (!jobAlive(job) || Number(getConf('processedId') || 0) !== p.from) return false;
    // 이 구간의 모든 묶음이 세 단계까지 반영됐는지 마지막으로 확인
    for (let gi = 0; gi < order.length; gi++) {
      const k = prefix + 's' + order[gi], st = stageFind(k);
      if (st && st.res ? !(st.sum && st.story && st.notes) : !summaryKeys().has(k)) return 'incomplete';     // 보관본을 못 읽는 줄이면 요약이 실제로 저장됐는지로 판단
    }
    setConf('processedId', String(p.to)); setJson('pending', null); sumDonePrune(p.to);
    const cap = Number(getConf('winCap') || 0);
    if (p.cut) setConf('winCap', String(p.to - p.from));                     // 줄여서 풀린 크기를 기억
    else if (cap) setConf('winCap', cap * 2 >= WINDOW_LINES ? '' : String(cap * 2));
    stageDeleteWindow(prefix);
    return true;
  });
  if (fin === 'incomplete') throw new Error('구간 반영이 끝나지 않았어요 (다음 정리 때 이어서)');
  if (!fin) return { stale: true, lines: 0, segs };
  return { lines: p.to - p.from, segs, more: p.to < totalLines() };
}
