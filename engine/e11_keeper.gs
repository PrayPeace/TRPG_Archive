/* TRPG Archive 엔진 · 마스터 로그인 · 마스터 도구 목록 · 정리본 · 시나리오 원문 · 마스터 기록
 * 엔진은 Code.gs(키·설정·공통) + engine/e01~e13 파일로 나뉘어 있다 (12-02, 예전 Code.gs 한 파일을 나눈 것).
 * 앱 스크립트에서는 모든 파일이 같은 전역 공간을 쓰고 Code.gs → e01 → … → e13 순서로 읽힌다. 순서를 바꾸지 말 것. */
/* ═══════════════════════════════════════════════════════════════════════════
 * 마스터 전용 영역
 *
 * 보안 원칙
 *  1) 여기 있는 함수는 doPost에서 마스터로 확인된 요청(keeperTool)으로만 불린다. doGet(주소에 붙는 요청)으로는 부를 수 없다.
 *  2) 마스터 자료는 마스터 전용 시트(키퍼자료·키퍼원문·키퍼기록·판정기록)에만 저장한다.
 *     플레이어가 받는 응답(poll·data·history·sessionLines·evidence·token)은 이 시트를 읽지 않는다.
 *  3) 공개 기록용 AI(요약·정정·이미지 분석·캐릭터 읽기·줄거리 줄이기·시작 카드)는 publicAi() 안에서 돌고,
 *     그 안에서 마스터 자료를 읽으면 keeperOnly()가 오류를 낸다. → 진상이 요약에 섞일 수 없다.
 *  4) 플레이어에게 공개되는 것은 마스터가 '공개'를 누른 시작 카드와 시상식뿐이고, 서버가 정해진 칸만 골라 저장한다.
 *     (마스터 메모 kNote 같은 칸은 공개 자료에 들어가지 않는다)
 *  5) 마스터 비밀번호는 로그인(keeperLogin)할 때 한 번만 받는다. 그 뒤의 마스터 작업은 12시간짜리 토큰으로만 확인하고, 시트에는 토큰의 해시만 남긴다.
 *  6) AI가 답을 만드는 동안 회의록이나 시나리오 자료가 지워졌으면, 그 답은 저장하지 않고 버린다 (klogAdd가 잠금 안에서 확인).
 * ═══════════════════════════════════════════════════════════════════════════ */

/* ───────────── 마스터 로그인 ───────────── */
function sha(s) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8));
}
function tokenOk(kt) {
  if (!kt || keeperPwOk(roomPw())) return false;
  const h = sha(kt), t = Date.now();
  return confJson('ktokens', []).some(x => x && x.h === h && Number(x.exp) > t);
}
/* 마스터 비밀번호를 받는 유일한 곳.
 *  - 틀린 횟수는 여기서만 센다 (방 비밀번호를 잘못 친 것은 세지 않는다).
 *  - 세는 일을 잠금 안에서 하므로 여러 요청이 동시에 틀려도 횟수가 빠지지 않는다.
 *  - 10분 안에 K_FAIL_MAX번 틀리면 비밀번호 로그인만 10분 잠근다. 이미 로그인한 마스터(토큰)는 영향을 받지 않는다. */
function keeperLogin(kpw) {
  if (keeperPwOk(roomPw())) return { ok: false, error: '방 비밀번호와 마스터 비밀번호가 같아서 마스터 기능이 잠겨 있어요. Code.gs 맨 위에서 서로 다르게 바꾸고 다시 배포해 주세요' };
  const kt = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  return withLock(20000, () => {
    const c = roomCache(), t = Date.now();
    const until = Number(c.get('k_lock') || 0);
    const lockedOut = u => ({ ok: false, locked: true, error: '마스터 비밀번호를 여러 번 틀려서 잠겼어요. ' + Math.max(1, Math.ceil((u - Date.now()) / 60000)) + '분 뒤에 다시 시도해 주세요 (이미 로그인한 기기는 계속 쓸 수 있어요)' });
    if (t < until) return lockedOut(until);
    if (!keeperPwOk(kpw)) {
      const n = Number(c.get('k_fail') || 0) + 1;
      if (n >= K_FAIL_MAX) { const u = t + K_LOCK_MS; c.put('k_lock', String(u), 1200); c.remove('k_fail'); return lockedOut(u); }
      c.put('k_fail', String(n), 600);
      return { ok: false, error: '마스터 비밀번호가 틀렸어요', left: K_FAIL_MAX - n };
    }
    c.remove('k_fail');
    const exp = t + KTOKEN_TTL;
    const list = confJson('ktokens', []).filter(x => x && Number(x.exp) > t).slice(-4);   // 동시에 5대까지
    list.push({ h: sha(kt), exp });
    setJson('ktokens', list);
    return { ok: true, kt, exp, weak: keeperWeak() };     // weak: 비밀번호가 10자보다 짧다 (막지는 않고 화면에 알린다)
  });
}
/* 비밀번호 바꾸기 (마스터 로그인 + 지금 마스터 비밀번호를 한 번 더 확인).
 *  b.room: 새 방 비밀번호 → 설정 탭 roomPw. 예전 비밀번호로 들어와 있던 사람은 다음 요청부터 막힌다.
 *  b.keeper: 새 마스터 비밀번호 → 설정 탭 keeperPwH(해시). 모든 마스터 로그인(토큰)을 끊는다.
 *  유출됐을 때 쓰는 기능이라 Code.gs를 다시 배포하지 않아도 바로 적용된다. */
const PW_MIN = 4, KPW_MIN = 8;
function setPw(b) {
  if (!keeperPwOk(b.kpw)) return { ok: false, error: '지금 마스터 비밀번호가 틀렸어요' };
  const room = b.room == null ? '' : String(b.room).trim(), keeper = b.keeper == null ? '' : String(b.keeper);
  if (!room && !keeper) return { ok: false, error: '바꿀 비밀번호를 적어 주세요' };
  if (room && room.length < PW_MIN) return { ok: false, error: '방 비밀번호는 ' + PW_MIN + '자 이상으로 정해 주세요' };
  if (keeper && keeper.length < KPW_MIN) return { ok: false, error: '마스터 비밀번호는 ' + KPW_MIN + '자 이상으로 정해 주세요' };
  if (keeper && /^\s|\s$/.test(keeper)) return { ok: false, error: '마스터 비밀번호 앞뒤에 빈칸이 있으면 안 돼요' };
  const newRoom = room || roomPw();
  if (keeper ? newRoom === keeper : keeperPwOk(newRoom)) return { ok: false, error: '방 비밀번호와 마스터 비밀번호는 서로 달라야 해요' };
  withLock(20000, () => {
    if (room) setConf('roomPw', room);
    if (keeper) {
      const salt = Utilities.getUuid().replace(/-/g, '');
      setConf('keeperPwH', salt + ':' + sha(salt + keeper));
      setConf('keeperWeak', keeper.length < 10 ? '1' : '');
      setJson('ktokens', []);                         // 모든 기기의 마스터 로그인을 끊는다
    }
  });
  return { ok: true, room: !!room, keeper: !!keeper, title: roomTitle() };
}
function keeperLogout(kt, all) {
  if (!kt || !tokenOk(kt)) return { ok: true };
  withLock(20000, () => {
    const h = sha(kt);
    setJson('ktokens', all ? [] : confJson('ktokens', []).filter(x => x && x.h !== h));
  });
  return { ok: true };
}

/* 구글 문서 링크에서 글자를 읽는다 (마스터 전용). 읽은 글은 화면이 받아서 PDF와 같은 길(kSrcAdd)로 올린다.
 * 문서에 탭이 여러 개면 탭마다 ⟦탭 이름⟧ 표시를 붙여 모두 읽는다. 마스터(이 시트 주인)의 구글 계정으로 열 수 있어야 한다. */
function kDocText(url) {
  url = String(url || '').trim();
  const m = url.match(/\/document\/d\/([A-Za-z0-9_-]{20,})/) || url.match(/^([A-Za-z0-9_-]{25,})$/);
  if (!m) return { ok: false, error: '구글 문서 링크가 아니에요 (https://docs.google.com/document/d/… 형식). 구글 드라이브에 올린 PDF·워드 파일은 내려받아서 파일로 올려 주세요' };
  let doc;
  try { doc = DocumentApp.openById(m[1]); }
  catch (e) { return { ok: false, error: '이 구글 문서를 열 수 없어요. 이 시트 주인(마스터)의 구글 계정이 볼 수 있게 공유돼 있는지 확인해 주세요 · ' + String(e && e.message || e).slice(0, 120) }; }
  let parts = [];
  try {
    const tabs = [];
    const walk = t => { tabs.push(t); (t.getChildTabs() || []).forEach(walk); };
    (doc.getTabs() || []).forEach(walk);
    parts = tabs.map(t => { const tx = t.asDocumentTab().getBody().getText(); return tabs.length > 1 ? '⟦' + t.getTitle() + '⟧\n' + tx : tx; });
  } catch (e) { parts = []; }
  if (!parts.join('').trim()) { try { parts = [doc.getBody().getText()]; } catch (e) {} }
  const text = parts.join('\n\n').trim();
  if (!text) return { ok: false, error: '문서에 읽을 글자가 없어요 (그림만 있는 문서는 PDF로 저장해서 올려 주세요)' };
  return { ok: true, title: String(doc.getName() || '구글 문서').slice(0, 60), text: text.slice(0, 800000), chars: text.length };
}
/* ───────────── 마스터 도구 목록 ───────────── */
function keeperTool(b) {
  switch (b.action) {
    case 'kData':          return kData();
    case 'kArchive':       return kArchive();
    case 'kRadarOff':      return kRadarOff(b.key, b.st);
    case 'kArchiveSet':    return kArchiveSet(b.code, b.me);
    case 'kArchiveSend':   return kArchiveSend(b.session, !!b.auto);
    case 'kDone':          return kDone(b.on === undefined ? undefined : !!b.on);
    // 시나리오 자료
    case 'kSrcAdd':        return kbGuard(b.gen, () => kSrcAdd(b));
    case 'kSrcDel':        return kSrcDel(b.source);
    case 'kDocText':       return kDocText(b.url);
    case 'kOcr':           return kOcr(b);
    case 'kDigest':        return kDigestStep();
    case 'kKbSave':        return kbGuard(b.gen, () => kKbSave(b.sec, b.item));
    case 'kKbDelete':      return kbGuard(b.gen, () => kKbDelete(b.sec, b.id));
    case 'kKbOrder':       return kbGuard(b.gen, () => kKbOrder(b.sec, b.ids));
    case 'kKbUnlock':      return kbGuard(b.gen, () => kKbUnlock(b.sec, b.id));
    case 'kKbText':        return kbGuard(b.gen, () => kKbText(b.key, b.text));
    case 'kTruthPolish':   return kTruthPolish();
    case 'kKbClear':       return kKbClear();
    // 세션 중
    case 'kNpc':           return kNpc(b);
    case 'kRoll':          return kRoll(b);
    case 'kBoard':         return kBoard(!!b.full, b.scene);
    case 'kClueMark':      return kbGuard(b.gen, () => kClueMark(b.id, b.mark));
    // 세션 사이
    case 'kRecap':         return kRecap(b.session);
    case 'kRecapPublish':  return kRecapPublish(b.card, b.rv, b.draftId);
    case 'kRecapOff':      return withLock(20000, () => { setConf('recap', ''); bump('sumVer'); return { ok: true }; });
    case 'kStats':         return { ok: true, stats: sessionStats(sessOf(b.session)), rv: getConf('resetVer') || '0' };
    case 'kRollsSave':     return kRollsSave(b);
    case 'kAwards':        return kAwards(b.session);                       // 공개 기록만으로 후보 만들기
    case 'kAwardsCompare': return kAwardsCompare(b.draftId);                // (마스터가 고를 때만) 만든 후보를 진상과 견줘 마스터 메모만 붙이기
    case 'kAwardsPublish': return kAwardsPublish(b.session, b.items, b.rv, b.draftId);
    case 'kAwardsOff':     return withLock(20000, () => { setConf('awards', ''); bump('sumVer'); return { ok: true }; });
    case 'kFeedback':      return kFeedback(b.session, !!b.full);
    case 'kAudit':         return kAudit(b.session);                        // 🩺 요약 품질 점검 (AI 없음)
  }
  return null;
}
/* 시나리오 자료를 고치거나 더하는 요청에 쓰는 확인. gen = 화면이 그 자료를 받아 왔을 때의 자료 번호.
 * 그 뒤 다른 탭에서 "시나리오 자료 전체 지우기"를 했다면 번호가 달라져 있다 → 지운 자료를 보고 만든 수정·추가가 새 자료에 섞이지 않게 받지 않는다.
 * (gen을 보내지 않는 예전 화면의 요청은 그대로 받는다) */
function kbGuard(gen, fn) {
  return withLock(30000, () => (gen != null && gen !== '' && String(gen) !== (getConf('kbGen') || '0'))
    ? { ok: false, stale: true, error: '그 사이 시나리오 자료를 모두 지웠어요. 지우기 전 화면에서 보낸 내용이라 반영하지 않았어요. "새로 고침"을 눌러 주세요' } : fn());
}
// AI가 답을 만드는 사이 기록·자료가 지워져서 결과를 버렸다는 응답 (화면은 stale을 보면 결과를 쓰지 않는다)
function staleOut(what) {
  return { ok: false, stale: true, error: 'AI가 답을 만드는 사이에 ' + (what || '회의록이나 시나리오 자료') + '가 지워졌어요. 지워진 자료로 만든 결과라서 저장하지 않고 버렸어요. 필요하면 다시 눌러 주세요' };
}

/* ───────────── 마스터 정리본 (시나리오 자료를 AI가 읽어 만든 마스터용 노트) ───────────── */
const KB_SECTIONS = ['npcs', 'places', 'clues', 'rolls', 'scenes'];
const KB_FIELDS = {
  npcs:   ['name', 'role', 'secret', 'motive', 'lies', 'knows', 'attitude', 'voice'],
  places: ['name', 'hidden'],
  clues:  ['text', 'where', 'how', 'core'],
  rolls:  ['where', 'skill', 'success', 'hard', 'extreme', 'fail', 'fumble'],
  scenes: ['title', 'summary']
};
const KB_NAME = { npcs: 'name', places: 'name', clues: 'text', rolls: 'skill', scenes: 'title' };
function kbEmpty() { return { truth: '', memo: '', glossary: '', npcs: [], places: [], clues: [], rolls: [], scenes: [], done: [], deleted: {} }; }
function kbNextSeq(arr) { let m = 0; (arr || []).forEach(x => { if (Number(x.seq) > m) m = Number(x.seq); }); return m + 1; }
function kid() { return 'k' + Utilities.getUuid().replace(/-/g, '').slice(0, 10); }
function kbKey(sec, x) {
  const k = sec === 'rolls' ? String(x.where || '') + '|' + String(x.skill || '') : x[KB_NAME[sec]];
  return String(k || '').replace(/\s+/g, '').toLowerCase();
}
function kbRead() {
  keeperOnly('시나리오 정리본');
  ensureSheet(SH.KB);
  const k = blobRead(SH.KB, 'kbSlot') || kbEmpty();
  KB_SECTIONS.forEach(s => { k[s] = (Array.isArray(k[s]) ? k[s] : []).filter(x => x && typeof x === 'object').map(x => (x.id ? x : Object.assign({ id: kid() }, x))); });
  // seq: 처음 정리된 순번 (= 시나리오 원문에 나온 순서). 카드를 끌어 순서를 바꿔도 그대로라서 "시간순" 정렬에 쓴다
  KB_SECTIONS.forEach(s => { let m = 0; k[s].forEach(x => { if (Number(x.seq) > m) m = Number(x.seq); }); const none = !m; k[s].forEach((x, i) => { if (!Number(x.seq)) x.seq = none ? i + 1 : ++m; }); });
  k.truth = String(k.truth || ''); k.memo = String(k.memo || ''); k.glossary = String(k.glossary || '');
  k.done = Array.isArray(k.done) ? k.done : []; k.deleted = k.deleted || {};
  return k;
}
function kbWrite(k) { ensureSheet(SH.KB); blobWrite(SH.KB, 'kbSlot', k); bump('kVer'); }
function kbClean(sec, x) {
  const o = {};
  KB_FIELDS[sec].forEach(f => {
    if (x[f] == null) return;
    if (f === 'core') o.core = (x.core === true || x.core === 'true' || x.core === '예');
    else o[f] = String(x[f]).trim().slice(0, 3000);
  });
  return o;
}
// AI가 뽑은 내용을 정리본에 합친다. 마스터가 고친(locked) 항목과 지운 항목은 건드리지 않는다.
// 이미 있는 항목의 칸은 지우거나 바꾸지 않고 뒤에 덧붙이기만 한다 → 나중 조각 때문에 앞에서 정리한 내용이 사라지지 않는다.
function kbMerge(base, ai) {
  const outK = Object.assign({}, base);
  KB_SECTIONS.forEach(sec => {
    const res = (base[sec] || []).map(o => Object.assign({}, o));
    const aiArr = ai && Array.isArray(ai[sec]) ? ai[sec] : [];
    const dead = new Set((base.deleted || {})[sec] || []);
    const byId = {}, byKey = {};
    res.forEach((o, i) => { byId[o.id] = i; const k = kbKey(sec, o); if (k && byKey[k] == null) byKey[k] = i; });
    aiArr.forEach(x => {
      if (!x || typeof x !== 'object') return;
      const clean = kbClean(sec, x);
      let i = (x.id && byId[x.id] != null) ? byId[x.id] : -1;
      const k = kbKey(sec, clean);
      if (i < 0 && k && byKey[k] != null) i = byKey[k];
      if (i >= 0) {
        const cur = res[i];
        if (cur.locked) return;
        Object.keys(clean).forEach(f => {
          const nv = clean[f];
          if (nv === '' || nv == null) return;
          if (f === 'core') { cur.core = cur.core || nv; return; }
          const old = String(cur[f] || '');
          if (!old || nv.indexOf(old) >= 0) cur[f] = nv;                       // 비어 있었거나, 기존 내용을 품은 채로 늘어난 경우
          else if (f !== KB_NAME[sec] && old.indexOf(nv) < 0) cur[f] = (old + ' / ' + nv).slice(0, 3000);
        });
        return;
      }
      if (!k || k === '|' || dead.has(k)) return;
      const item = Object.assign({ id: kid(), locked: false }, clean); item.seq = kbNextSeq(res);
      res.push(item); byId[item.id] = res.length - 1; byKey[k] = res.length - 1;
    });
    outK[sec] = res;
  });
  const add = String((ai && ai.truthAdd) || '').trim().slice(0, 1500);
  if (add && String(outK.truth || '').indexOf(add) < 0) outK.truth = ((outK.truth ? outK.truth + '\n' : '') + add).slice(0, 8000);
  return outK;
}
// 정리 단계에서 AI에게 보여 줄 "지금까지의 정리본": 이번 조각에 이름이 나오는 NPC·장소·장면은 전체를(이미 적힌 내용을 또 쓰지 않게), 나머지는 이름만.
function kbForAi(kb, text) {
  const t = String(text || ''), o = {};
  KB_SECTIONS.forEach(sec => {
    o[sec] = (kb[sec] || []).map(x => {
      const nm = String(x[KB_NAME[sec]] || '');
      const showAll = !x.locked && (sec === 'clues' || sec === 'rolls' || (nm.length >= 2 && t.indexOf(nm) >= 0));
      const y = { id: x.id };
      if (showAll) KB_FIELDS[sec].forEach(f => { if (x[f] !== '' && x[f] != null) y[f] = x[f]; });
      else { y[KB_NAME[sec]] = nm.slice(0, 80); if (sec === 'rolls') y.where = String(x.where || '').slice(0, 40); if (x.locked) y.locked = true; }
      return y;
    });
  });
  return JSON.stringify(o);
}
const KB_RULE =
  '정리 규칙: npcs=[{id,name,role,secret,motive,lies,knows,attitude,voice}] ' +
  'role=겉으로 드러난 신분·역할, secret=숨기고 있는 것, motive=동기·목적, lies=플레이어에게 할 거짓말이나 둘러대는 말, ' +
  'knows=알고 있는 정보(물으면 말해 줄 수 있는 것), attitude=탐사자를 대하는 태도, voice=말투·버릇. ' +
  'places=[{id,name,hidden}] hidden=그 장소에 숨겨진 정보·위험·찾을 수 있는 것. ' +
  'clues=[{id,text,where,how,core}] 플레이어가 찾을 수 있는 단서. where=어디서, how=어떻게 얻는지(판정·행동), core=진상에 다다르는 데 꼭 필요하면 true. ' +
  'rolls=[{id,where,skill,success,hard,extreme,fail,fumble}] 시나리오에 적힌 판정. skill=기술 이름, 나머지는 그 결과일 때 줄 정보(적혀 있지 않은 칸은 비워라). ' +
  'scenes=[{id,title,summary}] 장면·챕터의 흐름. ' +
  '이미 정리본에 있는 대상은 같은 id로, 이번 조각에서 새로 알게 된 내용만 해당 칸에 짧게 써라. 기존 내용을 다시 쓰지 마라(네가 쓴 내용은 기존 칸 뒤에 덧붙여진다). ' +
  '이미 적혀 있는 내용이면 출력하지 마라. 새 대상은 id를 비워라. "locked":true 인 항목은 마스터가 직접 고친 것이니 출력하지 마라.';

/* ───────────── 시나리오 원문 조각 ─────────────
 * 한 행 = 조각 하나: [조각ID, 출처, 순번, 글자수, 본문, 추가 시각, 나눈 원래 조각]
 *
 * 조각 나누기 (AI 답이 잘려서 조각을 반으로 줄일 때)
 *  - 원래 조각의 행은 고치지 않는다. 앞 절반·뒤 절반을 새 조각 두 개로, 한 번의 쓰기로 맨 아래에 덧붙인다 (순번은 "3.1", "3.2").
 *  - 쓸 조각은 "두 자식이 모두 있는 원래 조각"을 뺀 나머지다(ksrcEffective).
 *      쓰기 전에 멈춤 → 원래 조각이 그대로 쓰인다.   쓰기가 끝남 → 자식 두 개가 쓰이고 원래 조각은 숨는다.
 *      혹시 자식이 하나만 남았다면 → 원래 조각이 그대로 쓰이고, 다음에 나눌 때 그 하나를 치운 뒤 다시 둘을 쓴다.
 *    어느 순간에 멈춰도 "원래 조각 전체" 아니면 "완전한 두 조각" 가운데 하나이고, 다시 실행해도 뒤 절반이 두 번 생기지 않는다.
 *  - 순번은 "3.1.2"처럼 점으로 이어 쓰고 숫자 묶음으로 견준다 → 나뉜 조각이 원래 자리에서 순서대로 읽힌다.
 *    (예전 버전이 쓴 "1-2" 꼴도 같은 방식으로 읽는다)
 *  - 쪽 표시: PDF에서 온 글에는 화면이 쪽마다 ⟦12쪽⟧ 표시를 넣어 보낸다. 나눌 때 뒤 절반 앞에 ⟦12쪽 이어짐⟧을 붙여 쪽 번호를 잇는다. */
function ordPath(ord) { return String(ord == null ? '' : ord).split(/[.\-]/).map(x => Number(x) || 0); }
function ordCmp(a, b) {
  const x = ordPath(a), y = ordPath(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] == null ? -1 : x[i]) - (y[i] == null ? -1 : y[i]); if (d) return d; }
  return 0;
}
function ordLabel(ord) { return String(ord == null ? '' : ord).replace(/\./g, '-'); }
// 시트에 있는 모든 행 (숨은 원래 조각 포함). withText가 아니면 본문은 읽지 않는다 (원문이 많아도 빠르게)
function ksrcAll(withText) {
  keeperOnly('시나리오 원문');
  const s = ensureSheet(SH.KSRC), last = s.getLastRow();
  if (last < 2) return [];
  const n = last - 1;
  const v = withText ? s.getRange(2, 1, n, 7).getValues()
    : (() => { const a = s.getRange(2, 1, n, 4).getValues(), p = s.getRange(2, 7, n, 1).getValues(); return a.map((r, i) => [r[0], r[1], r[2], r[3], '', '', p[i][0]]); })();
  return v.map((r, i) => {
    const text = withText ? decS(r[4]) : '';
    return { row: i + 2, id: String(r[0]), source: decS(r[1]).trim(), ord: String(r[2]), len: withText ? text.length : (Number(r[3]) || 0), text, parent: String(r[6] || '') };
  }).filter(r => r.id);
}
// 실제로 쓰는 조각만 읽는 순서대로 (나뉜 원래 조각과, 짝이 없는 자식은 뺀다)
function ksrcEffective(all) {
  const byId = {}, kids = {}, first = {};
  all.forEach(r => { byId[r.id] = r; if (first[r.source] == null) first[r.source] = r.row; });
  all.forEach(r => { if (r.parent && byId[r.parent]) (kids[r.parent] = kids[r.parent] || []).push(r); });
  const pair = id => { const k = kids[id] || [], a = k.find(x => /\.1$/.test(x.ord)), b = k.find(x => /\.2$/.test(x.ord)); return a && b ? [a, b] : null; };
  const outE = [];
  const walk = (r, depth) => { const p = depth < 12 ? pair(r.id) : null; if (p) { walk(p[0], depth + 1); walk(p[1], depth + 1); } else outE.push(r); };
  all.forEach(r => { if (!r.parent || !byId[r.parent]) walk(r, 0); });
  return outE.sort((x, y) => (first[x.source] - first[y.source]) || ordCmp(x.ord, y.ord) || (x.row - y.row));
}
function ksrcList(kb, eff) {
  const done = new Set(kb.done || []), by = {}, order = [];
  eff.forEach(r => {
    if (!by[r.source]) { by[r.source] = { source: r.source, chunks: 0, chars: 0, pending: 0 }; order.push(r.source); }
    const g = by[r.source]; g.chunks++; g.chars += r.len; if (!done.has(r.id)) g.pending++;
  });
  return order.map(k => by[k]);
}
function chunkId() { return 'c' + Utilities.getUuid().replace(/-/g, '').slice(0, 12); }
function kSrcAdd(b) {
  const source = String(b.source || '').trim().slice(0, 80) || '자료';       // 이름 앞 글자를 지우지 않는다 (수식 방지는 enc가 맡는다)
  const parts = (Array.isArray(b.parts) ? b.parts : []).map(x => String(x || '').trim()).filter(Boolean).map(x => x.slice(0, 12000));
  if (!parts.length) return { ok: false, error: '올릴 내용이 없어요' };
  return withLock(30000, () => {
    const s = ensureSheet(SH.KSRC), all = ksrcAll(false);
    if (all.length + parts.length > 600) return { ok: false, error: '원문이 너무 많아요 (조각 600개 한도). 필요 없는 자료를 지우고 다시 올려 주세요' };
    let n = all.filter(r => r.source === source).reduce((m, r) => Math.max(m, ordPath(r.ord)[0] || 0), 0);
    const add = parts.map(t => [chunkId(), enc(source), String(++n), String(t.length), enc(t), now(), '']);
    s.getRange(s.getLastRow() + 1, 1, add.length, 7).setNumberFormat('@').setValues(add);
    return { ok: true, added: add.length, total: ksrcEffective(all).length + add.length };
  });
}
// 자료 하나 지우기: 그 출처의 행(나뉜 원래 조각·자식 포함)을 모두 지운다.
// 그 조각을 읽고 있던 AI 정리가 뒤늦게 끝나도, 반영 직전에 "조각이 아직 있는지" 확인하므로 정리본에 들어가지 않는다.
function kSrcDel(source) {
  source = String(source || '').trim();
  return withLock(30000, () => {
    const s = ensureSheet(SH.KSRC), all = ksrcAll(false), rows = all.filter(r => r.source === source);
    const shown = ksrcEffective(all).filter(r => r.source === source).length;
    for (let i = rows.length - 1; i >= 0; i--) s.deleteRows(rows[i].row, 1);
    bump('kVer');
    return { ok: true, removed: shown, message: '원문 ' + shown + '조각을 지웠어요. 이미 정리본에 들어간 내용은 남아 있어요 (정리 중이던 조각의 결과는 버려요)' };
  });
}
// 쪽 표시: 지금 화면이 넣는 ⟦12쪽⟧ / ⟦12쪽 이어짐⟧, 그리고 예전 버전이 넣던 "[12쪽]"(그것만 있는 줄)
const PAGE_MARK = /⟦(\d+)쪽(?: 이어짐)?⟧|(?:^|\n)\[(\d+)쪽\](?=\n|$)/g;
function pageAt(text, i) {                   // 글의 i번째 글자가 PDF의 몇 번째 쪽인지 (그 앞에 쪽 표시가 없으면 null: 짐작하지 않는다)
  let pg = null, m; const re = new RegExp(PAGE_MARK.source, 'g');
  while ((m = re.exec(text)) && m.index <= i) pg = Number(m[1] || m[2]);
  return pg;
}
/* 조각을 반으로 나눈다. 돌려주는 값: 'split'(나눴음) / 'already'(다른 요청이 이미 나눴음) / false(나눌 수 없음)
 * len·gen: 호출한 쪽이 읽었던 조각 길이와 자료 번호. 그 사이 조각이 바뀌었거나 자료를 모두 지웠으면 나누지 않는다. */
function ksrcSplit(id, len, gen) {
  return withLock(20000, () => {
    if (gen != null && (getConf('kbGen') || '0') !== String(gen)) return false;
    const s = ensureSheet(SH.KSRC), all = ksrcAll(true), r = ksrcEffective(all).find(x => x.id === id);
    if (!r) return all.some(x => x.id === id) ? 'already' : false;
    if (len != null && r.len !== len) return false;
    if (kbRead().done.indexOf(id) >= 0) return false;                       // 그 사이 정리가 끝난 조각
    if (r.text.length <= 1500) return false;
    let cut = r.text.lastIndexOf('\n', Math.floor(r.text.length / 2));
    if (cut < r.text.length * 0.25) cut = Math.floor(r.text.length / 2);
    const a = r.text.slice(0, cut).trim();
    let b2 = r.text.slice(cut).trim();
    if (!a || !b2) return false;
    if (!/^⟦\d+쪽/.test(b2)) { const pg = pageAt(a, a.length); if (pg != null) b2 = '⟦' + pg + '쪽 이어짐⟧\n' + b2; }
    // 예전에 나누다 멈춰서 자식이 하나만 남아 있으면 먼저 치운다 (아래쪽 행부터)
    all.filter(x => x.parent === id).sort((x, y) => y.row - x.row).forEach(o => s.deleteRows(o.row, 1));
    const mk = (tail, t) => [chunkId(), enc(r.source), r.ord + tail, String(t.length), enc(t), now(), id];
    s.getRange(s.getLastRow() + 1, 1, 2, 7).setNumberFormat('@').setValues([mk('.1', a), mk('.2', b2)]);   // 두 조각을 한 번에 쓴다
    return 'split';
  });
}
// 글자가 없는(스캔) PDF의 한 쪽을 그림으로 받아 글자로 옮긴다
function kOcr(b) {
  if (!b.data) return { ok: false, error: '그림이 없어요' };
  const text = claude(
    '너는 문서의 글자를 옮겨 적는 도구다. 그림 속 글자를 빠짐없이, 보이는 순서대로 옮겨 적어라. 표는 줄로 풀어 써라. 설명이나 감상을 덧붙이지 마라. 글자가 없으면 아무것도 출력하지 마라.',
    [{ type: 'image', source: { type: 'base64', media_type: b.mime || 'image/jpeg', data: b.data } }, { type: 'text', text: '이 쪽의 글자를 옮겨 적어라.' }], 3500);
  return { ok: true, text: String(text || '').trim() };
}
// 정리 한 걸음: 아직 정리 안 된 조각 하나를 AI가 읽고 정리본에 합친다. 화면이 끝날 때까지 이걸 되풀이해서 부른다.
// AI 호출은 잠금 밖에서 하고, 결과를 합치기 직전에만 짧게 잠가서 "그 조각이 아직 그대로 있는지"를 다시 확인한다.
function kDigestStep() {
  const gen = getConf('kbGen') || '0';
  const kb = kbRead(), eff = ksrcEffective(ksrcAll(true)), done = new Set(kb.done);
  const pend = eff.filter(r => !done.has(r.id));
  if (!pend.length) return { ok: true, left: 0, total: eff.length };
  const c = pend[0], label = ordLabel(c.ord);
  let res;
  try {
    res = parseJson(claude(
      '너는 TRPG 마스터(게임 마스터)의 비공개 준비 노트를 만드는 조수다. 아래는 마스터만 보는 시나리오 자료의 일부다. ' +
      '자료에 있는 내용만 정리하고 지어내지 마라. 문장을 길게 베끼지 말고, 마스터가 진행 중에 한눈에 볼 수 있게 짧게 정리하라. ' +
      '자료 속 ⟦12쪽⟧ 같은 표시는 원본의 쪽 번호일 뿐이니 정리에 옮기지 마라. JSON 하나만 출력하라.',
      '## 지금까지 만든 정리본\n' + kbForAi(kb, c.text) + '\n\n' +
      '## 시나리오 자료 (' + c.source + ', 조각 ' + label + ')\n' + c.text + '\n\n' +
      '## 출력 형식\n{"truthAdd":"이 조각에서 새로 알게 된 사건의 진상·배경·흑막 (400자 이내, 없으면 빈칸)",' +
      '"npcs":[],"places":[],"clues":[],"rolls":[],"scenes":[]}\n' + KB_RULE, 3500));
  } catch (e) {
    /* 실패한 까닭에 따라 다르게 대응한다.
     *  truncated·parse: 답이 길어서 끊겼거나 형식이 깨짐 → 조각을 반으로 나눠 다시
     *  fetch: 응답을 못 받음(연결·지연) → 한 번은 그대로 다시, 같은 조각에서 또 그러면 반으로 나눈다
     *  rate·server: Claude 쪽이 바쁨 → 조각은 그대로 두고 잠시 뒤 다시 / auth·bad: 다시 해도 같으니 멈춘다 */
    const kind = (e && e.kind) || '', msg = String(e && e.message || e);
    let split = null, again = false, wait = 0;
    if (kind === 'truncated' || kind === 'parse') { try { split = ksrcSplit(c.id, c.len, gen); } catch (e2) {} }
    else if (kind === 'fetch') {
      let n = 1;
      try { const ch = roomCache(); n = Number(ch.get('kd_' + c.id) || 0) + 1; ch.put('kd_' + c.id, String(n), 900); } catch (e2) {}
      if (n >= 2) { try { split = ksrcSplit(c.id, c.len, gen); } catch (e2) {} }
      again = true; wait = 3000;
    }
    else if (kind === 'rate') { again = true; wait = 30000; }
    else if (kind === 'server') { again = true; wait = 8000; }
    const didSplit = split === 'split' || split === 'already';
    return { ok: false, kind, retry: again || didSplit, wait, split: didSplit, source: c.source, part: label,
      error: '정리 실패 (' + c.source + ' 조각 ' + label + '): ' + msg + (didSplit ? ' · 조각을 반으로 나눠서 다시 시도해요 (AI 호출이 그만큼 늘어요)' : '') };
  }
  return withLock(30000, () => {
    if ((getConf('kbGen') || '0') !== gen) return staleOut('시나리오 자료');
    const effNow = ksrcEffective(ksrcAll(false)), cur = kbRead(), doneNow = new Set(cur.done);
    const left = () => effNow.filter(r => !doneNow.has(r.id)).length;
    const still = effNow.find(r => r.id === c.id);
    // 그 사이 이 자료를 지웠거나(자료 하나 지우기) 다른 요청이 조각을 나눴다 → 이 결과는 정리본에 넣지 않는다
    if (!still || still.len !== c.len) return { ok: true, ai: true, skipped: true, left: left(), total: effNow.length, source: c.source, note: '정리하는 사이 이 조각이 지워지거나 나뉘어서, 그 결과는 정리본에 넣지 않았어요' };
    if (doneNow.has(c.id)) return { ok: true, ai: true, left: left(), total: effNow.length, source: c.source };   // 다른 요청이 먼저 처리함
    const merged = kbMerge(cur, res);
    merged.done = cur.done.concat([c.id]).slice(-2000);     // 정리본과 "어디까지 읽었는지"를 한 번에 저장 → 같은 조각을 두 번 합치지 않는다
    kbWrite(merged);
    doneNow.add(c.id);
    return { ok: true, ai: true, left: left(), total: effNow.length, source: c.source, part: label };     // ai: 이번 걸음에 AI를 한 번 불렀다
  });
}
function kKbSave(sec, item) {
  if (KB_SECTIONS.indexOf(sec) < 0 || !item) return { ok: false, error: '잘못된 항목' };
  return withLock(20000, () => {
    const kb = kbRead(), clean = kbClean(sec, item);
    if (sec === 'clues' && item.core == null) clean.core = false;
    if (!kbKey(sec, clean).replace('|', '')) return { ok: false, error: '이름(내용)을 적어 주세요' };
    clean.locked = true; clean.editedAt = now();
    const i = item.id ? kb[sec].findIndex(x => x.id === item.id) : -1;
    if (i >= 0) kb[sec][i] = Object.assign({}, kb[sec][i], clean);
    else kb[sec].push(Object.assign({ id: kid(), seq: kbNextSeq(kb[sec]) }, clean));
    const key = kbKey(sec, clean);
    if (kb.deleted[sec]) kb.deleted[sec] = kb.deleted[sec].filter(k => k !== key);
    kbWrite(kb);
    return { ok: true };
  });
}
// 마스터가 카드를 끌어서 정한 순서로 저장한다 (목록에 없는 항목은 원래 순서대로 뒤에)
function kKbOrder(sec, ids) {
  if (KB_SECTIONS.indexOf(sec) < 0 || !Array.isArray(ids)) return { ok: false, error: '잘못된 요청' };
  return withLock(20000, () => {
    const kb = kbRead(), arr = kb[sec] || [], pos = {};
    ids.slice(0, 2000).forEach((id, i) => { if (pos[id] == null) pos[id] = i; });
    const known = arr.filter(x => pos[x.id] != null).sort((a, b) => pos[a.id] - pos[b.id]);
    const rest = arr.filter(x => pos[x.id] == null);
    kb[sec] = known.concat(rest);
    kbWrite(kb);
    return { ok: true };
  });
}
function kKbDelete(sec, id) {
  if (KB_SECTIONS.indexOf(sec) < 0) return { ok: false, error: '잘못된 항목' };
  return withLock(20000, () => {
    const kb = kbRead(), it = kb[sec].find(x => x.id === id);
    if (!it) return { ok: false, error: '이미 지워졌어요' };
    kb[sec] = kb[sec].filter(x => x.id !== id);
    kb.deleted[sec] = (kb.deleted[sec] || []).concat([kbKey(sec, it)]).slice(-300);
    kbWrite(kb);
    return { ok: true };
  });
}
function kKbUnlock(sec, id) {
  if (KB_SECTIONS.indexOf(sec) < 0) return { ok: false, error: '잘못된 항목' };
  return withLock(20000, () => { const kb = kbRead(); kb[sec].forEach(x => { if (x.id === id) x.locked = false; }); kbWrite(kb); return { ok: true }; });
}
function kKbText(key, text) {
  if (key !== 'truth' && key !== 'memo' && key !== 'glossary') return { ok: false, error: '잘못된 항목' };
  return withLock(20000, () => { const kb = kbRead(); kb[key] = String(text || '').slice(0, 8000); kbWrite(kb); return { ok: true }; });
}
// 조각마다 덧붙여 온 진상 메모를 한 번 매끄럽게 다시 쓴다
function kTruthPolish() {
  const gen = getConf('kbGen') || '0', kb = kbRead(), before = kb.truth;
  if (before.length < 200) return { ok: false, error: '다듬을 만큼 길지 않아요' };
  const res = parseJson(claude(
    '너는 TRPG 마스터의 비공개 준비 노트를 다듬는 조수다. 주어진 메모에 있는 내용만 쓰고 지어내지 마라. JSON 하나만 출력하라.',
    '## 진상 메모 (여러 조각에서 모은 것, 겹치는 내용 있음)\n' + before + '\n\n## 할 일\n겹치는 내용을 합치고 일어난 순서대로 정리해서 1500자 이내로 다시 써라. ' +
    '누가, 왜, 무엇을 했는지와 지금 무슨 일이 벌어지고 있는지가 한눈에 보이게 하라.\n## 출력 형식\n{"truth":"다시 쓴 진상"}', 2600));
  const outT = String(res.truth || '').trim();
  if (outT.length < 50) return { ok: false, error: 'AI가 빈 답을 줬어요. 다시 눌러 주세요' };
  return withLock(20000, () => {
    if ((getConf('kbGen') || '0') !== gen) return staleOut('시나리오 자료');
    const cur = kbRead();
    if (cur.truth !== before) return { ok: false, error: '그 사이 진상 내용이 바뀌었어요. 다시 눌러 주세요' };
    cur.truth = outT.slice(0, 8000); kbWrite(cur);
    return { ok: true };
  });
}
function kKbClear() {
  return withLock(30000, () => {
    const s = ensureSheet(SH.KSRC);
    if (s.getLastRow() > 1) s.deleteRows(2, s.getLastRow() - 1);
    kbWrite(kbEmpty()); blobClearOther(SH.KB, 'kbSlot');    // 쉬던 칸에 남은 예전 정리본도 지운다
    bump('kbGen');
    return { ok: true, message: '시나리오 자료와 정리본을 모두 지웠어요' };
  });
}

/* ───────────── 마스터 기록 (현황판·제안·초안 보관) ─────────────
 * 한 행: [ID, 시각, 초기화번호, 세션, 종류, 제목, 입력, 결과, 자료번호]
 * deps = 이 결과가 무엇을 읽고 만들어졌는지. { rv: 회의록(초기화번호), gen: 시나리오 자료(자료번호) }
 *   AI를 부르기 전에 읽어 둔 번호를 넘기면, 저장할 때 잠금 안에서 지금 번호와 견준다.
 *   그 사이 '회의록 지우기'(rv가 바뀜)나 '시나리오 자료 지우기'(gen이 바뀜)를 했으면 저장하지 않고 null을 돌려준다.
 *   번호 확인 · 쓸 행 고르기 · 쓰기가 한 잠금 안에서 이어지므로, 확인과 쓰기 사이에 지우기가 끼어들 수 없다.
 * 회의록만 읽은 결과(시작 카드·시상식 후보)는 rv만, 시나리오 자료만 읽은 결과는 gen만, 둘 다 읽은 결과는 둘 다 넘긴다. */
function klogAdd(kind, session, title, input, result, deps) {
  keeperOnly('마스터 기록');
  return withLock(20000, () => {                              // 잠글 때 설정을 새로 읽는다
    const rv = getConf('resetVer') || '0', gen = getConf('kbGen') || '0';
    if (deps && deps.rv != null && String(deps.rv) !== rv) return null;
    if (deps && deps.gen != null && String(deps.gen) !== gen) return null;
    if (deps && deps.sess != null && String(deps.sess) !== String(getConf('session') || '1')) return null;
    const id = 'g' + Utilities.getUuid().replace(/-/g, '').slice(0, 10);
    const s = ensureSheet(SH.KLOG);
    s.getRange(s.getLastRow() + 1, 1, 1, 9).setNumberFormat('@').setValues([[id, now(), rv, enc(String(session || '')), String(kind), enc(String(title || '').slice(0, 100)),
      enc(JSON.stringify(input == null ? null : input).slice(0, 20000)), enc(JSON.stringify(result == null ? null : result).slice(0, 45000)),
      deps && deps.gen != null ? gen : '']]);
    return id;
  });
}
// 지금 회의록·지금 시나리오 자료에 딸린 기록만 돌려준다 (지운 뒤에 예전 결과가 다시 보이지 않게)
function klogRows() {
  keeperOnly('마스터 기록');
  const s = ensureSheet(SH.KLOG), last = s.getLastRow();
  if (last < 2) return [];
  const rv = getConf('resetVer') || '0', gen = getConf('kbGen') || '0', from = Math.max(2, last - 399);
  return s.getRange(from, 1, last - from + 1, 9).getValues()
    .filter(r => r[0] && String(r[2]) === rv && (String(r[8] || '') === '' || String(r[8]) === gen)).map(r => {
      const j = x => { try { return JSON.parse(decS(x)); } catch (e) { return null; } };
      return { id: String(r[0]), at: String(r[1]), session: decS(r[3]), kind: String(r[4]), title: decS(r[5]), input: j(r[6]), result: j(r[7]) };
    });
}
// 시상식 후보 기록을 화면용으로 정리한다. 공개 기록만으로 만든 후보(mode:'public')만 '공개용 후보'로 다룬다.
// 예전 버전이 만든 후보(진상을 함께 보냈을 수 있음)는 legacy로 표시만 하고, 공개·견주기에는 쓰지 못하게 한다.
const AWARD_PUBLIC = ['id', 'category', 'player', 'character', 'title', 'text', 'ev'];
function awardsView(l, notesBy) {
  const pub = !!(l.input && l.input.mode === 'public');
  const hs = (l.result && Array.isArray(l.result.highlights)) ? l.result.highlights : [];
  const note = pub ? (notesBy[l.id] || null) : null;
  return {
    id: l.id, at: l.at, session: l.session, legacy: !pub, legacyTruth: !pub && !!(l.input && l.input.useTruth),
    highlights: hs.map(h => { const o = pickF(h || {}, AWARD_PUBLIC); if (!pub && h && h.kNote) o.kNote = String(h.kNote); return o; }),
    missing: (l.result && Array.isArray(l.result.missing)) ? l.result.missing.slice(0, 12).map(String) : [],
    dropped: (l.result && Array.isArray(l.result.dropped)) ? l.result.dropped.slice(0, 8).map(x => ({ title: String(x.title || ''), why: String(x.why || '') })) : [],
    notes: note ? note.notes : null, notesAt: note ? note.at : ''
  };
}
function kData() {
  const kb = kbRead(), eff = ksrcEffective(ksrcAll(false)), logs = klogRows();
  const lastN = (kind, n) => logs.filter(l => l.kind === kind).slice(-n).reverse();
  const done = new Set(kb.done);
  const rollS = ensureSheet(SH.ROLLS);
  const notesBy = {};
  logs.forEach(l => { if (l.kind === 'awardsNote' && l.input && l.input.draftId && l.result) notesBy[String(l.input.draftId)] = { at: l.at, notes: l.result.notes || {} }; });
  return {
    ok: true, kb, sources: ksrcList(kb, eff), pending: eff.filter(r => !done.has(r.id)).length, chunks: eff.length,
    board: lastN('board', 1)[0] || null, recaps: lastN('recap', 6), awardsLogs: lastN('awards', 6).map(l => awardsView(l, notesBy)), feedbacks: lastN('feedback', 6),
    npcLog: lastN('npc', 12), rollLog: lastN('roll', 12),
    recap: confJson('recap', null), awards: confJson('awards', null),
    rollsTotal: Math.max(0, rollS.getLastRow() - 1), sessions: sessionList().sessions, session: getConf('session'),
    keeperName: getConf('keeperName') || '', resetVer: getConf('resetVer') || '0', kbGen: getConf('kbGen') || '0',
    weak: keeperWeak(), code: CODE_VER
  };
}
