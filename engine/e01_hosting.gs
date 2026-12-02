/* TRPG Archive 엔진 · 엔진 하나로 여러 방(호스팅) · AI 작업 표시
 * 엔진은 Code.gs(키·설정·공통) + engine/e01~e13 파일로 나뉘어 있다 (12-02, 예전 Code.gs 한 파일을 나눈 것).
 * 앱 스크립트에서는 모든 파일이 같은 전역 공간을 쓰고 Code.gs → e01 → … → e13 순서로 읽힌다. 순서를 바꾸지 말 것. */
/* ───────────── 엔진 하나로 여러 방 (호스팅 방식) ─────────────
 * 예전 방식: 방 시트마다 Room.gs를 붙여 웹 앱으로 배포하고, Room.gs가 이 엔진을 라이브러리로 부른다. (그대로 계속 동작)
 * 새 방식: 이 엔진 프로젝트 자체를 웹 앱으로 배포하고, 주소 끝에 ?room=시트ID 를 붙여 방을 고른다.
 *   - 엔진 스크립트 속성 hostedRooms(시트 ID 목록)에 있는 방만 열 수 있다. 목록은 hostRoom()이 채운다.
 *   - 방 시트에 붙은 코드(라이브러리)로 온 요청은 room 값을 보지 않는다: 언제나 그 시트 자신이다.
 *   - 자동 요약은 엔진의 tickAll 트리거 하나가 등록된 방을 돌아가며 한다. 새 방을 만들어도 배포가 필요 없다. */
let _room = null, _hosted = false;
function SS() { return _room || SpreadsheetApp.getActive(); }
function roomReset() { _conf = null; _ssId = null; _prog = null; _pwLocked = false; _publicAi = 0; Object.keys(_ensured).forEach(k => { delete _ensured[k]; }); }
function engineProps() { return PropertiesService.getScriptProperties(); }
function hostedIds() { try { const a = JSON.parse(engineProps().getProperty('hostedRooms') || '[]'); return Array.isArray(a) ? a.map(String) : []; } catch (e) { return []; } }
function sheetIdOf(v) { const m = String(v || '').match(/[-\w]{25,}/); return m ? m[0] : ''; }
function roomUse(id) {
  id = sheetIdOf(id);
  if (!id || hostedIds().indexOf(id) < 0) return false;
  const ss = SpreadsheetApp.openById(id);
  roomReset(); _room = ss; _hosted = true;
  return true;
}
function engineUrl() { return String(engineProps().getProperty('engineUrl') || ''); }
function hostedUrl(id) { const u = engineUrl(); return u ? u + '?room=' + id : ''; }
// 웹 요청이 들어오면 먼저 방을 정한다. 문제가 있으면 돌려줄 답, 없으면 null
function hostGate(room) {
  if (SpreadsheetApp.getActive()) { if (_room) roomReset(); _room = null; _hosted = false; return null; }     // 방 시트에 붙은 코드로 온 요청: room 값은 쓰지 않는다
  try {
    const u = ScriptApp.getService().getUrl();
    if (u && /\/exec$/.test(u) && engineUrl() !== u) engineProps().setProperty('engineUrl', u);     // 엔진 웹 앱 주소를 기억해 둔다 (새 방 주소를 만들 때 씀)
  } catch (e) {}
  if (!room) return { ok: false, engine: true, error: '엔진 주소예요. 방을 고르려면 주소 끝에 ?room=시트ID 가 있어야 해요' };
  if (!roomUse(room)) return { ok: false, rp: 1, error: '엔진에 등록되지 않은 방이에요. 방 시트에서 hostThisRoom을 실행해 주세요' };
  return null;
}
/* 방 하나를 엔진에 등록한다 (방 시트의 Room.gs에서 hostThisRoom 실행 → 여기로 온다). 시트·기본값을 맞추고 엔진 주소를 알려 준다 */
function hostRoom(id) {
  id = sheetIdOf(id || (SpreadsheetApp.getActive() && SpreadsheetApp.getActive().getId()));
  if (!id) return { ok: false, error: '시트 ID를 찾지 못했어요' };
  const l = LockService.getScriptLock(); l.waitLock(20000);
  try { const ids = hostedIds(); if (ids.indexOf(id) < 0) { ids.push(id); engineProps().setProperty('hostedRooms', JSON.stringify(ids.slice(-200))); } }
  finally { l.releaseLock(); }
  const url = hostedUrl(id);
  Logger.log(url ? '이 방의 새 주소: ' + url : '등록했어요. 엔진을 웹 앱으로 배포한 뒤 엔진 주소를 브라우저로 한 번 열면, 방 주소가 정해져요 (엔진 주소?room=' + id + ')');
  return { ok: true, id, url };
}
function unhostRoom(id) {
  id = sheetIdOf(id); const ids = hostedIds().filter(x => x !== id);
  engineProps().setProperty('hostedRooms', JSON.stringify(ids));
  return { ok: true, left: ids.length };
}
// 엔진에서 한 번 실행: 등록된 방을 5분마다 돌아가며 자동 정리하는 트리거를 건다
function engineSetup() {
  ScriptApp.getProjectTriggers().forEach(t => { const h = t.getHandlerFunction(); if (h === 'tickAll' || h === 'tickAllMore') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('tickAll').timeBased().everyMinutes(5).create();
  UrlFetchApp.fetch('https://api.anthropic.com', { muteHttpExceptions: true });     // 외부 요청 권한을 미리 받는다
  Logger.log('엔진 자동 정리 트리거를 걸었어요. 등록된 방: ' + hostedIds().length + '개' + (engineUrl() ? '' : ' · 엔진을 웹 앱으로 배포하고 주소를 한 번 열어 주세요'));
}
const TICK_ALL_MS = 330 * 1000;    // 엔진 실행 한도 6분 중 쓰는 시간
const AI_CALL_MS = 100 * 1000;     // AI 한 번이 걸릴 수 있는 시간 (시작한 AI 호출은 중간에 끊을 수 없어서 남겨 둔다)
/* 등록된 방을 돌아가며 정리한다.
 *  - 남은 시간을 남은 방 수로 나눠 각 방에 넘긴다(tick(maxMs)). 한 방이 AI 호출 하나보다 오래 붙잡지 않는다.
 *  - 다음 차례 표시(tickAllAt)는 방에 들어가기 전에 먼저 적는다: 실행이 도중에 강제로 끝나도 다음 실행은 그 다음 방부터 시작한다.
 *  - 다 돌면 다음 실행은 한 칸 뒤에서 시작한다(늘 같은 방이 먼저가 되지 않게). */
function tickAll() {
  const t0 = Date.now(), ids = hostedIds(), pr = engineProps(), n = ids.length;
  if (!n) return;
  const start = Number(pr.getProperty('tickAllAt') || 0) % n;
  const log = [];
  let done = 0;
  for (; done < n; done++) {
    const left = TICK_ALL_MS - (Date.now() - t0);
    if (left < AI_CALL_MS + 20000) break;                                  // AI 한 번 할 시간도 없으면 남은 방은 다음 차례
    const id = ids[(start + done) % n];
    pr.setProperty('tickAllAt', String((start + done + 1) % n));
    const share = Math.max(15000, Math.floor((left - AI_CALL_MS) / (n - done)));
    const r0 = Date.now();
    try { if (roomUse(id)) tick(share); } catch (e) { Logger.log(id + ': ' + e); }
    log.push({ id: id.slice(0, 8), at: r0 - t0, ms: Date.now() - r0, share });
  }
  pr.setProperty('tickAllAt', String(done >= n ? (start + 1) % n : (start + done) % n));
  try { pr.setProperty('tickAllLog', JSON.stringify({ at: t0, rooms: log }).slice(0, 8000)); } catch (e) {}
  roomReset(); _room = null; _hosted = false;
  return log;
}
function tickAllMore() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'tickAllMore') ScriptApp.deleteTrigger(t); });
  tickAll();
}
// 캐시 키 앞에 붙는 방 ID. 방을 알아내지 못하면 여러 방이 같이 쓰는 키를 만들지 않고 멈춘다
function ssId() {
  if (_ssId == null) { const ss = SS(); const id = ss && ss.getId(); if (!id) throw new Error('방 시트를 찾지 못했어요 (방 주소를 확인해 주세요)'); _ssId = String(id); }
  return _ssId;
}
function roomCache() {
  const c = CacheService.getScriptCache(), p = ssId().slice(0, 60) + ':';
  return {
    get: k => c.get(p + k), put: (k, v, t) => c.put(p + k, v, t), remove: k => c.remove(p + k),
    putAll: (o, t) => { const r = {}; Object.keys(o).forEach(k => { r[p + k] = o[k]; }); c.putAll(r, t); },
    getAll: ks => { const o = c.getAll(ks.map(k => p + k)), r = {}; Object.keys(o).forEach(k => { r[k.slice(p.length)] = o[k]; }); return r; }
  };
}
// 잠금은 언제나 스크립트 잠금 하나를 쓴다. 문서 잠금은 웹 앱 요청에서는 없을(null) 수 있어서,
// 웹 요청(대화 저장)과 트리거(자동 요약)가 서로 다른 잠금을 잡고 같은 시트를 동시에 고치는 일을 막는다.
// 라이브러리 방식이면 방끼리 잠금을 나눠 쓸 수 있지만, 잠금은 짧게 잡고 바로 풀기 때문에 기다림은 잠깐이다.
/* 쓰기 잠금은 언제나 엔진의 스크립트 잠금 하나다.
 * 구글 문서(라이브러리 '자원 범위' 표): 잠금은 라이브러리 쪽 자원이라, 라이브러리 안에서 잡은 잠금은 그 라이브러리를 쓰는 모든 스크립트가 같은 것을 본다.
 * 그래서 방 시트의 Room.gs 주소(라이브러리로 엔진을 부름)와 엔진 주소(?room=)로 온 요청, 엔진 트리거가 모두 같은 잠금을 기다린다.
 * 캐시 표식 같은 것을 쓰지 않으므로 캐시가 지워져도 동시에 쓰는 일이 없다. 대신 방끼리도 잠금을 나눠 쓰지만, 잠금은 시트를 쓰는 짧은 동안만 잡는다
 * (AI 호출은 잠금 밖). 실제 환경에서 두 주소가 같은 잠금을 쓰는지는 lockProbe로 확인한다. */
function roomLock() { return LockService.getScriptLock(); }
// (PC 시험용) 쓰기 잠금을 몇 초 잡고 있는다. 그동안 다른 주소(방 Room.gs 주소 / 엔진 ?room= 주소)에서 말하면 '보내는 중'으로 기다리다가,
// 잠금이 풀린 뒤 저장돼야 같은 잠금이다. 잡는 동안 저장이 바로 되면 잠금이 나뉘어 있는 것이니 엔진 방식을 쓰지 말 것.
function lockProbe(sec) {
  sec = Math.max(5, Math.min(Number(sec) || 40, 60));
  const l = LockService.getScriptLock();
  if (!l.tryLock(10000)) { Logger.log('잠금을 잡지 못했어요 (다른 저장이 진행 중). 잠시 뒤 다시 실행해 주세요'); return false; }
  Logger.log('쓰기 잠금을 ' + sec + '초 잡았어요. 지금 다른 주소로 들어간 기기에서 말해 보세요');
  try { Utilities.sleep(sec * 1000); } finally { l.releaseLock(); }
  Logger.log('잠금을 풀었어요. 그 사이 한 말이 지금 저장되면 합격이에요');
  return true;
}
// 짧게 잠그고 바로 푼다. 잠금 안에서 쓴 내용은 풀기 전에 시트에 확정한다.
let _lockDepth = 0, _lockPatient = false;
function withLock(ms, fn) {
  if (_lockDepth > 0) return fn();                       // 이미 이 실행이 잠금을 잡고 있다: 그대로 이어서 실행
  const l = roomLock();
  // 요약 실행은 대화 저장이 몰려도 쉽게 포기하지 않는다 (잠금을 못 잡으면 잠깐 쉬고 몇 번 더 시도)
  let got = l.tryLock(ms);
  for (let i = 0; !got && _lockPatient && i < 3; i++) { Utilities.sleep(1500 + i * 1500); got = l.tryLock(ms); }
  if (!got) throw new Error('다른 저장 작업이 몰려 있어요. 잠시 뒤 다시 시도해 주세요');
  _lockDepth = 1;
  try { confLoad(true); const r = fn(); SpreadsheetApp.flush(); return r; }
  finally { _lockDepth = 0; l.releaseLock(); }
}

/* ───────────── AI 작업 표시 (잠금 없이 오래 걸리는 Claude 호출을 하기 위한 자리표) ───────────── */
function liveJob() {
  const j = confJson('job', null);
  return j && Date.now() - Number(j.at || 0) < JOB_TTL ? j : null;
}
// ── 진행 표시: 지금 무슨 일을 하는지와 퍼센트를 캐시에 적어 둔다 (잠금·시트를 쓰지 않는다)
let _prog = null;                                   // 이번 실행의 계산 기준
function setProg(job, label, pct, next, detail) {
  try {
    if (!job) return;
    const c = roomCache();
    let old = null; try { old = JSON.parse(c.get('prog') || 'null'); } catch (e) {}
    pct = Math.max(0, Math.min(99, Math.round(pct)));
    if (old && old.token === job.token && old.pct > pct) pct = old.pct;             // 뒤로 가지 않는다
    c.put('prog', JSON.stringify({ token: job.token, label, detail: detail || '', pct, next: Math.max(pct, Math.min(99, Math.round(next == null ? pct : next))) }), 600);
  } catch (e) {}
}
function getProg(job) {
  try { const o = JSON.parse(roomCache().get('prog') || 'null'); return o && job && o.token === job.token ? { label: o.label, detail: o.detail, pct: o.pct, next: o.next } : null; } catch (e) { return null; }
}
function clearProg() { try { roomCache().remove('prog'); } catch (e) {} }
// 요약 단계는 3~55%, NPC·장소·단서 정리는 55~93%, 마무리는 93~100%
function pSum(extra) { const l0 = Math.max(1, _prog && _prog.l0 || 1); return 3 + 52 * Math.min(1, ((_prog ? _prog.lines : 0) + (extra || 0)) / l0); }
function pNotes(done, step) { const b = _prog || { nb: 55, ns: 38 }; const q = notesQ().length; return b.nb + b.ns * Math.min(1, (done + (step || 0)) / Math.max(1, done + q)); }
function acquireJob(kind, waitMs) {
  const until = Date.now() + (waitMs || 0);
  while (true) {
    const job = withLock(20000, () => {
      if (liveJob()) return null;
      const j = { token: Utilities.getUuid(), kind, at: Date.now(), rv: getConf('resetVer') || '0' };
      setJson('job', j);
      return j;
    });
    if (job || Date.now() >= until) return job;
    Utilities.sleep(3000);
  }
}
// 반드시 withLock 안에서 부른다: 내 작업 표시가 그대로이고, 그 사이 초기화가 없었는지
function jobAlive(job) {
  const j = confJson('job', null);
  return !!j && j.token === job.token && (getConf('resetVer') || '0') === job.rv;
}
function releaseJob(job) {
  clearProg();
  try { withLock(20000, () => { const j = confJson('job', null); if (j && j.token === job.token) setJson('job', null); }); } catch (e) {}
}
function setStatus(o) {
  try { withLock(20000, () => setJson('procStatus', Object.assign({ at: now() }, o))); } catch (e) {}
}
