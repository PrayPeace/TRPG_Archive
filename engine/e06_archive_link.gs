/* TRPG Archive 엔진 · 서고로 보내기 · Deepgram 임시 토큰
 * 엔진은 Code.gs(키·설정·공통) + engine/e01~e13 파일로 나뉘어 있다 (12-02, 예전 Code.gs 한 파일을 나눈 것).
 * 앱 스크립트에서는 모든 파일이 같은 전역 공간을 쓰고 Code.gs → e01 → … → e13 순서로 읽힌다. 순서를 바꾸지 말 것. */
/* ═══ 📚 서고로 보내기 ═══
 * 세션 기록(위 myRecord)이 만들어지면, 서고(캐릭터 서고 웹 앱)에 그 세션을 보낸다 → 서고 세션 로그에 한 줄, 결말은 서고의 비공개 칸, AI 명대사는 추억관(로그인한 사람만).
 * 연결: 서고 사이트(관리자)에서 만든 "연결 코드"(웹 앱 주소#열쇠)를 마스터 도구에 붙여 넣는다. 열쇠는 설정 시트에만 있고 어떤 응답에도 싣지 않는다.
 * 서고 주인(archiveMe): 서고 세션 로그의 '대장PC'를 고를 받아쓰기 이름. PL 목록에서는 빠진다. */
function archiveLinked() { return !!(getConf('archiveUrl') && getConf('archiveKey')); }
function roomTag() { return 'r' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, ssId(), Utilities.Charset.UTF_8)).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toLowerCase(); }
/* 서고에 보내는 세션 이름표. 전체 초기화로 세션 번호가 1로 돌아가도 예전에 보낸 기록을 덮지 않게, 초기화한 '대'(archiveGen)를 방 태그 뒤에 붙인다 (12-02).
 * 0대(초기화 전, 지금까지 보낸 것)는 예전 그대로 'r방태그#세션' → 이미 보낸 기록의 이름표는 바뀌지 않는다. 1대부터 'r방태그g1#세션' */
function archiveId(sess) { const g = +(getConf('archiveGen') || 0); return roomTag() + (g > 0 ? 'g' + g : '') + '#' + sess; }
function archivePayload(sess, rec) {
  const owner = String(getConf('archiveMe') || '').trim(), keeper = String(getConf('keeperName') || '').trim();
  const chars = sheet(SH.CHAR).getDataRange().getValues().slice(1).map(r => { let c = {}; try { c = JSON.parse(decS(r[2]) || '{}'); } catch (e) {} c = cardClean(c); return { player: decS(r[1]), name: c.name || decS(r[0]) }; }).filter(c => c.name);
  let pl = chars.map(c => c.player).filter(w => w && w !== owner && w !== keeper);
  if (!pl.length) { const m = /PL:\s*(.*)$/.exec(String(rec.kp || '')); pl = m ? m[1].split(/,\s*/).filter(w => w && w !== '?' && w !== owner) : []; }
  pl = pl.filter((w, i) => pl.indexOf(w) === i);
  const mine = (chars.find(c => owner && c.player === owner) || {}).name || '';
  const g = rec.glance || {}, m = rec.memo || {};
  return { op: 'trpg_in', key: String(getConf('archiveKey') || ''), v: 1, id: archiveId(sess), room: roomTitle(), rule: ruleInfo().name, sess: String(sess),
    title: String(rec.title || roomTitle()).slice(0, 120), kp: keeper === owner ? '나' : keeper, pl: pl.slice(0, 12), myPc: keeper === owner ? '' : mine,
    date: rec.date || '', play: rec.play || null, one: String(g.one || '').slice(0, 200), keys: String(g.keys || '').slice(0, 300),
    ending: String(rec.ending || g.ending || '').slice(0, 400), epilogue: (rec.epilogue || []).slice(0, 20),
    quotes: (m.quotes || []).slice(0, 3), body: String(rec.body || '').slice(0, 20000), at: rec.at || '' };
}
function archiveSend(sess, rec) {
  const url = String(getConf('archiveUrl') || '');
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return { ok: false, error: '서고 연결 코드가 없어요' };
  let r, j = {};
  try {
    r = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify(archivePayload(sess, rec)), muteHttpExceptions: true, followRedirects: true });
    try { j = JSON.parse(r.getContentText()); } catch (e) { j = {}; }
  } catch (e) { return { ok: false, error: '서고에 닿지 못했어요: ' + String(e.message || e).slice(0, 120) }; }
  if (!j.ok) return { ok: false, error: j.error === 'key' ? '서고 연결 코드가 맞지 않아요. 서고에서 새 코드를 만들어 다시 붙여 주세요' : '서고가 받지 못했어요 (' + (j.error || r.getResponseCode()) + ')' };
  return { ok: true, row: j.row || '', added: !!j.added };
}
// 세션 기록을 만든 뒤: 서고에 연결돼 있고 이 판(at)을 아직 못 보냈으면 보낸다. 실패해도 기록은 그대로 돌려준다
function archiveAfter(sess, rec, who, always) {
  if (!rec || !rec.ok || !archiveLinked()) return rec;
  // 서고 주인이 이 세션에서 한 마디도 안 했으면(빠진 세션) 자동으로는 안 보낸다. 마스터 단추(always)로는 보낼 수 있다
  const owner = String(getConf('archiveMe') || '').trim();
  if (!always && owner && Array.isArray(who) && who.indexOf(owner) < 0) { rec.archive = { ok: true, skipped: true, why: owner + '님이 없는 세션이라 서고로 보내지 않았어요' }; return rec; }
  const sent = confJson('archiveSent', {}), was = sent[sess];
  const sig = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify([rec.at, rec.title, rec.body, rec.ending, rec.epilogue, (rec.memo || {}).quotes, getConf('archiveMe'), getConf('keeperName')]), Utilities.Charset.UTF_8)).slice(0, 16);
  if (was && was.ok && was.sig === sig) { rec.archive = { ok: true, already: true }; return rec; }
  const res = archiveSend(sess, rec);
  withLock(20000, () => { confLoad(true); const s2 = confJson('archiveSent', {}); s2[sess] = { ok: res.ok, sig, when: now(), error: res.error || '' }; setJson('archiveSent', s2); });
  rec.archive = res;
  return rec;
}
/* 마스터 화면에 지금 쓰는 연결 코드를 그대로 보여 준다 (11-29 대장: "기존 코드도 보이게 바꿔줘. 내가 연결을 따로 할수라도 있게").
 * 마스터만 부르는 요청이라 코드(열쇠 포함)를 보여 줘도 된다. 연결 안 된 방에는 다른 방에서 쓰던 코드를 채워 넣을 수 있게 suggest로 준다. */
function kArchive() {
  const url = String(getConf('archiveUrl') || ''), linked = archiveLinked();
  const r = { ok: true, linked, url: url ? url.replace(/\/s\/([\w-]{6})[\w-]*\//, '/s/$1…/') : '', code: linked ? url + '#' + getConf('archiveKey') : '', me: getConf('archiveMe') || '', sent: confJson('archiveSent', {}) };
  if (!linked) { const d = archiveDefault(); if (d) r.suggest = { code: d.url + '#' + d.key, me: d.me || '' }; }
  return r;
}
// 엔진(또는 이 스크립트)에 마지막으로 연결한 서고 코드를 기억해 둔다 → 새 방·연결 안 된 방이 물려받는다
function archiveRemember(url, key, me) { try { engineProps().setProperty('archiveDefault', JSON.stringify({ url, key, me: me || '' })); } catch (e) {} }
function archiveDefault() {
  try { const o = JSON.parse(engineProps().getProperty('archiveDefault') || 'null'); if (o && o.url && o.key) return o; } catch (e) {}
  // 기억해 둔 것이 없으면 (.39 전에 연결한 방들) 엔진에 등록된 방들 중 연결된 방을 찾아본다 (설정 탭만 읽는다)
  const me = SS() ? SS().getId() : '';
  const ids = hostedIds().filter(id => id !== me).slice(-15).reverse();
  for (const id of ids) {
    try {
      const cs = SpreadsheetApp.openById(id).getSheetByName(SH.CONF); if (!cs) continue;
      const v = {}; cs.getDataRange().getValues().forEach(r => { const k = String(r[0]); if (/^archive(Url|Key|Me)$/.test(k) && v[k] == null) v[k] = decS(r[1]); });
      if (v.archiveUrl && v.archiveKey) { archiveRemember(v.archiveUrl, v.archiveKey, v.archiveMe); return { url: v.archiveUrl, key: v.archiveKey, me: v.archiveMe || '' }; }
    } catch (e) {}
  }
  return null;
}
function kArchiveSet(code, me) {
  code = String(code || '').trim(); me = String(me || '').trim().slice(0, 40);
  if (code === '' ) return withLock(20000, () => { setConf('archiveUrl', ''); setConf('archiveKey', ''); return { ok: true, linked: false }; });
  const m = /^(https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec)#([A-Za-z0-9_-]{24,80})$/.exec(code);
  if (!m) return { ok: false, error: '연결 코드 모양이 아니에요. 서고 작업함의 "TRPG 아카이브 연결 코드"를 그대로 붙여 주세요' };
  if (!me) return { ok: false, error: '서고 주인의 받아쓰기 이름을 적어 주세요' };
  let j = {};
  try { j = JSON.parse(UrlFetchApp.fetch(m[1], { method: 'post', contentType: 'application/json', payload: JSON.stringify({ op: 'trpg_ping', key: m[2] }), muteHttpExceptions: true, followRedirects: true }).getContentText()); } catch (e) { j = {}; }
  if (!j.ok) return { ok: false, error: j.error === 'key' ? '서고가 이 코드를 모른대요. 서고에서 새로 만든 코드인지 확인해 주세요' : '서고에 닿지 못했어요. 코드를 확인해 주세요' };
  archiveRemember(m[1], m[2], me);
  return withLock(20000, () => { setConf('archiveUrl', m[1]); setConf('archiveKey', m[2]); setConf('archiveMe', me); return { ok: true, linked: true }; });
}
// 마스터가 누르는 "이 세션 서고로 보내기": 기록이 없으면 만들고(같은 내용이면 저장된 것), 이미 보낸 판이어도 다시 보낸다
// 방 전체 보내기(auto): 화면이 세션마다 한 번씩 부른다. 이미 보낸 같은 내용은 건너뛰고, 서고 주인이 없는 세션은 뺀다
function kArchiveSend(sess, auto) {
  sess = String(sess || getConf('session') || '1');
  if (!archiveLinked()) return { ok: false, error: '먼저 서고 연결 코드를 붙여 주세요' };
  if (!/^\d{1,5}$/.test(sess)) return { ok: false, error: '세션을 골라 주세요' };
  if (!auto) withLock(20000, () => { confLoad(true); const s2 = confJson('archiveSent', {}); delete s2[sess]; setJson('archiveSent', s2); });
  const rec = myRecord(sess, String(getConf('archiveMe') || ''), false);
  if (!rec.ok) return rec;
  if (rec.empty) return { ok: true, empty: true };
  if (rec.archive && rec.archive.skipped) { if (auto) return { ok: true, skipped: true }; delete rec.archive; archiveAfter(sess, rec, null, true); }
  return { ok: !!(rec.archive && rec.archive.ok), already: !!(rec.archive && rec.archive.already), error: rec.archive && rec.archive.error, title: rec.title, reused: rec.reused };
}

function saveColor(name, color) {
  if (!name || !/^#[0-9a-fA-F]{6}$/.test(String(color || ''))) return { ok: false, error: '색이 올바르지 않아요' };
  return withLock(20000, () => {
    const c = confJson('colors', {}); c[String(name).slice(0, 40)] = color;
    setConf('colors', JSON.stringify(c)); bump('colorVer');
    return { ok: true };
  });
}

function sumSave(id, text, rv) {
  return withLock(20000, () => {
    if (rv != null && rv !== '' && String(rv) !== (getConf('resetVer') || '0')) return { ok: false, error: '그 사이 기록이 초기화됐어요. 새로고침해 주세요' };
    const s = sheet(SH.SUM);
    id = Number(id);
    if (!id || id < 2 || id > s.getLastRow()) return { ok: false, error: '요약을 찾지 못했어요' };
    s.getRange(id, 4).setValue(enc(String(text || '').slice(0, 20000)));
    bump('sumVer');
    return { ok: true };
  });
}

/* ───────────── Deepgram 임시 토큰 ───────────── */
function deepgramToken() {
  const r = UrlFetchApp.fetch('https://api.deepgram.com/v1/auth/grant', {
    method: 'post', contentType: 'application/json',
    headers: { Authorization: 'Token ' + DEEPGRAM_KEY },
    payload: JSON.stringify({ ttl_seconds: 60 }), muteHttpExceptions: true
  });
  if (r.getResponseCode() !== 200) return { ok: false, error: 'Deepgram 토큰 발급 실패: ' + r.getContentText().slice(0, 200) };
  const j = JSON.parse(r.getContentText());
  // 받아쓰기 엔진에 미리 알려 줄 단어: 용어집 + 캐릭터 이름 + 정리된 NPC·장소 이름
  const terms = new Set(String(getConf('glossary') || '').split(',').map(s => s.trim()).filter(Boolean));
  const n = readNotes() || {};
  (n.npcs || []).forEach(x => x.name && terms.add(x.name));
  (n.places || []).forEach(x => x.name && terms.add(x.name));
  sheet(SH.CHAR).getDataRange().getValues().slice(1).forEach(r => {
    try { const c = JSON.parse(decS(r[2]) || '{}'); if (c.name) terms.add(c.name); } catch (e) {}
  });
  return { ok: true, token: j.access_token, keyterms: Array.from(terms).slice(0, 80) };
}
