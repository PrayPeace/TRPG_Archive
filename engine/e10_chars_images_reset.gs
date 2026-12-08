/* TRPG Archive 엔진 · 캐릭터시트 · 이미지 · 지우기
 * 엔진은 Code.gs(키·설정·공통) + engine/e01~e13 파일로 나뉘어 있다 (12-02, 예전 Code.gs 한 파일을 나눈 것).
 * 앱 스크립트에서는 모든 파일이 같은 전역 공간을 쓰고 Code.gs → e01 → … → e13 순서로 읽힌다. 순서를 바꾸지 말 것. */
/* ───────────── 캐릭터시트 ───────────── */
/* 캐릭터시트 문서 열기.
 * 마스터가 실수로 이 앱의 저장용 문서를 캐릭터시트로 연결하면, 마스터 전용 탭의 내용이 "캐릭터 카드"가 되어 모두에게 나갈 수 있다.
 * 그래서 문서 ID로 같은 문서인지 확인하고, 같은 문서라면 앱이 쓰는 탭(설정·대화·요약·정리·키퍼자료 등)은 연결하지 못하게 한다.
 * 다른 문서라면 탭 이름이 우연히 같아도 막지 않는다. */
const INTERNAL_TABS = Object.keys(SH).map(k => SH[k]);
function charSource(url) {
  let src;
  try { src = SpreadsheetApp.openByUrl(String(url || '').trim()); }
  catch (e) { throw new Error('캐릭터시트를 열지 못했어요. 주소가 맞는지, 마스터 구글 계정이 열 수 있는 시트인지 확인해 주세요'); }
  // 지금 방 문서이거나, 다른 TRPG Archive 방 문서(설정 탭 + 마스터 전용 탭이 있음)면 같은 보호(내부 탭 막기·수식 검사)를 한다
  const same = src.getId() === SS().getId() ||
    (!!src.getSheetByName(SH.CONF) && [SH.KB, SH.KSRC, SH.KLOG, SH.ROLLS].some(n => src.getSheetByName(n)));
  return { src, same };
}
function tabAllowed(same, name) { return !(same && INTERNAL_TABS.indexOf(String(name)) >= 0); }

/* 같은 문서일 때, 허용된 탭이라도 그 탭의 "표시값"이 마스터 전용 탭에서 끌려오면 안 된다.
 *  예) 캐릭터 탭의 셀이 =키퍼자료!A2 , =INDEX('키퍼원문'!E:E,3) , 이름 붙인 범위(=비밀범위) , =INDIRECT("키퍼"&"자료!A1") 처럼 앱 내부 탭을 가리키면
 *      getDisplayValues()가 그 글자를 그대로 읽어 와서 AI → 캐릭터 카드(모두에게 공개)로 나간다.
 *  그래서 같은 문서의 모든 일반 탭의 수식을 훑어서, 앱 내부 탭을 (직접·이름 붙인 범위로·INDIRECT로·이 문서 주소로) 참조하거나,
 *  그런 탭을 다시 참조하는(연쇄) 탭은 "새는 탭"으로 보고 연결하지 못하게 한다. 훑는 범위를 넘는 탭을 참조하는 것도 확인할 수 없으니 막는다.
 *  다른 문서는 이 앱의 탭과 무관하므로 이 검사를 하지 않는다. */
const SCAN_ROWS = 400, SCAN_COLS = 50;
function escRe(x) { return String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function tabTaint(c) {
  if (c._taint) return c._taint;
  const bad = {};                       // 탭 이름 → 이유
  if (!c.same) { c._taint = bad; return bad; }
  const appId = c.src.getId();
  const names = [];
  try { c.src.getNamedRanges().forEach(n => { try { if (INTERNAL_TABS.indexOf(n.getRange().getSheet().getName()) >= 0) names.push(n.getName()); } catch (e) { names.push(n.getName()); } }); } catch (e) {}
  const info = {};
  c.src.getSheets().forEach(sh => {
    const nm = sh.getName(); if (INTERNAL_TABS.indexOf(nm) >= 0) return;
    const lr = sh.getLastRow(), lc = sh.getLastColumn();
    const trunc = lr > SCAN_ROWS || lc > SCAN_COLS;
    let F = '';
    if (lr > 0 && lc > 0) F = sh.getRange(1, 1, Math.min(lr, SCAN_ROWS), Math.min(lc, SCAN_COLS)).getFormulas().map(r => r.filter(Boolean).join('\n')).filter(Boolean).join('\n');
    let why = '';
    for (let i = 0; i < INTERNAL_TABS.length && !why; i++) if (F.indexOf(INTERNAL_TABS[i] + '!') >= 0 || F.indexOf(INTERNAL_TABS[i] + "'!") >= 0) why = "수식이 앱 내부 탭 '" + INTERNAL_TABS[i] + "'을(를) 참조해요";
    if (!why && /INDIRECT\s*\(/i.test(F)) why = '수식이 INDIRECT로 다른 탭을 동적으로 참조해요 (어느 탭을 읽는지 확인할 수 없어요)';
    if (!why && F.indexOf(appId) >= 0) why = '수식이 이 앱의 저장용 문서 주소를 참조해요';
    for (let i = 0; i < names.length && !why; i++) if (new RegExp('(^|[^A-Za-z0-9_가-힣])' + escRe(names[i]) + '(?![A-Za-z0-9_가-힣])').test(F)) why = "수식이 앱 내부 탭을 가리키는 이름 붙인 범위 '" + names[i] + "'를 참조해요";
    info[nm] = { F, trunc, why };
  });
  const tabs = Object.keys(info);
  tabs.forEach(n => { if (info[n].why) bad[n] = info[n].why; });
  // 연쇄: 새는 탭(또는 확인 범위를 넘는 탭)을 참조하는 탭도 새는 탭
  for (let guard = 0, ch = true; ch && guard < 40; guard++) {
    ch = false;
    tabs.forEach(n => {
      if (bad[n]) return;
      tabs.forEach(o => {
        if (bad[n] || o === n) return;
        if (info[n].F.indexOf(o + '!') >= 0 || info[n].F.indexOf(o + "'!") >= 0) {
          if (bad[o]) { bad[n] = "수식이 마스터 전용 내용이 섞인 탭 '" + o + "'을(를) 참조해요"; ch = true; }
          else if (info[o].trunc) { bad[n] = "수식이 너무 큰 탭 '" + o + "'을(를) 참조해서 내용을 확인할 수 없어요"; ch = true; }
        }
      });
    });
  }
  c._taint = bad; return bad;
}
// 이 탭을 캐릭터로 쓸 수 없는 이유 (없으면 빈 글자)
function tabIssue(c, name) {
  if (!tabAllowed(c.same, name)) return '앱이 쓰는 탭이에요';
  return tabTaint(c)[String(name)] || '';
}
function listTabs(url) {
  const c = charSource(url);
  const all = c.src.getSheets().map(x => x.getName());
  const tabs = [], blocked = [];
  all.forEach(n => { const w = tabIssue(c, n); if (!w) tabs.push(n); else if (INTERNAL_TABS.indexOf(n) < 0) blocked.push({ tab: n, why: w }); });
  return { ok: true, tabs, same: c.same, hidden: all.length - tabs.length - blocked.length, blocked };
}
// 예전 버전에서 저장용 문서의 내부 탭(또는 마스터 자료가 섞이는 탭)을 캐릭터로 연결해 둔 것이 있으면 끊고, 그 탭으로 만들어진 캐릭터 카드도 지운다.
// 끊은 탭 이름을 돌려준다.
function charLinkFix(c) {
  const url = getConf('charUrl'), map = confJson('charMap', []);
  if (!url || !map.length) return [];
  c = c || charSource(url);
  const bad = map.filter(m => tabIssue(c, m.tab)).map(m => String(m.tab));
  if (!bad.length) return [];
  withLock(20000, () => {
    setConf('charMap', JSON.stringify(confJson('charMap', []).filter(m => bad.indexOf(String(m.tab)) < 0)));
    const cs = sheet(SH.CHAR), v = cs.getDataRange().getValues();
    for (let i = v.length - 1; i >= 1; i--) if (bad.indexOf(decS(v[i][0])) >= 0) cs.deleteRows(i + 1, 1);
    bump('charVer');
  });
  return bad;
}

/* 캐릭터 카드로 AI에 보내는 것(입력)과 공개되는 것(출력)
 *  입력: 그 탭의 앞 120줄×30칸의 "표시값"(수식이 계산된 결과)을 줄마다 ' | '로 이어 9000자까지. 시트 안의 사진 주소는 따로 읽는다.
 *  출력: 아래 cardClean이 허용한 칸(이름·직업·나이·성별·체력·이성·마력·행운·능력치 9개·기술 12개·소지품·메모)만. AI가 다른 칸을 만들어도 버린다. */
function readTabText(sh) {
  const nr = Math.max(1, Math.min(sh.getLastRow(), 120)), nc = Math.max(1, Math.min(sh.getLastColumn(), 30));
  const vals = sh.getRange(1, 1, nr, nc).getDisplayValues();
  return { text: vals.map(r => r.filter(x => String(x).trim() !== '').join(' | ')).filter(Boolean).join('\n').slice(0, 9000), nr, nc };
}
function cardClean(c) {
  c = c && typeof c === 'object' ? c : {};
  const nv = (list, n) => (Array.isArray(list) ? list : []).slice(0, n).map(x => ({ name: txt(x && x.name, 30), value: txt(x && x.value, 20) })).filter(x => x.name);
  return {
    name: txt(c.name, 40), occupation: txt(c.occupation, 40), age: txt(c.age, 10), gender: txt(c.gender, 20),
    hp: txt(c.hp, 20), san: txt(c.san, 20), mp: txt(c.mp, 20), luck: txt(c.luck, 20),
    stats: nv(c.stats, 9), skills: nv(c.skills, 12), items: txt(c.items, 300), memo: txt(c.memo, 300)
  };
}
// 시트 내용 → 카드. 같은 내용이면 미리 보기에서 만든 카드를 그대로 쓴다 (마스터가 본 카드와 공개되는 카드가 같게)
function cardFor(text, player, keepPreview) {
  const key = 'cc_' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text + '|' + player));
  const cache = roomCache();
  const hit = cache.get(key);
  if (hit) { try { return { card: cardClean(JSON.parse(hit)), cached: true }; } catch (e) {} }
  const card = cardClean(publicAi(() => parseJson(claude(
    'TRPG 캐릭터시트를 읽고 핵심만 JSON으로 뽑아라. 시트에 없는 값은 비워라. JSON 하나만 출력.',
    '시트 내용:\n' + text + '\n\n출력 형식: {"name":"","occupation":"","age":"","gender":"","hp":"현재/최대","san":"현재/최대","mp":"현재/최대","luck":"",' +
    '"stats":[{"name":"근력 같은 능력치 이름","value":""}] (최대 9개),' +
    '"skills":[{"name":"","value":""}] (수치가 높은 기술 위주 최대 12개),"items":"소지품 요약","memo":"배경·특이사항 한두 줄"}', 1800))));
  if (keepPreview) { try { cache.put(key, JSON.stringify(card), 1800); } catch (e) {} }
  return { card, cached: false };
}
function mapKey(url, list, texts) {
  return 'cp_' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5,
    JSON.stringify([String(url), list.map((m, i) => [m.tab, m.player, texts[i]])])));
}
function checkList(c, url, list) {
  const bad = list.map(m => ({ tab: m.tab, why: tabIssue(c, m.tab) })).filter(x => x.why);
  if (bad.length) return { ok: false, error: '이 탭은 캐릭터로 연결할 수 없어요: ' + bad.map(x => x.tab + ' (' + x.why + ')').join(' / ') + ' · 기존 연결은 그대로 뒀어요', blocked: bad };
  const missing = list.filter(m => !c.src.getSheetByName(m.tab)).map(m => m.tab);
  if (missing.length) return { ok: false, error: '시트에서 이 탭을 찾지 못했어요: ' + missing.join(', ') + ' · 기존 연결은 그대로 뒀어요' };
  return null;
}
function cleanMap(map) {
  return (Array.isArray(map) ? map : []).filter(m => m && m.tab).slice(0, 30)
    .map(m => ({ tab: String(m.tab).slice(0, 100), player: String(m.player || '').trim().slice(0, 40) }));
}
// 마스터 전용: 이 연결로 플레이어에게 보일 카드를 저장·공개하지 않고 미리 만들어 본다.
// 돌려주는 것: 탭마다 AI에 보낼 입력(시트 표시값)의 앞부분과 길이, 그리고 만들어진 카드. 같은 문서면 이걸 본 뒤에야 연결 저장이 된다.
function charPreview(url, map) {
  url = String(url || '').trim();
  const list = cleanMap(map);
  if (!url || !list.length) return { ok: false, error: '주소와 캐릭터 탭을 먼저 골라 주세요' };
  const c = charSource(url);
  const bad = checkList(c, url, list); if (bad) return bad;
  const items = [], texts = [];
  list.forEach(m => {
    const t = readTabText(c.src.getSheetByName(m.tab));
    texts.push(t.text);
    const r = cardFor(t.text, m.player, true);
    items.push({ tab: m.tab, player: m.player, inputChars: t.text.length, input: t.text.slice(0, 1500), card: r.card });
  });
  try { roomCache().put(mapKey(url, list, texts), '1', 1800); } catch (e) {}
  return { ok: true, same: c.same, items };
}
// 연결 저장: 먼저 검사하고, 통과했을 때만 설정을 바꾼다 (잘못된 새 연결 때문에 기존 연결이 지워지지 않게)
function saveCharConfig(url, map) {
  url = String(url || '').trim();
  const list = cleanMap(map);
  if (url && list.length) {
    const c = charSource(url);
    const bad = checkList(c, url, list); if (bad) return bad;
    if (c.same) {          // 이 앱의 저장용 문서: 마스터가 플레이어에게 보일 카드를 미리 본 뒤에만 저장한다
      const texts = list.map(m => readTabText(c.src.getSheetByName(m.tab)).text);
      if (!roomCache().get(mapKey(url, list, texts)))
        return { ok: false, needPreview: true, error: '이 주소는 이 앱의 저장용 시트예요. 먼저 "플레이어에게 보일 카드 미리 보기"를 눌러 카드 내용을 확인해 주세요 (30분 안에 저장해야 하고, 그 사이 시트 내용이 바뀌면 다시 미리 봐야 해요) · 기존 연결은 그대로 뒀어요' };
    }
  }
  withLock(20000, () => {
    setConf('charUrl', url && list.length ? url : '');
    setConf('charMap', JSON.stringify(url && list.length ? list : []));
  });
  return refreshCharacters(true);
}

/* 시트 안의 초상화 찾기 (.47): 그림 후보를 모두 모아 화면에서 가장 크게 보이는 것 하나를 고른다.
 *  ① 셀 안 이미지(직접 올린 그림) ② =IMAGE("주소") 수식 ③ 셀 위에 띄운 이미지(주소가 있는 것만)
 *  - 크기 = 셀(병합 범위)의 너비×높이, 띄운 이미지는 그 그림의 너비×높이
 *  - IF·IFS·XLOOKUP·CHOOSE 안의 IMAGE는 시트 양식의 장식(조건에 따라 바뀌는 아이콘)이라 뺀다
 *  - 글자를 읽는 범위(30칸)보다 넓게(SCAN_COLS) 본다: 캐릭터 그림이 오른쪽 멀리 있는 시트가 있다
 * 돌려주는 값: { key: 바뀌었는지 비교할 값(셀 그림은 위치), url: 받아 올 주소 } 또는 null */
function findPortraitSrc(sh) {
  const cands = [];
  let lr = 1, lc = 1;
  try { lr = Math.max(1, Math.min(sh.getLastRow(), SCAN_ROWS)); lc = Math.max(1, Math.min(sh.getLastColumn(), SCAN_COLS)); } catch (e) {}
  // 칸 크기는 한 번씩만 묻는다 (열 너비·행 높이를 그림마다 다시 물으면 시트가 큰 탭에서 몇 분씩 걸림). 병합 범위도 한 번에 받는다
  const cw = {}, rh = {}, colW = c => (cw[c] != null ? cw[c] : (cw[c] = sh.getColumnWidth(c))), rowH = r => (rh[r] != null ? rh[r] : (rh[r] = sh.getRowHeight(r)));
  let merges = null;
  const cellArea = (r, c) => {
    try {
      if (!merges) { merges = []; try { merges = sh.getRange(1, 1, lr, lc).getMergedRanges().map(g => [g.getRow(), g.getColumn(), g.getNumRows(), g.getNumColumns()]); } catch (e) {} }
      const g = merges.find(m => r >= m[0] && r < m[0] + m[2] && c >= m[1] && c < m[1] + m[3]) || [r, c, 1, 1];
      let w = 0, h = 0;
      for (let i = 0; i < Math.min(g[3], 60); i++) w += colW(g[1] + i);
      for (let j = 0; j < Math.min(g[2], 120); j++) h += rowH(g[0] + j);
      return w * h || 1;
    } catch (e) { return 1; }
  };
  try {
    const rng = sh.getRange(1, 1, lr, lc), f = rng.getFormulas(), v = rng.getValues();
    for (let r = 0; r < v.length; r++) for (let c = 0; c < v[r].length; c++) {
      const x = v[r][c];
      if (x && typeof x === 'object' && typeof x.getContentUrl === 'function') {
        let u = ''; try { u = x.getContentUrl() || (x.getUrl && x.getUrl()) || ''; } catch (e) {}
        if (u) cands.push({ key: 'cell:R' + (r + 1) + 'C' + (c + 1), url: u, area: cellArea(r + 1, c + 1), kind: 0 });
        continue;
      }
      const fx = f[r] && f[r][c] || '';
      const m = /IMAGE\(\s*"([^"]+)"/i.exec(fx);
      if (m && !/\b(IFS?|XLOOKUP|VLOOKUP|HLOOKUP|CHOOSE|SWITCH)\s*\(/i.test(fx)) cands.push({ key: m[1], url: m[1], area: cellArea(r + 1, c + 1), kind: 1 });
    }
  } catch (e) {}
  try {
    (sh.getImages() || []).forEach(im => {
      let u = ''; try { u = im.getUrl() || ''; } catch (e) {}
      if (u) cands.push({ key: u, url: u, area: (im.getWidth() * im.getHeight()) || 1, kind: 2 });
    });
  } catch (e) {}
  if (!cands.length) return null;
  cands.sort((a, b) => b.area - a.area || a.kind - b.kind);
  return { key: cands[0].key, url: cands[0].url };
}
function portraitFolder() {
  const root = imageFolder();
  const it = root.getFoldersByName('초상화');
  return it.hasNext() ? it.next() : root.createFolder('초상화');
}
function storePortrait(blob, name) {
  const file = portraitFolder().createFile(blob.setName(name));
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  return 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w600';
}
// 구글 계정 토큰을 붙여도 되는 주소인지: https + 구글 드라이브·문서 주소만. (시트에 적힌 아무 주소에나 마스터 토큰을 보내면 그 서버가 마스터 드라이브에 접근할 수 있다)
function googleHost(src) {
  const m = /^https:\/\/([^\/?#:@]+)(?:[\/?#]|$)/i.exec(String(src || ''));
  if (!m) return false;
  const h = m[1].toLowerCase();
  return h === 'drive.google.com' || h === 'docs.google.com' || h === 'drive.usercontent.google.com' || /^lh\d*(?:-[a-z]+)?\.googleusercontent\.com$/.test(h);
}
function fetchPortrait(src, tab) {
  if (!/^https?:\/\//i.test(String(src || ''))) return '';
  let r = UrlFetchApp.fetch(src, { muteHttpExceptions: true, followRedirects: true });
  if (r.getResponseCode() !== 200 && googleHost(src)) {
    r = UrlFetchApp.fetch(src, { muteHttpExceptions: true, followRedirects: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } });
  }
  if (r.getResponseCode() !== 200) return '';
  return storePortrait(r.getBlob(), 'portrait_' + tab + '_' + Date.now());
}
function savePortraitUpload(tab, data) {
  if (!tab || !data) return { ok: false, error: '사진이 없어요' };
  const url = storePortrait(Utilities.newBlob(Utilities.base64Decode(data), 'image/jpeg', 'p.jpg'), 'portrait_' + Date.now());
  return withLock(20000, () => {
    const cs = sheet(SH.CHAR);
    const v = cs.getDataRange().getValues();
    for (let i = 1; i < v.length; i++) if (decS(v[i][0]) === String(tab)) {
      cs.getRange(i + 1, 6, 1, 2).setNumberFormat('@').setValues([[enc(url), 'manual']]);
      bump('charVer');
      return { ok: true, url };
    }
    return { ok: false, error: '캐릭터를 찾지 못했어요' };
  });
}

function refreshCharacters(force) {
  withLock(20000, () => setConf('lastCharCheck', String(Date.now())));
  const url = getConf('charUrl');
  const cs = sheet(SH.CHAR);
  const off = () => { withLock(20000, () => { if (cs.getLastRow() > 1) cs.deleteRows(2, cs.getLastRow() - 1); bump('charVer'); }); return { ok: true, message: '캐릭터 연결을 해제했어요' }; };
  if (!url || !confJson('charMap', []).length) return off();
  const c = charSource(url), src = c.src;
  // 읽기 직전에 한 번 더 확인한다 (예전에 잘못 저장된 연결에도 적용): 저장용 문서의 앱 내부 탭은 연결을 끊고 읽지 않는다
  const fixed = charLinkFix(c);
  const map = confJson('charMap', []);
  if (!map.length) return Object.assign(off(), { blocked: fixed, message: '앱 내부 탭이거나 마스터 전용 내용이 섞이는 탭이 캐릭터로 연결돼 있어서 끊었어요: ' + fixed.join(', ') + ' · 캐릭터시트를 다시 연결해 주세요' });
  const old = {};
  cs.getDataRange().getValues().slice(1).forEach(r => { const d = r.map(x => (typeof x === 'string' ? dec(x) : x)); old[String(d[0])] = d; });

  const rows = [], blocked = fixed.slice(), tm = { read: 0, img: 0, ai: 0, aiN: 0 }, T = () => Date.now();   // 어디서 시간이 드는지 (화면에 같이 보여 줌)
  let changed = fixed.length > 0;
  map.forEach(m => {
    if (tabIssue(c, m.tab)) { blocked.push(m.tab); changed = true; return; }      // (위에서 끊었으니 여기 올 일은 없다. 그래도 읽지 않는다)
    const sh = src.getSheetByName(m.tab); if (!sh) return;
    let t0 = T();
    const rd = readTabText(sh), text = rd.text;
    tm.read += T() - t0; t0 = T();
    const hash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text + '|' + m.player));
    const prev = old[m.tab] || [];

    // 초상화: 사람이 직접 올린 사진이 우선, 아니면 시트 속 사진
    let pUrl = String(prev[5] || ''), pSrc = String(prev[6] || '');
    if (pSrc !== 'manual') {
      const fp = findPortraitSrc(sh), found = fp ? fp.key : '';
      if (found && (found !== pSrc || !pUrl)) {
        try { const u = fetchPortrait(fp.url, m.tab); if (u) { pUrl = u; pSrc = found; changed = true; } } catch (e) {}
      }
      if (!found && pSrc) { pUrl = ''; pSrc = ''; changed = true; }
    }
    tm.img += T() - t0; t0 = T();

    if (!force && prev[3] === hash) { rows.push([m.tab, m.player, String(prev[2] || ''), hash, String(prev[4] || ''), pUrl, pSrc]); return; }
    const card = cardFor(text, m.player, false).card;
    tm.ai += T() - t0; tm.aiN++;
    rows.push([m.tab, m.player, JSON.stringify(card), hash, now(), pUrl, pSrc]);
    changed = true;
  });
  withLock(20000, () => {
    if (cs.getLastRow() > 1) cs.getRange(2, 1, cs.getLastRow() - 1, 7).clearContent();
    // 탭 이름·플레이어 이름·주소는 바깥에서 온 글자라 수식으로 바뀌지 않게 enc를 거쳐 쓴다
    if (rows.length) cs.getRange(2, 1, rows.length, 7).setNumberFormat('@').setValues(rows.map(r => r.map(x => enc(String(x == null ? '' : x)))));
    if (changed || force) bump('charVer');
    try { snapChars(); } catch (e) {}
  });
  const sec = ms => Math.round(ms / 100) / 10 + '초';
  return { ok: true, blocked, timing: tm, message: rows.length + '명의 캐릭터를 읽었어요 (' + (tm.aiN ? 'AI 정리 ' + tm.aiN + '명 ' + sec(tm.ai) : '시트가 그대로라 AI 정리 없음') + ' · 시트 ' + sec(tm.read) + ' · 그림 ' + sec(tm.img) + ')' + (blocked.length ? ' · 앱 내부 탭이거나 마스터 전용 내용이 섞여서 연결을 끊은 것: ' + blocked.join(', ') : '') };
}
/* 캐릭터 수치(체력·이성·마력·행운)가 바뀌었거나 세션이 바뀌었으면 '캐릭터기록' 시트에 한 줄 남긴다.
 * 세션별로 처음과 마지막 기록을 비교해서 "이성을 가장 많이 잃은 탐사자" 같은 값을 낸다. (잠금 안에서 부를 것) */
function snapChars() {
  const cs = sheet(SH.CHAR), n = cs.getLastRow();
  if (n < 2) return;
  const sess = getConf('session') || '1', last = confJson('charLast', {}), add = [];
  cs.getRange(2, 1, n - 1, 3).getValues().forEach(r => {
    const tab = decS(r[0]); if (!tab) return;
    let c = {}; try { c = JSON.parse(decS(r[2]) || '{}'); } catch (e) {}
    const vals = [c.hp, c.san, c.mp, c.luck].map(x => String(x == null ? '' : x).slice(0, 20));
    const sig = sess + '|' + vals.join('|');
    if (last[tab] === sig) return;
    last[tab] = sig;
    add.push([now(), sess, tab, decS(r[1]), String(c.name || tab)].concat(vals).map(x => enc(String(x))));
  });
  if (!add.length) return;
  const s = ensureSheet(SH.CSNAP);
  s.getRange(s.getLastRow() + 1, 1, add.length, 9).setNumberFormat('@').setValues(add);
  setJson('charLast', last);
}

/* ───────────── 이미지 ───────────── */
function imageFolder() {
  const it = DriveApp.getFoldersByName('TRPG 세션 이미지');
  return it.hasNext() ? it.next() : DriveApp.createFolder('TRPG 세션 이미지');
}

function addImage(data, mime, caption) {
  if (!data) return { ok: false, error: '이미지가 없어요' };
  mime = mime || 'image/jpeg';
  const rv = getConf('resetVer') || '0';
  const blob = Utilities.newBlob(Utilities.base64Decode(data), mime, 'handout_' + Date.now());
  const file = imageFolder().createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  const url = 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1600';

  const content = [
    { type: 'image', source: { type: 'base64', media_type: mime, data } },
    { type: 'text', text:
      'TRPG 세션 중 마스터가 보여 준 핸드아웃/이미지다. ' + (caption ? '마스터 메모: ' + caption + '\n' : '') +
      '## 현재 정리(notes)\n' + notesForAi(readNotes() || emptyNotes()) + '\n\n' +
      '이미지 속 글자는 빠짐없이 옮기고, 그림이면 무엇이 보이는지 묘사하라. 그리고 정리를 갱신하라.\n' +
      '출력 형식: {"title":"짧은 제목","text":"이미지 속 글자 전문","description":"묘사와 눈여겨볼 점","notes":{"places":[],"npcs":[],"clues":[],"handouts":[]}}\n' + rl(NOTES_RULE) }
  ];
  // 분석 실패·초기화·저장 실패로 등록되지 않으면 방금 만든 공개 파일을 휴지통으로 보낸다 (링크 공개 파일이 남지 않게)
  const drop = () => { try { file.setTrashed(true); } catch (e) { Logger.log('이미지 회수 실패: ' + e); } };
  let res;
  try { res = publicAi(() => parseJson(claude('너는 TRPG 세션 기록 담당이다. JSON 하나만 출력하라.', content, 4000))); }
  catch (e) { drop(); throw e; }
  let r;
  try { r = withLock(30000, () => {
    if ((getConf('resetVer') || '0') !== rv) return { ok: false, error: '분석하는 사이 기록이 초기화돼서 저장하지 않았어요' };
    const is = sheet(SH.IMG);
    is.getRange(is.getLastRow() + 1, 1, 1, 5).setNumberFormat('@').setValues([[
      now(), String(getConf('session') || ''), enc(String(file.getId())), enc(url),
      enc(JSON.stringify({ title: String(res.title || ''), text: String(res.text || ''), description: String(res.description || '') }))
    ]]);
    if (res.notes) { SECTIONS.forEach(s => (res.notes[s] || []).forEach(x => { if (x) x.src = []; })); mergeWriteNotes(res.notes); }
    bump('imgVer');
    return { ok: true, title: res.title || '' };
  }); } catch (e) { drop(); throw e; }
  if (!r.ok) drop();
  return r;
}

/* ───────────── 지우기 (마스터) ─────────────
 * 스크립트 잠금 안에서 지우고 초기화 번호(resetVer)를 올린다.
 * 진행 중이던 요약·정정은 저장 직전에 초기화 번호와 작업 표시를 확인하므로 지운 기록을 되살리지 못한다. */
function clearLog(all) {
  return withLock(30000, () => {
    const ss = SS();
    const wipe = name => { const s = ss.getSheetByName(name); if (s.getLastRow() > 1) s.deleteRows(2, s.getLastRow() - 1); };
    wipe(SH.LINES); wipe(SH.SUM); stageSheet(); wipe(SH.STAGE);
    // 지운 회의록을 바탕으로 만든 것들도 함께 지운다: 마스터 기록(현황판·NPC 제안·시상식·피드백), 판정 로그, 캐릭터 수치 기록, 공개한 카드
    [SH.KLOG, SH.ROLLS, SH.CSNAP, '세션기록'].forEach(n => { ensureSheet(n); wipe(n); });
    setConf('recap', ''); setConf('awards', ''); setConf('charLast', '{}'); setConf('bookmarks', ''); setConf('nextSteps', '');
    setConf('processedId', '0'); storyWrite('', []);
    setJson('job', null); setJson('pending', null); setJson('procStatus', null); setJson('notesQ', null); setConf('notesFail', ''); setJson('pcAuto', null); setJson('sumDone', null); setConf('winCap', '');
    if (all) {
      const is = ss.getSheetByName(SH.IMG);                     // 이미지 파일도 휴지통으로 (링크 공개 파일이 남지 않게)
      if (is && is.getLastRow() > 1) is.getRange(2, 3, is.getLastRow() - 1, 1).getValues().forEach(r => {
        const id = String(dec(r[0]) || ''); if (id) try { DriveApp.getFileById(id).setTrashed(true); } catch (e) {}
      });
      wipe(SH.IMG);
      writeNotes(emptyNotes());
      setConf('session', '1'); setConf('sessionAt', '0'); setConf('corrections', '[]');
      // 서고에 연결된 방(또는 보낸 적이 있는 방)은 다음 '대'로 넘긴다 → 새 1회차가 예전 1회차 기록을 덮지 않고 새 기록으로 들어간다.
      // 보낸 표시(archiveSent)만 보면 서고는 받았는데 표시를 적기 전에 실행이 끊긴 경우를 놓치므로, 연결돼 있으면 늘 넘긴다 (12-02 검수)
      if (archiveLinked() || Object.keys(confJson('archiveSent', {})).length) setConf('archiveGen', String(+(getConf('archiveGen') || 0) + 1));
      setJson('archiveSent', {});
      bump('imgVer'); bump('notesVer');
    }
    bump('sumVer'); bump('resetVer');
    return { ok: true, message: (all ? '전체 초기화했어요 (캐릭터 연결·용어집·이름 색은 그대로)' : '회의록과 요약을 지웠어요') + ' · 시나리오 자료는 마스터 탭에서 따로 지워요' };
  });
}
