/* TRPG Archive 엔진 · 정리(장소·NPC·단서·핸드아웃) 저장 · 접속 현황
 * 엔진은 Code.gs(키·설정·공통) + engine/e01~e13 파일로 나뉘어 있다 (12-02, 예전 Code.gs 한 파일을 나눈 것).
 * 앱 스크립트에서는 모든 파일이 같은 전역 공간을 쓰고 Code.gs → e01 → … → e13 순서로 읽힌다. 순서를 바꾸지 말 것. */
/* ───────────── 정리(장소·NPC·단서·핸드아웃) ───────────── */
function emptyNotes() { return { places: [], npcs: [], pcs: [], clues: [], handouts: [], deleted: {} }; }
function newId() { return 'n' + Utilities.getUuid().replace(/-/g, '').slice(0, 10); }
function itemKey(sec, x) {
  const k = sec === 'clues' ? x.text : sec === 'handouts' ? x.title : x.name;
  return String(k || '').replace(/\s+/g, '').toLowerCase();
}
/* 긴 JSON을 셀 여러 칸에 나눠 담기. 칸마다 앞에 § 를 붙여서, 나눈 조각이 '='로 시작해도 수식으로 바뀌지 않게 한다. */
const CELL_MARK = '§';
function toCells(txt) {
  const parts = [];
  for (let i = 0; i < txt.length; i += NOTE_CHUNK) parts.push(CELL_MARK + txt.slice(i, i + NOTE_CHUNK));
  if (!parts.length) parts.push(CELL_MARK);
  return parts;
}
function fromCells(cells) {
  const a = cells.map(x => (x == null ? '' : String(x)));
  while (a.length && a[a.length - 1] === '') a.pop();
  if (a.length && a[0].charAt(0) === CELL_MARK) return a.map(x => (x.charAt(0) === CELL_MARK ? x.slice(1) : x)).join('');
  return a.join('');   // 예전 버전이 쓴 형식 (표시 없음)
}
/* A·B 두 칸을 번갈아 쓰는 저장소: 새 내용을 쉬는 칸에 다 쓰고 확인한 뒤에만 설정의 칸 표시를 바꾼다.
 * 쓰다가 실패해도 지금 쓰는 칸은 그대로라 기존 내용이 사라지지 않는다. (정리, 마스터 정리본이 함께 씀) */
function blobCol(slotKey) { return getConf(slotKey) === 'B' ? 2 : 1; }
function blobReadCol(sheetName, col) {
  const s = sheet(sheetName);
  if (!s) return null;
  const last = Math.max(2, s.getLastRow());
  const v = fromCells(s.getRange(2, col, last - 1, 1).getValues().map(r => r[0]));
  if (!v) return null;
  try { return JSON.parse(v); } catch (e) { return null; }
}
function blobRead(sheetName, slotKey) {
  const col = blobCol(slotKey), v = blobReadCol(sheetName, col);
  return v != null ? v : blobReadCol(sheetName, col === 1 ? 2 : 1);   // 지금 칸이 깨졌으면 예전 칸이라도
}
function blobWrite(sheetName, slotKey, obj) {
  const s = sheet(sheetName), txt = JSON.stringify(obj), parts = toCells(txt).map(x => [x]);
  const nxt = blobCol(slotKey) === 1 ? 2 : 1;
  const last = s.getLastRow();
  if (last >= 2) s.getRange(2, nxt, last - 1, 1).clearContent();        // 쉬는 칸만 비운다
  s.getRange(2, nxt, parts.length, 1).setNumberFormat('@').setValues(parts);
  const back = fromCells(s.getRange(2, nxt, parts.length, 1).getValues().map(r => r[0]));
  if (back !== txt) throw new Error(sheetName + ' 저장 확인 실패 (기존 내용은 그대로 둠)');
  setConf(slotKey, nxt === 2 ? 'B' : 'A');                              // 다 쓴 뒤에 한 번에 전환
}
function blobClearOther(sheetName, slotKey) {
  const s = sheet(sheetName), other = blobCol(slotKey) === 1 ? 2 : 1, last = s.getLastRow();
  if (last >= 2) s.getRange(2, other, last - 1, 1).clearContent();
}
function readNotes() {
  const n = blobRead(SH.NOTES, 'notesSlot');
  if (!n) return null;
  SECTIONS.forEach(sec => { n[sec] = (n[sec] || []).map(x => (x.id ? x : Object.assign({ id: newId() }, x))); });
  n.deleted = n.deleted || {};
  return n;
}
function writeNotes(n) { blobWrite(SH.NOTES, 'notesSlot', n); }
// AI에게 보낼 때: 근거 ID·사진 주소처럼 AI에게 필요 없는 칸은 빼서 토큰을 아낀다
// 정리 AI에 줄 현재 정리: 이번 대화에 이름이 나온 항목만 전체, 나머지는 이름표(id+이름)만. 단서는 앞부분만. (길어질수록 무거워지는 것을 막는다)
function notesForAiLite(n, transcript) {
  const t = String(transcript || '');
  const hit = x => [x.name, x.player, x.title].concat(akaList(x.aka)).some(v => { v = String(v || '').trim(); return v.length >= 2 && t.indexOf(v) >= 0; });
  const cut = (v, n) => { v = String(v || ''); return v.length > n ? '…' + v.slice(-n) : v; };
  const strip = x => { const y = Object.assign({}, x); delete y.src; delete y.img; delete y.editedAt; if (!y.locked) delete y.locked; ['found', 'desc', 'text', 'said', 'relation'].forEach(k => { if (y[k]) y[k] = cut(y[k], k === 'text' ? 600 : 300); }); return y; };
  const o = {};
  ['places', 'npcs', 'pcs', 'handouts'].forEach(sec => { o[sec] = (n[sec] || []).map(x => hit(x) ? strip(x) : (sec === 'handouts' ? { id: x.id, title: x.title } : { id: x.id, name: x.name, aka: x.aka || undefined, locked: x.locked ? true : undefined })); });
  o.clues = (n.clues || []).slice(-40).map(x => ({ id: x.id, text: String(x.text || '').slice(0, 70), status: x.status, locked: x.locked ? true : undefined }));
  o.deleted = n.deleted || {};
  return JSON.stringify(o);
}
function notesForAi(n) {
  const o = {};
  SECTIONS.forEach(s => {
    o[s] = (n[s] || []).map(x => { const y = Object.assign({}, x); delete y.src; delete y.img; delete y.editedAt; if (!y.locked) delete y.locked; return y; });
  });
  o.deleted = n.deleted || {};
  return JSON.stringify(o);
}
// 다른 이름(aka): 쉼표로 구분한 글 ↔ 배열. 합칠 때는 겹치지 않게 더한다 (최대 12개)
function akaList(v) { return (Array.isArray(v) ? v : String(v || '').split(/[,，、\n]+/)).map(x => String(x || '').trim()).filter(x => x.length >= 2 && x.length <= 30); }
function akaUnion(a, b) { const out = []; akaList(a).concat(akaList(b)).forEach(x => { if (out.indexOf(x) < 0) out.push(x); }); return out.slice(0, 12).join(', '); }
function unionSrc(a, b) {
  const out = [];
  [].concat(a || [], b || []).forEach(x => { x = String(x || ''); if (x && out.indexOf(x) < 0) out.push(x); });
  return out.slice(-8);
}
// AI가 돌려준 정리를 지금 저장된 정리와 합친다: 사람이 고친 항목은 그대로, 사람이 지운 항목은 다시 안 생기게
function mergeNotes(base, ai, human) {
  base = base || emptyNotes();
  const outN = { deleted: base.deleted || {} };
  SECTIONS.forEach(sec => {
    const oldArr = (base[sec] || []).slice();
    const aiArr = (ai && Array.isArray(ai[sec])) ? ai[sec] : null;
    if (!aiArr) { outN[sec] = oldArr; return; }
    const dead = new Set(outN.deleted[sec] || []);
    const res = oldArr.map(o => Object.assign({}, o));
    const byId = {}, byKey = {};
    res.forEach((o, i) => { byId[o.id] = i; const k = itemKey(sec, o); if (k && byKey[k] == null) byKey[k] = i; });
    aiArr.forEach(x => {
      if (!x || typeof x !== 'object') return;
      x = Object.assign({}, x); delete x.locked; delete x.img; delete x.editedAt;
      const fadd = String(x.found_add || '').trim(); delete x.found_add;
      const k = itemKey(sec, x);
      let i = (x.id && byId[x.id] != null) ? byId[x.id] : (k && byKey[k] != null ? byKey[k] : -1);
      if (i >= 0) {
        if (res[i].locked && !human) {                   // 사람이 고친 항목은 그대로 (정정 요청일 때만 바꿈). 다른 이름만은 더해 준다
          if (x.aka != null) { const ak = akaUnion(res[i].aka, x.aka); if (ak !== String(res[i].aka || '')) res[i] = Object.assign({}, res[i], { aka: ak }); }
          return;
        }
        const src = unionSrc(res[i].src, x.src);
        if (x.aka != null) x.aka = akaUnion(res[i].aka, x.aka);           // 다른 이름은 지우지 않고 더한다
        res[i] = Object.assign({}, res[i], x, { id: res[i].id, locked: !!(human && res[i].locked), src });
        if (fadd && String(res[i].found || '').indexOf(fadd) < 0) res[i].found = (String(res[i].found || '').trim() ? String(res[i].found).trim() + '\n' : '') + fadd;
        return;
      }
      if (!k || dead.has(k)) return;                      // 이름 없음, 또는 사람이 지운 대상
      if (x.aka != null) x.aka = akaUnion('', x.aka);
      const item = Object.assign({}, x, { id: newId(), locked: false, src: unionSrc([], x.src) });
      if (fadd) item.found = (String(item.found || '').trim() ? String(item.found).trim() + '\n' : '') + fadd;
      res.push(item); byId[item.id] = res.length - 1; byKey[k] = res.length - 1;
    });
    outN[sec] = res;
  });
  return outN;
}
function mergeWriteNotes(aiNotes, human) { writeNotes(mergeNotes(readNotes(), aiNotes, human)); bump('notesVer'); }

const NOTE_FIELDS = ['name', 'aka', 'desc', 'found', 'traits', 'said', 'relation', 'text', 'status', 'kind', 'title', 'img', 'age', 'affil', 'player'];
function noteSave(sec, item) {
  if (SECTIONS.indexOf(sec) < 0 || !item) return { ok: false, error: '잘못된 항목' };
  return withLock(20000, () => {
    const n = readNotes() || emptyNotes();
    const clean = {};
    NOTE_FIELDS.forEach(k => { if (item[k] != null) clean[k] = String(item[k]).slice(0, 4000); });
    clean.locked = true; clean.editedAt = now();
    const i = item.id ? n[sec].findIndex(x => x.id === item.id) : -1;
    if (i >= 0) n[sec][i] = Object.assign({}, n[sec][i], clean);   // 근거 발언(src) 같은 다른 칸은 남긴다
    else n[sec].push(Object.assign({ id: newId() }, clean));
    const key = itemKey(sec, clean);
    if (n.deleted[sec]) n.deleted[sec] = n.deleted[sec].filter(k => k !== key);
    writeNotes(n); bump('notesVer');
    return { ok: true };
  });
}
function noteDelete(sec, id) {
  return withLock(20000, () => {
    const n = readNotes() || emptyNotes();
    const it = (n[sec] || []).find(x => x.id === id);
    if (!it) return { ok: false, error: '이미 지워졌어요' };
    n[sec] = n[sec].filter(x => x.id !== id);
    n.deleted[sec] = (n.deleted[sec] || []).concat([itemKey(sec, it)]).slice(-200);
    writeNotes(n); bump('notesVer');
    return { ok: true };
  });
}
function noteImage(sec, id, data) {
  if (!data) return { ok: false, error: '사진이 없어요' };
  const url = storePortrait(Utilities.newBlob(Utilities.base64Decode(data), 'image/jpeg', 'n.jpg'), 'note_' + sec + '_' + Date.now());
  return withLock(20000, () => {
    const n = readNotes() || emptyNotes();
    const it = (n[sec] || []).find(x => x.id === id);
    if (!it) return { ok: false, error: '항목을 찾지 못했어요' };
    it.img = url; it.locked = true; it.editedAt = now();
    writeNotes(n); bump('notesVer');
    return { ok: true, url };
  });
}
// 대기열을 지금 처리해 본다. 요약이 돌고 있으면 기다리지 않고 1분 뒤 이어서 하도록 예약한다.
function runQueueNow() {
  let job = null;
  try { job = acquireJob('notes', 0); } catch (e) {}
  if (!job) { scheduleMore(); return { busy: true }; }
  let r = null, msg = '';
  _prog = { job, l0: 0, lines: 0, nb: 5, ns: 90 };
  try { _lockPatient = true; r = processNotesQueue(job, Date.now(), 100000); } catch (e) { msg = String(e && e.message || e).slice(0, 160); }
  releaseJob(job); _lockPatient = false; _prog = null;
  confLoad(true);
  return { r, msg, stale: !!(r && r.stale) };
}
const NOTE_KEYF = { npcs: 'name', places: 'name', pcs: 'name', clues: 'text', handouts: 'title' };
// "AI에게 맡기기": 마스터가 적어 둔 입력을 먼저 그대로 저장하고(🔒 없이), 그 항목을 AI가 대화에서 다시 읽고 보강하게 한다.
// 입력은 AI 결과와 상관없이 항상 남는다. (저장하지 않은 입력이 있는 창에서 눌러도 사라지지 않게)
function noteHandoff(sec, item) {
  if (SECTIONS.indexOf(sec) < 0 || !item) return { ok: false, error: '잘못된 항목' };
  const kf = NOTE_KEYF[sec];
  if (!String(item[kf] || '').trim()) return { ok: false, error: (sec === 'clues' ? '내용' : sec === 'handouts' ? '제목' : '이름') + '을(를) 적어 주세요' };
  const id = withLock(20000, () => {
    const n = readNotes() || emptyNotes();
    const clean = {};
    NOTE_FIELDS.forEach(k => { if (item[k] != null && k !== 'img') clean[k] = String(item[k]).slice(0, 4000); });
    clean.locked = false; clean.editedAt = now();
    let i = item.id ? n[sec].findIndex(x => x.id === item.id) : -1;
    let nid;
    if (i < 0) {                                                  // 같은 이름이 이미 있으면 새로 만들지 않고 그 항목에 합친다 (적은 칸만 덮어씀)
      const k0 = itemKey(sec, clean); i = k0 ? n[sec].findIndex(x => itemKey(sec, x) === k0) : -1;
      if (i >= 0) Object.keys(clean).forEach(k => { if (clean[k] === '' && k !== 'locked') delete clean[k]; });
    }
    if (i >= 0) { n[sec][i] = Object.assign({}, n[sec][i], clean); nid = n[sec][i].id; }
    else { nid = newId(); n[sec].push(Object.assign({ id: nid, src: [] }, clean)); }
    const key = itemKey(sec, clean);
    if (n.deleted[sec]) n.deleted[sec] = n.deleted[sec].filter(k => k !== key);
    writeNotes(n); bump('notesVer');
    if (sec === 'npcs' || sec === 'places' || sec === 'pcs') queueNotes({ r: 1, sec, id: nid });
    return nid;
  });
  if (sec !== 'npcs' && sec !== 'places' && sec !== 'pcs') return { ok: true, id, saved: true, message: '저장했어요. 이 항목은 다음 정리 때 AI가 보강할 수 있게 열어 뒀어요' };
  const q = runQueueNow();
  if (q.busy) return { ok: true, id, saved: true, queued: true, message: '입력한 내용은 저장했어요. 지금 다른 정리가 돌고 있어서, 곧 이어서 AI가 대화를 읽고 보강해요' };
  if (q.stale) return { ok: true, id, saved: true, queued: true, message: '입력한 내용은 저장했어요' };
  const left = notesQ().some(x => x.r && x.sec === sec && x.id === id);
  if (left) { scheduleMore(); return { ok: true, id, saved: true, queued: true, message: '입력한 내용은 저장했어요. AI가 곧 이어서 보강해요' + (q.msg || (q.r && q.r.warn) ? ' (' + (q.msg || q.r.warn) + ')' : '') }; }
  return { ok: true, id, saved: true, refreshed: !(q.r && q.r.warn), message: (q.r && q.r.warn) ? '입력한 내용은 그대로 저장했어요 · ' + q.r.warn : '저장하고 AI가 대화를 읽어 보강했어요' };
}
// 탐사자 특징 만들기: 한 명 또는 (이름을 비우면) 최근 대화에 나온 플레이어 모두
function pcBuild(player) {
  const want = String(player || '').trim();
  let names = [];
  if (want) names = [want];
  else {
    const s = sheet(SH.LINES), last = s.getLastRow();
    if (last >= 2) {
      const from = Math.max(2, last - 1500 + 1), keeper = String(getConf('keeperName') || '').trim(), cnt = {};
      s.getRange(from, 4, last - from + 1, 1).getValues().forEach(r => { const nm = decS(r[0]); if (nm && nm !== keeper) cnt[nm] = (cnt[nm] || 0) + 1; });
      names = Object.keys(cnt).filter(k => cnt[k] >= 3).sort((a, b) => cnt[b] - cnt[a]).slice(0, 8);
    }
  }
  if (!names.length) return { ok: false, error: '특징을 만들 만큼 말한 플레이어가 아직 없어요' };
  withLock(20000, () => names.forEach(nm => queueNotes({ pc: 1, player: nm })));
  const q = runQueueNow();
  if (q.busy) return { ok: true, queued: true, message: names.length + '명의 ' + R().pc + ' 특징 만들기를 대기열에 넣었어요. 지금 다른 정리가 돌고 있어서 곧 이어서 해요' };
  const left = notesQ().filter(x => x.pc).length;
  if (left) scheduleMore();
  return { ok: true, queued: left > 0, message: (names.length - left) + '명의 ' + R().pc + ' 특징을 정리했어요' + (left ? ' · ' + left + '명은 곧 이어서 해요' : '') + (q.r && q.r.warn ? ' · ' + q.r.warn : '') };
}
// "AI에게 다시 맡기기": 확정을 풀고, 이 항목을 AI가 대화 전체에서 다시 읽고 새로 정리하도록 대기열에 넣는다.
// 요약이 돌고 있지 않으면 바로 처리하고, 돌고 있으면 1분 안에 이어서 처리한다.
function noteUnlock(sec, id) {
  const found = withLock(20000, () => {
    const n = readNotes() || emptyNotes();
    let hit = false;
    (n[sec] || []).forEach(x => { if (x.id === id) { x.locked = false; hit = true; } });
    if (!hit) return false;
    writeNotes(n); bump('notesVer');
    queueNotes({ r: 1, sec, id });
    return true;
  });
  if (!found) return { ok: false, error: '항목을 찾지 못했어요' };
  let job = null;
  try { job = acquireJob('notes', 0); } catch (e) {}
  if (!job) { scheduleMore(); return { ok: true, queued: true, message: '확정을 풀었어요. 지금 다른 정리가 돌고 있어서, 곧 이어서 AI가 다시 읽고 정리해요' }; }
  let r = null, msg = '';
  try {
    _lockPatient = true;
    r = processNotesQueue(job, Date.now(), 90000);
  } catch (e) { msg = String(e && e.message || e).slice(0, 160); }
  releaseJob(job); _lockPatient = false;
  if (r && r.stale) return { ok: true, queued: true, message: '확정을 풀었어요' };
  confLoad(true);
  const left = notesQ().some(x => x.r && x.sec === sec && x.id === id);
  if (left) { scheduleMore(); return { ok: true, queued: true, message: '확정을 풀었어요. AI가 곧 이어서 다시 읽고 정리해요' + (msg || (r && r.warn) ? ' (' + (msg || r.warn) + ')' : '') }; }
  return { ok: true, refreshed: true, message: (r && r.warn) ? '확정을 풀었어요 · ' + r.warn : '확정을 풀고 AI가 대화를 다시 읽어 정리했어요' };
}

/* ───────────── 접속 현황 (캐시에만 저장) ───────────── */
function touchPresence(name, mic, why, hid, bye) {
  if (!name) return;
  name = String(name).slice(0, 40);
  const c = roomCache();
  const o = { t: Date.now(), mic: String(mic || 'off').slice(0, 8) };
  if (why) o.why = String(why).slice(0, 8);       // 받아쓰기가 꺼진 이유: user(직접 끔) · idle(자동 멈춤)
  if (hid) o.hid = 1;                             // 이 사람의 탭이 숨겨져 있음 (숨은 탭은 요청이 드물어져도 끊김이 아니다)
  if (bye) o.bye = 1;                             // 방 나가기·창 닫기: 일부러 나간 것
  c.put('p_' + name, JSON.stringify(o), 600);
  const names = JSON.parse(c.get('p_names') || '[]');
  if (names.indexOf(name) < 0) { names.push(name); c.put('p_names', JSON.stringify(names.slice(-30)), 21600); }
}
/* 받아쓴 말이 저장됐다 = 그 사람은 접속해 있다. 새 말 확인(poll)이 늦어져도(숨은 탭에서 타이머가 밀리거나 요청이 멈춤)
 * 말을 보내는 동안에는 '접속 끊김'으로 보이지 않게, 이미 있는 접속 기록의 시각만 고친다 (마이크 상태 등은 그대로) */
function touchAlive(items) {
  const names = []; (Array.isArray(items) ? items : []).forEach(it => { const n = it && String(it.name || '').slice(0, 40); if (n && names.indexOf(n) < 0) names.push(n); });
  if (!names.length || names.length > 5) return;
  const c = roomCache(), all = c.getAll(names.map(n => 'p_' + n)), t = Date.now();
  names.forEach(n => { const v = all['p_' + n]; if (!v) return; const o = JSON.parse(v); if (o.bye || t - o.t < 3000) return; o.t = t; c.put('p_' + n, JSON.stringify(o), 600); });
}
function presence() {
  const c = roomCache();
  const names = JSON.parse(c.get('p_names') || '[]');
  if (!names.length) return [];
  const all = c.getAll(names.map(n => 'p_' + n));
  return names.map(n => {
    const v = all['p_' + n]; if (!v) return null;
    const o = JSON.parse(v);
    return { name: n, online: !o.bye && Date.now() - o.t < 25000, mic: o.mic, seen: o.t, age: Date.now() - o.t, why: o.why || '', hid: !!o.hid, bye: !!o.bye };
  }).filter(Boolean);
}
