/* TRPG Archive 엔진 · 웹 요청 (doGet·doPost 길잡이)
 * 엔진은 Code.gs(키·설정·공통) + engine/e01~e13 파일로 나뉘어 있다 (12-02, 예전 Code.gs 한 파일을 나눈 것).
 * 앱 스크립트에서는 모든 파일이 같은 전역 공간을 쓰고 Code.gs → e01 → … → e13 순서로 읽힌다. 순서를 바꾸지 말 것. */
/* ───────────── 웹 요청 ───────────── */
function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function csv(v) { return String(v || '').split(',').map(s => s.trim()).filter(Boolean); }

/* 누가 보낸 요청인지: 'keeper'(마스터 로그인 토큰이 유효함) / 'room'(방 비밀번호가 맞음) / null
 * 마스터 비밀번호는 여기서 보지 않는다. 마스터 비밀번호를 받는 곳은 로그인(keeperLogin) 하나뿐이다. */
function roleOf(pw, kt, pt) {
  _pwLocked = false;
  if (kt && tokenOk(kt)) return 'keeper';
  if (pt && ptOk(pt)) return 'room';                     // 이미 들어와 있는 기기: 비밀번호 잠금과 상관없이 통과
  if (pw == null || pw === '') return null;
  const c = roomCache();
  if (Number(c.get('pw_lock') || 0) > Date.now()) { _pwLocked = true; return null; }
  if (pw === roomPw()) return 'room';
  const n = Number(c.get('pw_fail') || 0) + 1;           // 잠금 없이 센다: 동시에 틀리면 한두 번 덜 셀 수 있지만 막는 데는 충분하다
  if (n >= PW_FAIL_MAX) { c.put('pw_lock', String(Date.now() + PW_LOCK_MS), 1200); c.remove('pw_fail'); _pwLocked = true; }
  else c.put('pw_fail', String(n), 600);
  return null;
}
let _pwLocked = false;
const PW_FAIL_MAX = 30;                 // 10분 안에 방 비밀번호를 이만큼 틀리면
const PW_LOCK_MS = 10 * 60 * 1000;      // 비밀번호 입장만 이만큼 막는다 (기기 토큰이 있는 사람은 그대로)
const PT_TTL = 30 * 24 * 3600 * 1000;   // 기기 토큰 유지 기간
function pwBadMsg() {
  return _pwLocked ? '비밀번호 시도가 너무 많아 10분 동안 비밀번호 입장을 막았어요. 이미 들어와 있는 사람은 그대로 쓸 수 있어요' : '방 비밀번호가 틀렸어요';
}
/* 플레이어 기기 토큰: 비밀번호로 처음 들어올 때(ping·data) 하나 주고, 시트에는 해시만 남긴다.
 * 방 비밀번호를 바꾸면 예전 토큰은 모두 쓸 수 없게 된다(p가 달라짐). */
function ptTag() { return sha('p:' + roomPw()).slice(0, 12); }
function ptOk(pt) {
  const h = sha(pt), t = Date.now(), g = ptTag();
  return confJson('ptok', []).some(x => x && x.h === h && x.p === g && Number(x.exp) > t);
}
function ptIssue() {
  const pt = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  try {
    withLock(10000, () => {
      const t = Date.now(), g = ptTag();
      const list = confJson('ptok', []).filter(x => x && x.p === g && Number(x.exp) > t).slice(-299);
      list.push({ h: sha(pt), p: g, exp: t + PT_TTL });
      setJson('ptok', list);
    });
  } catch (e) { return ''; }
  return pt;
}

function doGet(e) {
  const p = e.parameter || {};
  try {
    const g = hostGate(p.room); if (g) return out(g);
    // 로비(폰 화면)의 방 목록은 비밀번호 없이 읽는다: 방 이름·룰·주소만 있고, 들어가려면 그 방의 비밀번호가 필요하다
    if (p.action === 'hub') return out(hubList());
    // 배포 확인용: 이 주소가 지금 어떤 엔진 판으로 도는지 (비밀번호 없이, 판 번호만)
    //  tick = 이 방의 자동 정리(트리거)가 마지막으로 돈 시각과 그때의 엔진 판 (웹 앱과 트리거가 같은 판인지 확인용). hosted = 엔진 주소로 직접 도는 방 수(엔진 주소에 물었을 때만)
    if (p.action === 'ver') {
      const o = { ok: true, ver: CODE_VER };
      try { const t = JSON.parse(roomCache().get('lastTick') || 'null'); if (t && t.at) o.tick = { at: t.at, ver: t.ver || '' }; } catch (err) {}
      try { if (!p.room && engineUrl() && ScriptApp.getService().getUrl() === engineUrl()) o.hosted = hostedIds().length; } catch (err) {}
      // sid = 이 웹 앱의 스크립트 ID. 배포 도구가 로비 목록의 방을 스스로 찾을 때 씀 (비밀번호 아님). 배포 도구는 이 값을 그 프로젝트의 배포 목록과 맞춰 본 뒤에만 믿는다
      try { if (!p.room) o.sid = ScriptApp.getScriptId(); } catch (err) {}
      // done = 완결한 날짜 (로비가 "지난 기록"으로 내리고 이름에 (완)을 붙일 때 씀)
      try { const d = roomDone(); if (d) o.done = d; } catch (err) {}
      return out(o);
    }
    // 주소에 붙는 요청(GET)은 방 비밀번호만 본다. 마스터 토큰은 주소·기록에 남지 않게 POST로만 받는다.
    if (!roleOf(p.pw, null)) return out({ ok: false, error: pwBadMsg(), locked: _pwLocked || undefined });
    const r = readAction(p); if (r) return out(r);
    return out({ ok: false, error: '알 수 없는 요청' });
  } catch (err) { return out({ ok: false, error: String(err && err.message || err) }); }
}

/* 읽기 요청 (방 비밀번호만 필요). 예전 화면은 GET 주소로, 새 화면은 POST 본문으로 보낸다(비밀번호가 주소에 안 남게). */
function readAction(p) {
  switch (p.action) {
    case 'poll':
      try { touchPresence(p.me, p.mic, p.why, String(p.hid) === '1'); } catch (err) {}
      return poll(Number(p.since || 0));
    case 'data':        return allData();
    case 'token':       return deepgramToken();
    case 'history':     return history(Number(p.before || 0), Number(p.limit || 300));
    case 'sessionLines':return sessionLines(String(p.session || ''));
    case 'sessions':    return sessionList();
    case 'radar':       return radarData();
    case 'evidence':    return evidence(csv(p.uids), csv(p.ids).map(Number), String(p.rv || ''), Number(p.ctx || 2), p.session);
    case 'ping':        return { ok: true, title: roomTitle(), rule: ruleKey(), theme: confJson('theme', {}) };
  }
  return null;
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, error: '잘못된 요청' }); }
  try {
    const g = hostGate(b.room || (e.parameter || {}).room); if (g) return out(g);
    // 로비의 ⚙ 설정: 방 비밀번호 없이 마스터 비밀번호만으로 로그인 (틀린 횟수 잠금은 keeperLogin이 그대로 한다)
    if (b.action === 'hubLogin') return out(keeperLogin(b.kpw));
    const who = roleOf(b.pw, b.kt, b.pt);
    if (!who) return out({ ok: false, error: pwBadMsg(), locked: _pwLocked || undefined, rp: 1 });
    const rd = readAction(b);
    if (rd) {
      rd.rp = 1;                                                           // rp: 이 엔진은 읽기를 POST로 받는다는 표시
      if ((b.action === 'ping' || b.action === 'data') && !(b.pt && ptOk(b.pt))) { const pt = ptIssue(); if (pt) rd.pt = pt; }
      return out(rd);
    }
    // ── 플레이어 누구나
    switch (b.action) {
      case 'lines':      { const r = addLines(b); try { if (r && r.ok) touchAlive(b.items); } catch (err) {} return out(r); }
      case 'clientErr':  return out(clientErr(b));
      case 'bye':        try { touchPresence(String(b.name || ''), 'off', 'bye', false, true); } catch (err) {} return out({ ok: true });
      case 'noteHandoff': return out(noteHandoff(b.sec, b.item));
      case 'pcBuild':    return out(pcBuild(b.player));
      case 'glossary':   withLock(20000, () => { setConf('glossary', String(b.glossary || '').slice(0, 5000)); bump('notesVer'); }); return out({ ok: true });
      case 'color':      return out(saveColor(b.name, b.color));
      case 'noteSave':   return out(noteSave(b.sec, b.item));
      case 'noteDelete': return out(noteDelete(b.sec, b.id));
      case 'noteUnlock': return out(noteUnlock(b.sec, b.id));
      case 'noteImage':  return out(noteImage(b.sec, b.id, b.data));
      case 'sumSave':    return out(sumSave(b.id, b.text, b.rv));
      case 'storySave':  withLock(20000, () => { storyWrite(String(b.text || ''), storyDoc().k); bump('sumVer'); }); return out({ ok: true });
      case 'correct':    return out(correct(b.text, b.name));
      case 'bookmark':   return out(bookmark(b));
      case 'nextSteps':  return out(nextSteps(!!b.force));
      case 'myRecord':   return out(myRecord(String(b.session || ''), String(b.me || ''), !!b.force));
      case 'portrait':   return out(savePortraitUpload(b.tab, b.data));
      case 'process':    return out(processNow(true));            // "지금 요약": 방 비밀번호만 있으면 누구나 (새 대화가 없으면 AI를 부르지 않는다)
      case 'klogin':     return out(keeperLogin(b.kpw));          // 마스터 비밀번호 → 12시간짜리 로그인 토큰
      case 'klogout':    return out(keeperLogout(b.kt, b.all));
    }
    // ── 마스터만
    if (who !== 'keeper') {
      return out(b.kt ? { ok: false, kexp: true, error: '마스터 로그인이 만료됐어요. 다시 로그인해 주세요' } : { ok: false, error: '마스터 로그인이 필요해요' });
    }
    switch (b.action) {
      case 'kping':      return out({ ok: true, keeper: true });
      case 'setRule':    return out(setRule(b.rule));
      case 'tokenUsage': return out(Object.assign({ ok: true }, tokenUsage()));
      case 'hubSave':    return out(hubSave(b.rooms));
      case 'hubGet':     return out({ ok: true, rooms: hubClean(confJson('hubRooms', [])), title: roomTitle(), self: _hosted ? hostedUrl(ssId()) : (ScriptApp.getService().getUrl() || '') });
      case 'hubNewRoom': return out(hubNewRoom(b.name, b.rule, b.pw));
      case 'credits':    return out(credits(!!b.force));
      case 'creditsSet': return out(creditsSet(b));
      case 'setPw':      return out(setPw(b));
      case 'newRoom':    return out(newRoom(b.name, b.rule));
      case 'newSession': return out(newSession());
      case 'tabs':       return out(listTabs(b.url));
      case 'chars':      return out(saveCharConfig(b.url, b.map));
      case 'charsPreview': return out(charPreview(b.url, b.map));
      case 'charsRefresh': return out(refreshCharacters(!b.soft));
      case 'image':      return out(addImage(b.data, b.mime, b.caption));
      case 'setTheme':   return out(setTheme(b.theme));
      case 'notesRetry': return out(notesRetry());
      case 'pendingRetry': return out(pendingRetry());
      case 'pendingSkip': return out(pendingSkip(b.from));
      case 'diag':       return out(diag());
      case 'keeperName': withLock(20000, () => { setConf('keeperName', String(b.name || '').trim().slice(0, 40)); bump('notesVer'); }); return out({ ok: true });
      case 'clearLog':   return out(clearLog(false));
      case 'resetAll':   return out(clearLog(true));
    }
    const kr = keeperTool(b);                                      // 마스터 전용 도구 (맨 아래 '마스터 전용 영역')
    if (kr) return out(kr);
    return out({ ok: false, error: '알 수 없는 요청' });
  } catch (err) { return out({ ok: false, error: String(err && err.message || err) }); }
}
