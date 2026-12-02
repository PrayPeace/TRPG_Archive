/* TRPG Archive 엔진 · 받아쓰기 저장 · 로비
 * 엔진은 Code.gs(키·설정·공통) + engine/e01~e13 파일로 나뉘어 있다 (12-02, 예전 Code.gs 한 파일을 나눈 것).
 * 앱 스크립트에서는 모든 파일이 같은 전역 공간을 쓰고 Code.gs → e01 → … → e13 순서로 읽힌다. 순서를 바꾸지 말 것. */
/* ───────────── 받아쓰기 저장 ─────────────
 * 브라우저가 말이 끝난 순간 붙인 발언ID(uid)·이름·세션·초기화번호(rv)를 그대로 저장한다.
 * 같은 uid가 다시 오면(응답이 끊겨 다시 보낸 경우) 저장하지 않고 "이미 있음"으로 알려 준다.
 * 같은 문장을 진짜로 두 번 말하면 uid가 달라서 두 줄로 남는다. */
function fmtTime(t) {
  let d = t ? new Date(t) : new Date();
  if (isNaN(d.getTime())) d = new Date();
  return Utilities.formatDate(d, TZ, 'yyyy-MM-dd HH:mm:ss');
}
function addLines(b) {
  const items = Array.isArray(b.items) ? b.items.slice(0, 300) : [];
  if (!items.length) return { ok: true, saved: [], dup: [], dropped: [], added: 0 };
  return withLock(25000, () => {
    const rv = getConf('resetVer') || '0', cur = getConf('session') || '1', switchedAt = Number(getConf('sessionAt') || 0);
    const s = sheet(SH.LINES), last = s.getLastRow();
    const seen = uidIndexGet(last - 1, s);
    const rows = [], saved = [], dup = [], dropped = [], tooLong = [];
    let id = Math.max(0, last - 1);
    items.forEach(it => {
      if (!it || typeof it !== 'object') return;
      const uid = /^[A-Za-z0-9_.:\-]{1,64}$/.test(String(it.uid || '')) ? String(it.uid) : '';
      if (uid && seen.has(uid)) { dup.push(uid); return; }
      const text = String(it.text || '').trim();
      const name = String(it.name || b.name || '').trim().slice(0, 40);
      // 초기화 전에 말한 줄은 초기화 뒤에 되살리지 않는다
      if (!text || !name || (it.rv != null && it.rv !== '' && String(it.rv) !== rv)) { if (uid) dropped.push(uid); return; }
      let sess = /^\d{1,5}$/.test(String(it.session || '')) ? String(it.session) : cur;
      // 세션을 넘긴 뒤 몇 초 동안은 다른 기기가 아직 예전 번호를 알고 있다 → 넘긴 시각 이후에 한 말이면 새 세션으로
      if (Number(sess) < Number(cur) && switchedAt && it.t && Date.parse(it.t) >= switchedAt) sess = cur;
      if (text.length > LINE_MAX * LINE_PARTS) { if (uid) tooLong.push(uid); return; }      // 100만 자가 넘는 한 줄: 잘라서 저장하지 않고 못 했다고 알린다
      const u = uid || ('srv' + Utilities.getUuid().replace(/-/g, '').slice(0, 16));
      const tm = fmtTime(it.t);
      // 한 칸(5만 자 한도)에 안 들어가는 긴 말은 이어지는 줄(발언ID~c2, ~c3…)에 나눠 쓴다. 읽을 때 다시 한 줄로 합친다(mergeCont).
      // 모든 조각을 같은 setValues로 한 번에 쓰므로 일부만 저장되는 일이 없고, 다시 보내도 발언ID로 걸러진다.
      for (let i = 0; i * LINE_MAX < text.length; i++) {
        id++;
        const uu = i ? u + '~c' + (i + 1) : u;
        rows.push([id, tm, sess, enc(name), enc(text.slice(i * LINE_MAX, (i + 1) * LINE_MAX)), enc(uu)]);
        seen.add(uu);
      }
      if (uid) saved.push(uid);
    });
    if (rows.length) {
      s.getRange(last + 1, 2, rows.length, 5).setNumberFormat('@');     // "1/2" 같은 말이 날짜로 바뀌지 않게 글자 칸으로
      s.getRange(last + 1, 1, rows.length, 6).setValues(rows);
      uidIndexAdd(last - 1, rows.map(r => decS(r[5])));
      pollStale();
    }
    return { ok: true, saved, dup, dropped, tooLong, added: rows.length };
  });
}

/* 발언ID 목록을 캐시에 조각(약 90KB)으로 담아 둔다. 대화를 저장할 때마다 대화 탭의 ID 칸 전체를 읽지 않게.
 * 캐시의 줄 수가 시트와 다르거나(초기화·캐시 만료) 조각이 빠졌으면 예전처럼 시트에서 다시 읽어 채운다. (잠금 안에서 부른다) */
const UID_CHUNK = 1500;                // 발언ID는 64자까지라 1500개면 캐시 한 칸(100KB) 안에 들어간다
function uidIndexGet(count, s) {
  const c = roomCache();
  try {
    const meta = JSON.parse(c.get('uidMeta') || 'null');
    if (meta && meta.count === count) {
      const keys = []; for (let i = 0; i < meta.chunks; i++) keys.push('uid' + i);
      const got = keys.length ? c.getAll(keys) : {};
      if (keys.every(k => got[k] != null)) { const set = new Set(); keys.forEach(k => { if (got[k]) got[k].split('\n').forEach(u => set.add(u)); }); return set; }
    }
  } catch (e) {}
  const set = new Set(), list = [];
  if (count > 0) s.getRange(2, 6, count, 1).getValues().forEach(r => { if (r[0]) { const u = decS(r[0]); set.add(u); list.push(u); } });
  uidIndexPut(list, count);
  return set;
}
function uidIndexPut(list, count) {
  try {
    const c = roomCache(), chunks = Math.ceil(list.length / UID_CHUNK);
    for (let i = 0; i < chunks; i++) c.put('uid' + i, list.slice(i * UID_CHUNK, (i + 1) * UID_CHUNK).join('\n'), 21600);
    c.put('uidMeta', JSON.stringify({ count, chunks, n: list.length }), 21600);
  } catch (e) { try { roomCache().remove('uidMeta'); } catch (x) {} }
}
function uidIndexAdd(prevCount, uids) {
  try {
    const c = roomCache(), meta = JSON.parse(c.get('uidMeta') || 'null');
    if (!meta || meta.count !== prevCount) { c.remove('uidMeta'); return; }
    let n = meta.n, last = Math.floor(Math.max(0, n - 1) / UID_CHUNK);
    let list = n ? (c.get('uid' + last) || '').split('\n').filter(Boolean) : [];
    if (n && list.length !== n - last * UID_CHUNK) { c.remove('uidMeta'); return; }      // 마지막 조각이 사라졌으면 다음에 다시 읽기
    if (list.length >= UID_CHUNK) { last++; list = []; }
    const put = {};
    uids.forEach(u => { list.push(u); n++; put['uid' + last] = list.join('\n'); if (list.length >= UID_CHUNK) { last++; list = []; } });
    c.putAll(put, 21600);
    c.put('uidMeta', JSON.stringify({ count: prevCount + uids.length, chunks: Math.ceil(n / UID_CHUNK), n }), 21600);
  } catch (e) { try { roomCache().remove('uidMeta'); } catch (x) {} }
}
function rowToLine(r) { return { id: Number(r[0]), time: String(r[1]), session: String(r[2]), name: decS(r[3]), text: decS(r[4]), uid: decS(r[5]) }; }
const LINE_MAX = 40000, LINE_PARTS = 25;       // 한 칸에 4만 자, 한 말은 25칸(100만 자)까지
function contOf(uid) { const m = /^(.+)~c\d+$/.exec(String(uid || '')); return m ? m[1] : ''; }
/* 이어지는 줄(~c2…)을 앞 줄에 붙여 한 줄로 만든다. 합친 줄의 last = 마지막 조각 번호.
 * 앞 조각이 읽은 범위 밖이면 그 조각은 뺀다 (앞 범위를 읽을 때 통째로 들어간다). */
function mergeCont(lines) {
  const out = [];
  lines.forEach(l => {
    const b = contOf(l.uid);
    if (b) { const p = out[out.length - 1]; if (p && p.uid === b) { p.text += l.text; p.last = l.id; } return; }
    out.push(l);
  });
  return out;
}
function rowsToLines(v) { return mergeCont(v.map(rowToLine)); }
// 번호 sinceId 다음부터 maxRows줄. 마지막 줄이 나뉘어 있으면 남은 조각까지 더 읽어 한 줄로 돌려준다
function readLines(sinceId, maxRows) {
  const s = sheet(SH.LINES);
  const last = s.getLastRow();
  const firstRow = sinceId + 2; // 번호 n 은 n+1 행
  if (firstRow > last) return [];
  let n = last - firstRow + 1;
  if (maxRows && n > maxRows) n = maxRows;
  const extra = Math.min(LINE_PARTS, last - (firstRow + n - 1));
  const all = s.getRange(firstRow, 1, n + extra, 6).getValues().map(rowToLine);
  let k = n; while (k < all.length && contOf(all[k].uid)) k++;
  return mergeCont(all.slice(0, k));
}
function totalLines() { return Math.max(0, sheet(SH.LINES).getLastRow() - 1); }

function roomTitle() { try { return bareRoomName(SS().getName()).slice(0, 40); } catch (e) { return ''; } }
/* 새 방: 이 스프레드시트를 복사한다 (붙어 있는 Apps Script도 같이 복사됨). 복사본에서 앱 기록 탭을 모두 비우고 룰만 정해 둔다.
 * 지금 방의 기록은 그대로 남는다. 복사본은 주인이 한 번 열어서 setup 실행 → 웹 앱 배포를 해야 쓸 수 있다 (구글 정책상 자동으로는 못 함). */
function newRoom(name, rule, pw) {
  name = String(name || '').trim().slice(0, 40);
  if (!name) return { ok: false, error: '새 방 이름을 적어 주세요' };
  rule = RULES[rule] ? rule : ruleKey();
  const ss = SS();
  const f = DriveApp.getFileById(ss.getId()).makeCopy(roomFileName(rule, name));
  const c = SpreadsheetApp.openById(f.getId());
  Object.keys(SH).forEach(k => { const sh = c.getSheetByName(SH[k]); if (sh) sh.clear(); });     // 대화·요약·정리·마스터 자료·토큰기록 등 앱 탭은 모두 비운다
  const cs = c.getSheetByName(SH.CONF);
  const rows = [['키', '값'], ['rule', rule], ['glossary', RULES[rule].gloss]];
  if (pw) rows.push(['roomPw', enc(String(pw))]);                  // 로비에서 정한 방 비밀번호 (Code.gs의 ROOM_PW보다 우선)
  const arc = archiveLinked() ? { url: getConf('archiveUrl'), key: getConf('archiveKey'), me: getConf('archiveMe') || '' } : archiveDefault();   // 📚 서고 연결은 새 방도 그대로 (이 방이 연결 안 돼 있으면 다른 방에서 쓰던 연결)
  if (arc && arc.url && arc.key) [['archiveUrl', arc.url], ['archiveKey', arc.key], ['archiveMe', arc.me]].forEach(x => { if (x[1]) rows.push([x[0], String(x[1])]); });
  if (cs) cs.getRange(1, 1, rows.length, 2).setNumberFormat('@').setValues(rows);
  let play = '';
  if (_hosted) {                                                   // 엔진 방식: 새 방을 바로 등록하고 시트를 맞춘다 → 배포 없이 바로 쓸 수 있다
    hostRoom(c.getId());
    const keep = _room;
    try { roomUse(c.getId()); setup(''); } finally { roomReset(); _room = keep; }
    play = hostedUrl(c.getId());
  }
  return { ok: true, url: c.getUrl(), play, name, file: roomFileName(rule, name), rule: RULES[rule].name, ruleKey: rule,
    message: '새 방 "' + name + '"(' + RULES[rule].name + ')을 만들었어요. 지금 방의 기록은 그대로예요.' };
}
/* 플레이어 화면에서 난 오류를 '오류기록' 탭에 남긴다 (마스터가 원인을 찾을 수 있게). 기기당 짧게, 최근 500줄만 */
function clientErr(b) {
  const c = roomCache(), k = 'cerr:' + String(b.name || '').slice(0, 20);
  const n = Number(c.get(k) || 0); if (n >= 20) return { ok: true, skip: true };       // 한 사람이 10분에 20건까지만
  c.put(k, String(n + 1), 600);
  const s = ensureSheet('오류기록');
  s.appendRow([now(), enc(String(b.name || '').slice(0, 40)), enc(String(b.ver || '').slice(0, 20)), enc(String(b.msg || '').slice(0, 500))]);
  if (s.getLastRow() > 520) s.deleteRows(2, s.getLastRow() - 501);
  return { ok: true };
}
/* 방 테마: 마스터가 고른 값만 설정 탭 theme(JSON)에 저장. 비어 있으면 화면이 룰에 맞는 기본 테마를 쓴다 */
const THEMES = ['coc', 'ta', 'uw', 'sg', 'etc'];
function setTheme(t) {
  t = t || {};
  const hex = v => /^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : '';
  const bg = String(t.bg || '').trim();
  const clean = {
    preset: THEMES.indexOf(t.preset) >= 0 ? t.preset : '',
    accent: hex(t.accent),
    bg: /^https:\/\/[^\s"'()<>]{4,600}$/.test(bg) ? bg : '',
    dim: Math.max(30, Math.min(95, Math.round(Number(t.dim) || 75))),
    intro: t.intro === false ? false : true
  };
  if (bg && !clean.bg) return { ok: false, error: '배경 이미지는 https:// 로 시작하는 주소만 넣을 수 있어요' };
  withLock(20000, () => { setConf('theme', JSON.stringify(clean)); bump('notesVer'); });
  return { ok: true, theme: clean, message: '방 테마를 저장했어요. 모든 플레이어 화면에 곧 반영돼요' };
}
function setRule(k) {
  k = String(k || '');
  if (!RULES[k]) return { ok: false, error: '알 수 없는 룰이에요' };
  withLock(20000, () => { setConf('rule', k); bump('notesVer'); bump('charVer'); });
  fixRoomName();                                   // 방 이름 앞의 룰 약자도 맞춘다
  return { ok: true, rule: ruleInfo(), message: RULES[k].name + '로 바꿨어요. 이미 쌓인 용어집·기록은 그대로예요 (용어집은 직접 고쳐 주세요)' };
}
/* ───────────── 로비: 이 방을 "로비"로 쓰면, 여기에 다른 방 목록을 적어 둔다 ─────────────
 * [{name, rule, url}] 최대 30개. 방 비밀번호는 적지 않는다 (들어갈 때 각자 입력). */
const HUB_URL_RE = /^https:\/\/script\.google\.com\/(?:a\/[^\/]+\/)?macros\/s\/[A-Za-z0-9_\-]{10,}\/exec(?:\?room=[A-Za-z0-9_\-]{20,80})?$/;
const SHEET_URL_RE = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_\-]{20,}(?:\/[^\s"'<>]*)?$/;
// url: 방의 웹 앱 주소 (아직 배포 전이면 빈칸) · sheet: 그 방의 구글 시트 주소 (마스터에게만 보낸다)
function hubClean(list) {
  return (Array.isArray(list) ? list : []).filter(x => x && typeof x === 'object')
    .map(x => ({ name: String(x.name || '').trim().slice(0, 40) || '이름 없는 방', rule: RULES[x.rule] ? x.rule : 'etc',
                 url: HUB_URL_RE.test(String(x.url || '')) ? String(x.url) : '', sheet: SHEET_URL_RE.test(String(x.sheet || '')) ? String(x.sheet) : '' }))
    .filter(x => x.url || x.sheet)
    .filter((x, i, a) => a.findIndex(y => (x.url && y.url === x.url) || (!x.url && x.sheet && y.sheet === x.sheet)) === i).slice(0, 30);
}
function hubList() { return { ok: true, title: roomTitle(), rule: ruleKey(), bat: credPct(), rooms: hubClean(confJson('hubRooms', [])).filter(x => x.url).map(x => ({ name: x.name, rule: x.rule, url: x.url })), rules: Object.keys(RULES).map(k => ({ key: k, abbr: RULES[k].abbr, name: RULES[k].name })) }; }
// 로비에서 방 개설: 이 시트를 복사해 새 방을 만들고(newRoom), 방 비밀번호를 새 시트의 설정에 넣고, 로비 목록에 "배포 대기"로 올린다
function hubNewRoom(name, rule, pw) {
  pw = String(pw || '').trim();
  if (!pw) return { ok: false, error: '새 방 비밀번호를 정해 주세요' };
  if (keeperPwOk(pw)) return { ok: false, error: '방 비밀번호는 마스터 비밀번호와 달라야 해요' };
  const r = newRoom(name, rule, pw);
  if (!r.ok) return r;
  const rooms = hubClean(confJson('hubRooms', []));
  rooms.push({ name: r.name, rule: r.ruleKey, url: r.play || '', sheet: r.url });
  const saved = hubSave(rooms);
  return Object.assign(r, { rooms: saved.rooms });
}
function hubSave(list) {
  const rooms = hubClean(list);
  withLock(20000, () => setJson('hubRooms', rooms));
  return { ok: true, rooms };
}
function versions() {
  const job = liveJob();
  return {
    session: getConf('session'), sumVer: getConf('sumVer'), notesVer: getConf('notesVer'),
    charVer: getConf('charVer'), imgVer: getConf('imgVer'), resetVer: getConf('resetVer') || '0',
    colorVer: getConf('colorVer') || '0', processedId: Number(getConf('processedId') || 0),
    total: totalLines(), nq: notesQ().length, code: CODE_VER, job: job ? { kind: job.kind, at: job.at, prog: getProg(job) } : null, proc: confJson('procStatus', null)
  };
}

/* 새로 고침(poll)은 몇 초마다 모두가 부른다. 설정 탭·대화 줄 수를 3초 동안 캐시에 담아 여러 명이 물어도 시트를 한 번만 읽는다.
 * 설정이 바뀌거나(setConf) 대화가 저장되면(addLines) 캐시를 바로 지운다. */
function pollState() {
  const c = roomCache();
  try { const hit = c.get('pollState'); if (hit) return JSON.parse(hit); } catch (e) {}
  const v = versions();
  try { c.put('pollState', JSON.stringify(v), 3); } catch (e) {}
  return v;
}
function pollStale() { try { roomCache().remove('pollState'); } catch (e) {} }
function poll(since) {
  const v = pollState(), total = Number(v.total || 0);
  let who = [];
  if (since > 0 && since === total) {                             // 새 대화 없음 (가장 흔한 경우): 대화 탭을 읽지 않고 바로 답
    try { who = presence(); } catch (e) {}
    return { ok: true, v, lines: [], presence: who, from: since, jumped: false };
  }
  let jumped = false;
  // 처음 접속이거나 너무 많이 밀렸으면 최근 300줄만 (앞부분은 "이전 대화 더 보기")
  if (since <= 0 || total - since > 600) { jumped = since > 0; since = Math.max(0, total - 300); }
  if (since > total) since = total;  // 시트가 비워졌는데 예전 번호로 물어본 경우
  const lines = readLines(since, 600);
  try { who = presence(); } catch (e) {}
  return { ok: true, v, lines, presence: who, from: since, jumped };
}

function history(before, limit) {
  limit = Math.max(1, Math.min(limit || 300, 1000));
  const total = totalLines();
  if (!before || before > total + 1) before = total + 1;
  const start = Math.max(1, before - limit);
  const lines = before > 1 ? readLines(start - 1, before - start) : [];
  return { ok: true, lines, hasMore: start > 1 };
}

function allLineRows() {
  const s = sheet(SH.LINES), last = s.getLastRow();
  return last >= 2 ? rowsToLines(s.getRange(2, 1, last - 1, 6).getValues()) : [];
}
function sessionLines(session) {
  if (!session) return { ok: false, error: '세션을 골라 주세요' };
  const lines = allLineRows().filter(l => l.session === session)
    .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.id - b.id));
  return { ok: true, session, lines };
}
function sessionList() {
  const s = sheet(SH.LINES), last = s.getLastRow(), cnt = {};
  if (last >= 2) s.getRange(2, 3, last - 1, 4).getValues().forEach(r => { if (contOf(decS(r[3]))) return; const k = String(r[0]); cnt[k] = (cnt[k] || 0) + 1; });
  return { ok: true, sessions: Object.keys(cnt).sort((a, b) => Number(a) - Number(b)).map(k => ({ session: k, count: cnt[k] })) };
}
