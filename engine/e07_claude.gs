/* TRPG Archive 엔진 · Claude 호출
 * 엔진은 Code.gs(키·설정·공통) + engine/e01~e13 파일로 나뉘어 있다 (12-02, 예전 Code.gs 한 파일을 나눈 것).
 * 앱 스크립트에서는 모든 파일이 같은 전역 공간을 쓰고 Code.gs → e01 → … → e13 순서로 읽힌다. 순서를 바꾸지 말 것. */
/* ───────────── Claude 호출 ───────────── */
/* AI 호출. 실패하면 종류(kind)를 붙여서 던진다 → 다시 시도할지, 양을 줄일지, 키를 확인할지 판단할 수 있게.
 *  fetch: 연결 실패·응답 지연 (Apps Script가 바깥 요청을 기다리는 시간에는 한도가 있다. 정확한 값은 공식 문서에 없다)
 *  truncated: 답이 max_tokens를 넘어 잘림 / parse: 답이 JSON이 아님 / rate: 호출 제한(429) / server: Claude 쪽 일시 오류(5xx)
 *  auth: 키·권한 문제(401·403) / bad: 요청이 거부됨(400·413 등)
 * 답이 길어질수록 지연·잘림이 늘어나므로 호출마다 max_tokens를 작게 잡는다. */
function aiErr(kind, msg) { const e = new Error(msg); e.kind = kind; return e; }
/* 프롬프트 캐싱: 지시문(system)은 늘 캐시 표시를 붙인다. content를 [바뀌지 않는 앞부분, 매번 바뀌는 뒷부분] 배열로 주면
 * 앞부분까지 캐시한다. 같은 앞부분으로 5분 안에 다시 부르면 그 부분 입력비가 크게 줄어든다 (짧으면 저절로 캐시되지 않을 뿐 오류는 없다). */
function cacheBlocks(parts) {
  const b = parts.filter(x => x != null && String(x) !== '').map(x => ({ type: 'text', text: String(x) }));
  if (b.length) b[b.length - 1].cache_control = { type: 'ephemeral' };
  return b;
}
function aiBody(model, maxTokens, sys, msg, effort) {
  const b = { model, max_tokens: maxTokens || 4000, system: sys.length ? sys : undefined, messages: [{ role: 'user', content: msg }] };
  if (effort && AI_EFFORT && aiFeature().indexOf('마스터') !== 0) b.output_config = { effort: AI_EFFORT };      // 마스터 도구(시나리오 정리·NPC 대사 등)는 기본값 그대로
  return b;
}
function claude(system, content, maxTokens, model) {
  let r; model = model || MODEL;
  const sys = cacheBlocks([system]);
  let msg;
  if (Array.isArray(content) && content.length && typeof content[0] === 'string') {      // 글자 배열만 [앞부분, 뒷부분]으로 본다 (이미지 블록 배열은 그대로 보낸다)
    const head = cacheBlocks([content[0]]), tail = content.slice(1).filter(x => x != null && String(x) !== '').map(x => ({ type: 'text', text: String(x) }));
    msg = tail.length ? head.concat(tail) : head;
  } else msg = content;
  try {
    r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post', contentType: 'application/json',
      headers: { 'x-api-key': CLAUDE_KEY, 'anthropic-version': '2023-06-01' },
      payload: JSON.stringify(aiBody(model, maxTokens, sys, msg, true)),
      muteHttpExceptions: true
    });
    // 생각 양 설정을 이 모델이 받지 않으면 (400) 설정 없이 한 번 더 보낸다
    if (r.getResponseCode() === 400 && AI_EFFORT && /effort|output_config/i.test(r.getContentText())) {
      r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
        method: 'post', contentType: 'application/json',
        headers: { 'x-api-key': CLAUDE_KEY, 'anthropic-version': '2023-06-01' },
        payload: JSON.stringify(aiBody(model, maxTokens, sys, msg, false)),
        muteHttpExceptions: true
      });
    }
  } catch (e) {
    throw aiErr('fetch', 'AI 서버 응답을 받지 못했어요 (연결이 끊겼거나 응답이 너무 늦었어요). 잠시 뒤 다시 시도하고, 되풀이되면 한 번에 보내는 양을 줄여 주세요 · ' + String(e && e.message || e).slice(0, 120));
  }
  const code = r.getResponseCode();
  if (code !== 200) {
    const body = r.getContentText().slice(0, 200);
    if (code === 401 || code === 403) throw aiErr('auth', 'Claude API 키가 맞지 않거나 권한이 없어요 (' + code + '). Code.gs 맨 위의 키를 확인해 주세요');
    if (code === 429) throw aiErr('rate', 'Claude 호출 제한에 걸렸어요 (429). 1~2분 뒤 다시 시도해 주세요');
    if (code >= 500) throw aiErr('server', 'Claude 서버가 일시적으로 응답하지 못했어요 (' + code + '). 잠시 뒤 다시 시도해 주세요');
    throw aiErr('bad', 'Claude가 요청을 받지 않았어요 (' + code + '). 보낸 내용이 너무 길거나 형식이 맞지 않을 수 있어요 · ' + body);
  }
  const j = JSON.parse(r.getContentText());
  logTokens(model, j.usage, j.stop_reason);
  try { if (j.usage) credSpend(costUsd(model, j.usage)); } catch (e) {}
  if (j.stop_reason === 'max_tokens') throw aiErr('truncated', 'AI 답이 정해 둔 길이를 넘어 중간에 끊겼어요. 한 번에 보내는 양(구간·조각)을 줄이면 해결돼요');
  return j.content.filter(c => c.type === 'text').map(c => c.text).join('');
}
/* ── 토큰 기록: 호출마다 어느 기능이 얼마를 썼는지 '토큰기록' 시트에 한 줄 (실패해도 본 작업에는 영향 없음) */
const AI_FEATURES = [
  ['summarizeGroup', '요약'], ['extractNotes', 'NPC·장소·단서 정리'], ['refineItem', 'AI에게 다시 맡기기'], ['buildPc', '특징 만들기'],
  ['compactStory', '줄거리 다듬기'], ['correct', 'AI 정정'], ['cardFor', '캐릭터시트 읽기'], ['addImage', '이미지 분석'],
  ['kOcr', '마스터: 자료 글자 읽기'], ['kDigestStep', '마스터: 시나리오 정리'], ['kTruthPolish', '마스터: 진상 다듬기'], ['kNpc', '마스터: NPC 대사'],
  ['kRoll', '마스터: 판정 도움'], ['kBoard', '마스터: 단서 보드'], ['kRecap', '마스터: 지난 회차'], ['kAwardsCompare', '마스터: 시상 비교'],
  ['kAwards', '마스터: 시상'], ['kFeedback', '마스터: 피드백'], ['selfTestAi', '연결 확인'], ['nextSteps', '다음 할 일'], ['myRecord', '세션 기록(내 스타일)']
];
function aiFeature() {
  const st = String((new Error()).stack || '');
  let best = null, at = 1e9;
  AI_FEATURES.forEach(([fn, lb]) => { const m = st.search(new RegExp('\\b' + fn + '\\b')); if (m >= 0 && m < at) { at = m; best = lb; } });
  return best || '기타';
}
function logTokens(model, u, stop) {
  try {
    if (!u) return;
    const ss = SS();
    let sh = ss.getSheetByName(SH.TOK);
    if (!sh) sh = ss.insertSheet(SH.TOK);
    if (sh.getLastRow() === 0) { sh.getRange(1, 1, 1, 7).setValues([['시각', '세션', '기능', '모델', '입력 토큰', '출력 토큰', '비고']]); try { sh.setFrozenRows(1); } catch (e) {} }
    if (sh.getMaxColumns() < 9 || !sh.getRange(1, 8).getValue()) { if (sh.getMaxColumns() < 9) sh.insertColumnsAfter(sh.getMaxColumns(), 9 - sh.getMaxColumns()); sh.getRange(1, 8, 1, 2).setValues([['캐시 읽기', '캐시 쓰기']]); }
    // 입력 토큰 = 캐시 없이 읽은 양 + 캐시에 새로 쓴 양 (둘 다 제값 이상을 낸다). 캐시 읽기는 입력값의 약 1/10~1/20
    const cw = Number(u.cache_creation_input_tokens || 0), cr = Number(u.cache_read_input_tokens || 0);
    sh.appendRow([now(), String(getConf('session') || ''), aiFeature(), String(model).replace('claude-', ''), Number(u.input_tokens || 0) + cw, Number(u.output_tokens || 0), stop === 'max_tokens' ? '길이 초과로 끊김' : '', cr, cw]);
    if (sh.getLastRow() > 6000) sh.deleteRows(2, 1000);               // 아주 오래된 기록은 지운다
  } catch (e) {}
}
/* ── 남은 잔액 (로비 화면 위젯, 마스터만) ──
 * 딥그램: 잔액 API(/v1/projects/{id}/balances)로 실제 잔액을 읽는다 (10분 캐시).
 * 클로드: 일반 API 키로는 잔액을 읽을 수 없어서, 마스터가 콘솔(Billing)에서 본 잔액을 한 번 적으면
 *   그 뒤 이 프로그램이 부른 만큼(토큰 × 단가)을 빼서 보여 준다. 다른 곳에서 같은 키를 쓰면 그만큼 어긋나니 가끔 다시 적는다.
 * 라이브러리 방식이면 스크립트 속성·캐시가 엔진 하나라서 모든 방의 사용량이 한곳에 모인다. */
const PRICE = {                          // 100만 토큰당 달러: [입력, 출력, 캐시 읽기]. 캐시 쓰기는 입력의 1.25배
  'claude-sonnet-5-5': [2, 10, 0.10],
  'claude-haiku-5-5':  [0.10, 0.50, 0.01],   // 입력 10만 토큰 이하. 넘으면 아래에서 [0.5, 2.5, 0.05]
  'claude-opus-5-5':   [10, 50, 0.50]
};
function costUsd(model, u) {
  const m = String(model || '');
  const inp = Number(u.input_tokens || 0), out = Number(u.output_tokens || 0);
  const cw = Number(u.cache_creation_input_tokens || 0), cr = Number(u.cache_read_input_tokens || 0);
  let p = PRICE[m] || (/haiku/.test(m) ? PRICE['claude-haiku-5-5'] : /opus/.test(m) ? PRICE['claude-opus-5-5'] : PRICE['claude-sonnet-5-5']);
  if (/haiku-5-5/.test(m) && inp + cw + cr > 100000) p = [0.5, 2.5, 0.05];
  return (inp * p[0] + cw * p[0] * 1.25 + cr * p[2] + out * p[1]) / 1e6;
}
function credGet() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('credits') || '{}') || {}; } catch (e) { return {}; } }
function credEdit(fn) {
  const write = () => { const c = credGet(); fn(c); PropertiesService.getScriptProperties().setProperty('credits', JSON.stringify(c)); return c; };
  if (_lockDepth > 0) return write();                         // 이미 같은 스크립트 잠금 안: 그대로 쓴다 (잠금을 풀어 버리지 않게)
  const l = LockService.getScriptLock(); let got = false;
  try { got = l.tryLock(10000); } catch (e) {}
  if (!got) { Logger.log('잔액 기록: 잠금을 못 잡아 이번 사용액 기록을 건너뜀 (다른 기록을 덮어쓰지 않으려고)'); return credGet(); }
  try { return write(); } finally { try { l.releaseLock(); } catch (e) {} }
}
function credSpend(usd) { if (usd > 0) credEdit(c => { c.spent = (Number(c.spent) || 0) + usd; }); }
function credits(force) {
  const c = credGet(), spent = Number(c.spent) || 0;
  const o = { ok: true };
  if (c.base != null && c.base !== '') {
    const base = Number(c.base) || 0;
    o.claude = { ok: true, left: Math.max(0, base - spent), base, top: Number(c.top) || base, spent, at: c.at || '' };
  } else o.claude = { ok: false, unset: true, spent };
  o.deepgram = dgBalance(force);
  return o;
}
// 로비 맨 위 배터리용: 누구나 보는 화면이라 금액은 빼고 퍼센트만 (모르면 null)
function credPct() {
  const pct = d => d && d.ok && d.top > 0 ? Math.max(0, Math.min(100, Math.round(d.left / d.top * 100))) : null;
  try { const c = credits(false); return { c: pct(c.claude), d: pct(c.deepgram) }; } catch (e) { return { c: null, d: null }; }
}
function creditsSet(b) {
  const num = v => (v === '' || v == null) ? null : Number(String(v).replace(/[$,\s]/g, ''));
  const bal = num(b.claude), top = num(b.claudeTop), dgTop = num(b.dgTop);
  for (const v of [bal, top, dgTop]) if (v != null && !(v >= 0 && v < 1e6)) return { ok: false, error: '금액은 0 이상의 숫자로 적어 주세요' };
  credEdit(c => {
    if (bal != null) { c.base = bal; c.spent = 0; c.at = now(); c.top = top != null && top >= bal ? top : bal; }
    else if (top != null) c.top = top;
    if (b.dgTop !== undefined) c.dgTop = dgTop;            // 비우면 자동(본 적 있는 가장 큰 잔액)
  });
  try { CacheService.getScriptCache().remove('dgBal'); } catch (e) {}
  return credits(true);
}
function dgBalance(force) {
  const cache = CacheService.getScriptCache();
  if (!force) { try { const v = cache.get('dgBal'); if (v) return JSON.parse(v); } catch (e) {} }
  let o;
  try {
    if (!DEEPGRAM_KEY || /여기에/.test(DEEPGRAM_KEY)) throw new Error('엔진 Code.gs에 딥그램 키가 없어요');
    const h = { headers: { Authorization: 'Token ' + DEEPGRAM_KEY }, muteHttpExceptions: true };
    const r1 = UrlFetchApp.fetch('https://api.deepgram.com/v1/projects', h);
    if (r1.getResponseCode() !== 200) throw new Error('딥그램이 키를 받지 않았어요 (' + r1.getResponseCode() + ')');
    const ps = JSON.parse(r1.getContentText()).projects || [];
    let amt = 0, units = 'usd', n = 0, code = 0;
    ps.forEach(p => {
      const r = UrlFetchApp.fetch('https://api.deepgram.com/v1/projects/' + encodeURIComponent(p.project_id) + '/balances', h);
      if (r.getResponseCode() !== 200) { code = r.getResponseCode(); return; }
      (JSON.parse(r.getContentText()).balances || []).forEach(x => { amt += Number(x.amount) || 0; units = x.units || units; n++; });
    });
    if (!n && code) throw new Error(code === 403 ? '이 딥그램 키는 잔액을 볼 권한이 없어요. 딥그램 콘솔에서 권한이 Owner나 Admin인 키를 만들어 엔진 Code.gs에 넣어 주세요' : '딥그램 잔액을 읽지 못했어요 (' + code + ')');
    if (!n) throw new Error('딥그램 프로젝트에 잔액 정보가 없어요');
    const c = credEdit(cc => { if (!(Number(cc.dgMax) >= amt)) cc.dgMax = amt; });
    const top = Number(c.dgTop) > 0 ? Number(c.dgTop) : Number(c.dgMax) || amt;
    o = { ok: true, left: amt, units: String(units).toLowerCase(), top: Math.max(top, amt), auto: !(Number(c.dgTop) > 0) };
  } catch (e) { o = { ok: false, error: String(e && e.message || e).slice(0, 200) }; }
  try { cache.put('dgBal', JSON.stringify(o), o.ok ? 600 : 60); } catch (e) {}
  return o;
}
// 마스터 탭: 기능별 사용량 (이번 세션 / 최근 24시간)
function tokenUsage() {
  const sh = SS().getSheetByName(SH.TOK);
  const out = { session: String(getConf('session') || ''), rows: 0, byS: [], byD: [], tot: { s: [0, 0, 0, 0], d: [0, 0, 0, 0] } };
  if (!sh || sh.getLastRow() < 2) return out;
  const nc = Math.min(8, sh.getLastColumn());
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, nc).getValues();
  const since = Date.now() - 24 * 3600 * 1000;
  const agg = {}, aggD = {};
  rows.forEach(r => {
    const t = new Date(String(r[0]).replace(' ', 'T')).getTime();
    const cr = Number(r[7]) || 0;
    const add = (o, tt) => { const k = String(r[2]) + ' · ' + String(r[3]); o[k] = o[k] || [0, 0, 0, 0]; o[k][0]++; o[k][1] += Number(r[4]) || 0; o[k][2] += Number(r[5]) || 0; o[k][3] += cr; tt[0]++; tt[1] += Number(r[4]) || 0; tt[2] += Number(r[5]) || 0; tt[3] += cr; };
    if (String(r[1]) === out.session) add(agg, out.tot.s);
    if (!isNaN(t) && t >= since) add(aggD, out.tot.d);
  });
  const list = o => Object.keys(o).map(k => ({ k, n: o[k][0], i: o[k][1], o: o[k][2], c: o[k][3] })).sort((a, b) => (b.i + b.o * 5 + b.c / 10) - (a.i + a.o * 5 + a.c / 10));
  out.byS = list(agg); out.byD = list(aggD); out.rows = rows.length;
  return out;
}
/* 공개 기록용 AI 작업(요약·정정·이미지 분석·캐릭터 읽기)은 이 안에서만 돌린다.
 * 이 안에서는 마스터 자료를 읽는 함수가 모두 오류를 내므로, 실수로라도 비밀이 요약에 섞일 수 없다. */
let _publicAi = 0;
function publicAi(fn) { _publicAi++; try { return fn(); } finally { _publicAi--; } }
function keeperOnly(what) { if (_publicAi) throw new Error('공개 기록용 AI 작업에서는 마스터 자료(' + what + ')를 읽을 수 없어요'); }
function parseJson(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b < a) throw aiErr('parse', 'AI 답이 약속한 형식(JSON)이 아니에요. 다시 시도해 주세요');
  try { return JSON.parse(text.slice(a, b + 1)); } catch (e) { throw aiErr('parse', 'AI 답의 형식이 깨져 있어요. 다시 시도해 주세요'); }
}
