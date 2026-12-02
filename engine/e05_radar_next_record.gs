/* TRPG Archive 엔진 · 떡밥 레이더 · 북마크 · 다음 할 일 · 세션 기록(대장 스타일)
 * 엔진은 Code.gs(키·설정·공통) + engine/e01~e13 파일로 나뉘어 있다 (12-02, 예전 Code.gs 한 파일을 나눈 것).
 * 앱 스크립트에서는 모든 파일이 같은 전역 공간을 쓰고 Code.gs → e01 → … → e13 순서로 읽힌다. 순서를 바꾸지 말 것. */
/* ───────────── 🛰 떡밥 레이더: 오래 안 나온 NPC, 오래 손대지 않은 미해결 단서 ─────────────
 * 공개 자료(정리·요약·회의록)만 본다. 마스터 자료는 보지 않는다. AI를 부르지 않는다 (규칙으로만 고른다).
 *  NPC: 이름·다른 이름이 나온 세션(회의록·요약·근거 줄)을 모아, 마지막으로 나온 뒤 세션이 RADAR_NPC번 이상 지났으면 후보
 *  단서: 미해결이고, 근거 줄이 마지막으로 나온 세션에서 RADAR_CLUE번 이상 지났으면 후보 (근거 줄이 없는 단서는 고르지 않는다)
 * 후보마다 근거(처음·마지막으로 나온 세션과 그 줄)를 붙인다. 마스터가 '해당 없음'을 누르면 다시 보이지 않고, '나중에'는 다음 세션이 시작되면 다시 보인다. */
const RADAR_NPC = 3, RADAR_CLUE = 2, RADAR_MAX = 12;
function radarOffMap() { const o = confJson('radarOff', {}); return o && typeof o === 'object' ? o : {}; }
function radarData() {
  const rows = allLineRows().filter(l => !/^※ 받아쓰기 끊김/.test(l.text || ''));
  const sess = []; rows.forEach(l => { if (l.session && sess.indexOf(l.session) < 0) sess.push(l.session); });
  sess.sort((a, b) => Number(a) - Number(b));
  const off = radarOffMap();
  if (sess.length < 2) return { ok: true, cur: sess[0] || '', items: [], hidden: [], sessions: sess.length };
  const cur = sess[sess.length - 1], pos = s => sess.indexOf(String(s));
  const byS = {}; rows.forEach(l => { (byS[l.session] = byS[l.session] || []).push(l); });
  const sumS = {}; try { SS().getSheetByName(SH.SUM).getDataRange().getValues().slice(1).forEach(r => { const k = String(r[0]); sumS[k] = (sumS[k] || '') + '\n' + decS(r[3]); }); } catch (e) {}
  const txtS = {}; sess.forEach(s => { txtS[s] = byS[s].map(l => l.text).join('\n') + (sumS[s] || ''); });
  const byUid = {}; rows.forEach(l => { if (l.uid) byUid[l.uid] = l; });
  const ev = l => l ? { s: l.session, t: String(l.time || '').slice(0, 16), who: l.name, text: String(l.text || '').slice(0, 120), uid: l.uid } : null;
  const n = readNotes() || emptyNotes(), items = [];
  (n.npcs || []).forEach(x => {
    const names = [x.name].concat(akaList(x.aka)).map(v => String(v || '').trim()).filter(v => v.length >= 2);
    if (!names.length) return;
    const hit = t => names.some(v => t.indexOf(v) >= 0);
    const seen = sess.filter(s => hit(txtS[s]));
    (x.src || []).forEach(u => { const l = byUid[u]; if (l && seen.indexOf(l.session) < 0) seen.push(l.session); });
    seen.sort((a, b) => pos(a) - pos(b));
    if (!seen.length) return;
    const last = seen[seen.length - 1], gap = pos(cur) - pos(last);
    if (gap < RADAR_NPC) return;
    const lastLine = (byS[last] || []).filter(l => hit(l.text)).pop() || (x.src || []).map(u => byUid[u]).filter(l => l && l.session === last).pop();
    const firstLine = (byS[seen[0]] || []).find(l => hit(l.text));
    items.push({ key: 'npc:' + x.id, kind: 'npc', id: x.id, title: x.name, gap, first: seen[0], last, seen: seen.slice(-6),
      why: '세션 ' + last + ' 뒤로 ' + gap + '세션째 안 나왔어요', ev: [ev(firstLine), lastLine !== firstLine ? ev(lastLine) : null].filter(Boolean) });
  });
  (n.clues || []).forEach(x => {
    if (String(x.status || '') === '해결') return;
    const ls = (x.src || []).map(u => byUid[u]).filter(Boolean).sort((a, b) => pos(a.session) - pos(b.session) || a.id - b.id);
    if (!ls.length) return;
    const first = ls[0], lastL = ls[ls.length - 1], gap = pos(cur) - pos(lastL.session);
    if (gap < RADAR_CLUE) return;
    items.push({ key: 'clue:' + x.id, kind: 'clue', id: x.id, title: String(x.text || '').slice(0, 80), gap, first: first.session, last: lastL.session,
      why: '세션 ' + first.session + '에서 나온 미해결 단서' + (lastL.session !== first.session ? ' (마지막 언급 세션 ' + lastL.session + ')' : '') + ', ' + gap + '세션째 그대로예요', ev: [ev(first), lastL !== first ? ev(lastL) : null].filter(Boolean) });
  });
  items.sort((a, b) => b.gap - a.gap || (a.kind === 'clue' ? -1 : 1));
  const shown = [], hidden = [];
  items.forEach(it => {
    const o = off[it.key];
    // '나중에'는 누른 세션이 끝나면(더 뒤 세션이 생기면) 다시 보인다. '해당 없음'은 마스터가 되돌리기 전까지 숨긴다
    const isOff = o && (o.st === 'off' || (o.st === 'later' && String(o.sess) === cur));
    (isOff ? hidden : shown).push(isOff ? Object.assign({ off: o.st }, it) : it);
  });
  return { ok: true, cur, sessions: sess.length, items: shown.slice(0, RADAR_MAX), more: Math.max(0, shown.length - RADAR_MAX), hidden: hidden.map(h => ({ key: h.key, kind: h.kind, title: h.title, off: h.off })) };
}
function kRadarOff(key, st) {
  key = String(key || ''); st = String(st || '');
  if (!/^(npc|clue):[\w-]{1,40}$/.test(key)) return { ok: false, error: '고를 항목이 잘못됐어요' };
  if (['off', 'later', ''].indexOf(st) < 0) return { ok: false, error: '잘못된 요청' };
  return withLock(20000, () => {
    const o = radarOffMap(), list = sessionList().sessions;
    if (st) o[key] = { st, sess: list.length ? list[list.length - 1].session : '', at: now() }; else delete o[key];
    const ks = Object.keys(o); if (ks.length > 300) ks.sort((a, b) => String(o[a].at).localeCompare(String(o[b].at))).slice(0, ks.length - 300).forEach(k => delete o[k]);
    setConf('radarOff', JSON.stringify(o));
    return { ok: true };
  });
}

// 근거 원문: 발언ID(단서) 또는 발언 번호(요약) → 그 줄과 앞뒤 몇 줄
function evidence(uids, ids, rv, ctx, session) {
  ctx = Math.max(0, Math.min(ctx, 5));
  const rows = allLineRows();
  const only = /^\d{1,5}$/.test(String(session || '')) ? String(session) : '';      // 세션을 정하면 그 세션의 줄만 (다른 회차의 번호·앞뒤 줄은 보여 주지 않는다)
  const curRv = getConf('resetVer') || '0';
  const pos = [];
  const byUid = {};
  rows.forEach((l, i) => { if (l.uid) byUid[l.uid] = i; });
  const missing = [];
  uids.slice(0, 20).forEach(u => {
    if (byUid[u] != null) { pos.push(byUid[u]); return; }
    const m = /^id:(\d+):(\d+)$/.exec(u);          // 발언ID가 없던 예전 줄: id:초기화번호:번호
    if (m && m[1] === curRv && rows[Number(m[2]) - 1]) pos.push(Number(m[2]) - 1); else missing.push(u);
  });
  if (ids.length && (!rv || rv === curRv)) ids.slice(0, 20).forEach(n => { if (n > 0 && rows[n - 1] && rows[n - 1].id === n && (!only || rows[n - 1].session === only)) pos.push(n - 1); else missing.push('#' + n); });
  else if (ids.length) missing.push('기록이 초기화돼서 원문이 없어요');
  const focus = new Set(pos.map(i => rows[i].id));
  const take = new Set();
  pos.forEach(i => { for (let k = Math.max(0, i - ctx); k <= Math.min(rows.length - 1, i + ctx); k++) if (!only || rows[k].session === only) take.add(k); });
  const lines = Array.from(take).sort((a, b) => a - b).map(i => Object.assign({}, rows[i], { focus: focus.has(rows[i].id) }));
  return { ok: true, lines, missing };
}

function allData() {
  const ss = SS();
  const sums = ss.getSheetByName(SH.SUM).getDataRange().getValues().slice(1)
    .map((r, i) => ({ id: i + 2, session: String(r[0]), from: String(r[1]), to: String(r[2]), text: decS(r[3]), seg: String(r[5] || '') }));
  const chars = ss.getSheetByName(SH.CHAR).getDataRange().getValues().slice(1)
    .map(r => { let c = {}; try { c = JSON.parse(decS(r[2]) || '{}'); } catch (e) {} return Object.assign({}, cardClean(c), { tab: decS(r[0]), player: decS(r[1]), portrait: decS(r[5]) }); });
  const imgs = ss.getSheetByName(SH.IMG).getDataRange().getValues().slice(1)
    .map(r => { let a = {}; try { a = JSON.parse(decS(r[4]) || '{}'); } catch (e) {} return { time: String(r[0]), session: String(r[1]), url: decS(r[3]), title: a.title || '', text: a.text || '', description: a.description || '' }; });
  return {
    ok: true, v: versions(), summaries: sums, notes: readNotes() || emptyNotes(), characters: chars, images: imgs,
    story: storyText(), rule: ruleInfo(), roomTitle: roomTitle(), archiveOn: archiveLinked() ? (String(getConf('archiveMe') || '') || true) : false, glossary: getConf('glossary'), keeperName: getConf('keeperName') || '',
    charUrl: getConf('charUrl'), charMap: confJson('charMap', []), colors: confJson('colors', {}),
    corrections: confJson('corrections', []),
    recap: confJson('recap', null), awards: confJson('awards', null),     // 마스터가 '공개'를 누른 것만 들어 있다
    bookmarks: confJson('bookmarks', []),
    theme: confJson('theme', {}),
    notesFail: notesFail().length, stuck: stuckInfo()                                        // 정리 실패 보관 건수 (마스터 탭에 '다시 정리' 버튼)                                         // 방 테마 (마스터가 고름, 비어 있으면 룰을 따라감)
  };
}

/* ───────────── 📌 북마크: 요약 타임라인의 한 줄을 누구나 표시 ─────────────
 * {sid: 요약 줄 번호(시트 행), text: 그 줄 글자, by, at, session} 최대 200개. 요약을 고쳐 글이 바뀌면 화면의 "북마크 모음"에만 남는다. */
function bookmark(b) {
  const sid = Number(b.sid), text = String(b.text || '').trim().slice(0, 400);
  if (!sid || !text) return { ok: false, error: '북마크할 줄을 찾지 못했어요' };
  return withLock(20000, () => {
    let list = confJson('bookmarks', []);
    const i = list.findIndex(x => x && x.sid === sid && x.text === text);
    if (b.on === false) { if (i >= 0) list.splice(i, 1); }
    else if (i < 0) list.push({ sid, text, by: String(b.name || '').trim().slice(0, 40), at: now(), session: String(b.session || getConf('session') || '') });
    list = list.slice(-200);
    setJson('bookmarks', list); bump('sumVer');
    return { ok: true, bookmarks: list };
  });
}

/* ───────────── 🧭 다음 할 일: 지금까지의 공개 기록으로 "다음에 해 볼 만한 것"을 추천 ─────────────
 * 요약·정리·북마크가 바뀌었거나(북마크는 sumVer를 올린다) 그 뒤로 말이 40줄 넘게 쌓였을 때만 새로 만든다. 그대로면 저장된 것을 돌려준다.
 * 아직 요약되지 않은 방금 한 말(공개 대화 원문)도 함께 읽어서, 요약이 늦어도 방금 일어난 일을 놓치지 않는다. 마스터 자료는 보지 않는다(publicAi).
 * basis = 추천을 만들 때 읽은 기록의 범위(읽은 시점 기준). behind = 그 뒤로 쌓인 줄 수(화면에서 "오래된 추천"으로 표시). */
const NEXT_KINDS = ['장소', '인물', '단서', '행동', '준비'];
const NEXT_RAW_LINES = 80, NEXT_RAW_CHARS = 6000, NEXT_RAW_LINE = 600, NEXT_STALE_LINES = 40;
function nextSteps(force) {
  const rv0 = String(getConf('resetVer') || '0'), sess = String(getConf('session') || '1');
  const key = [getConf('sumVer'), getConf('notesVer'), sess, rv0].join('.');
  const cur = confJson('nextSteps', null);
  const total = totalLines();
  // 다른 세션·초기화 전에 만든 추천은 어떤 경우에도 지금 추천으로 돌려주지 않는다 (1분 제한·만드는 중 안내보다 먼저 본다)
  const kp = cur && cur.key ? String(cur.key).split('.') : [];
  const mine = !!cur && String(cur.sess != null ? cur.sess : kp[2]) === sess && String(cur.rv != null ? cur.rv : kp[3]) === rv0;
  const old = mine ? cur : null;
  const behind = old && old.basis ? Math.max(0, total - Number(old.basis.total || 0)) : 0;
  // fresh = 추천을 만든 뒤 읽지 않은 새 기록·자료 변경이 없다 / reusable = (요금을 아끼려고) 새로 만들지 않고 받아 둔 추천을 다시 써도 되는 범위 안이다 / reused = 이 답이 받아 둔 추천이다
  // 다시 쓴다는 이유로 최신이라고 답하지 않는다: 새 말이 1줄이라도 있으면 fresh는 false
  if (old && old.key === key && behind < NEXT_STALE_LINES && !force) return { ok: true, next: old, fresh: behind === 0, reusable: true, reused: true, behind };
  if (old && force && Date.now() - Number(old.t || 0) < 60 * 1000) return { ok: true, next: old, fresh: old.key === key && !behind, reusable: old.key === key && behind < NEXT_STALE_LINES, reused: true, moved: old.key !== key, wait: true, behind };
  const sums = sheet(SH.SUM);
  const rows = sums.getLastRow() >= 2 ? sums.getRange(2, 1, sums.getLastRow() - 1, 4).getValues() : [];
  const recent = rows.filter(r => String(r[0]) === sess).map(r => decS(r[3])).filter(t => t && !/\(잡담 위주, 진행 없음\)/.test(t)).slice(-6);
  const story = storyTail(2500);
  // 방금 한 말: 아직 요약되지 않은 이번 세션의 공개 대화 (끝에서부터 80줄·6,000자까지)
  const processed = Math.min(total, Number(getConf('processedId') || 0));
  const unread = readLines(Math.max(processed, total - NEXT_RAW_LINES), NEXT_RAW_LINES).filter(l => String(l.session) === sess && String(l.text).trim() && !/^※ 받아쓰기 끊김/.test(l.text));
  // 긴 말은 앞 350자와 끝 250자만 보낸다(가운데를 줄였다고 적는다). 가장 새 말은 예산을 넘어도 반드시 넣고, 그 앞은 6,000자 안에서 새것부터 담는다
  const clip = t => { t = String(t); return t.length <= NEXT_RAW_LINE ? t : t.slice(0, 350) + ' …(가운데 ' + (t.length - 600) + '자 줄임)… ' + t.slice(-250); };
  let raw = [], size = 0, cutN = 0;
  for (let i = unread.length - 1; i >= 0; i--) {
    const full = String(unread[i].text), tx = clip(full);
    if (raw.length && size + tx.length + 20 > NEXT_RAW_CHARS) break;
    size += tx.length + 20; if (tx !== full) cutN++;
    raw.unshift({ id: unread[i].id, last: unread[i].last || unread[i].id, name: unread[i].name, time: unread[i].time, text: tx });
  }
  if (!recent.length && !story.trim() && raw.length < 5 && !cutN) return { ok: true, next: null, empty: true };
  // basis: 실제로 AI에 보낸 범위. rawFrom~rawTo = 보낸 발언 번호, rawSkip = 요약도 안 됐고 이번에 읽지도 못한 줄 수, rawCut = 가운데를 줄여 보낸 긴 말 수
  const rawFrom = raw.length ? raw[0].id : 0, rawTo = raw.length ? raw[raw.length - 1].last : 0;
  const basis = { processedId: processed, total, rawFrom, rawTo, rawN: raw.length, rawCut: cutN, rawSkip: raw.length ? Math.max(0, rawFrom - 1 - processed) : Math.max(0, total - processed),
    lastTime: raw.length ? raw[raw.length - 1].time : '', sums: recent.length, sumVer: String(getConf('sumVer') || ''), notesVer: String(getConf('notesVer') || '') };
  const c = roomCache();
  if (c.get('nextBusy')) return { ok: true, next: old, busy: true, fresh: !!old && old.key === key && !behind, reusable: false, reused: !!old, moved: !!old && old.key !== key, behind };
  c.put('nextBusy', '1', 150);
  try {
    const n = readNotes() || emptyNotes();
    const nm = x => x.name || x.title || '';
    const places = (n.places || []).map(x => '- ' + nm(x) + (x.desc ? ': ' + String(x.desc).slice(0, 80) : '') + (x.found ? ' / 발견: ' + String(x.found).slice(-160) : '')).join('\n');
    const npcs = (n.npcs || []).map(x => '- ' + nm(x) + (x.affil ? ' (' + x.affil + ')' : '') + (x.relation ? ': ' + String(x.relation).slice(0, 80) : '')).join('\n');
    const clues = (n.clues || []).filter(x => x.status !== '해결').slice(-40).map(x => '- [' + (x.kind || '확인') + '] ' + String(x.text || '').slice(0, 140)).join('\n');
    const bms = confJson('bookmarks', []).filter(x => x.session === sess).slice(-15).map(x => '- ' + String(x.text).replace(/\s*\(#[^)]*\)/g, '')).join('\n');
    const sys = 'TRPG 세션의 공개 기록(줄거리·요약·정리·방금 한 말)을 읽고, 플레이어들이 지금 상황을 한눈에 떠올리고 다음에 해 볼 만한 것을 고르도록 돕는 조수다. ' +
      '기록에 나온 사실만 근거로 삼고, 시나리오의 숨은 진실을 지어내거나 단정하지 마라. 이미 끝낸 일은 다시 권하지 마라. 정답을 알려 주거나 한 가지 행동을 강요하지 말고 고를 수 있는 후보로 적어라. ' +
      '"방금 한 말"은 가장 새로운 정보다. 요약·정리와 어긋나면 방금 한 말을 따르고, 방금 한 말에서 이미 해결됐거나 하지 않기로 한 일은 권하지 마라. ' + FACT_RULES +
      '플레이어가 북마크한 내용과 풀리지 않은 단서를 우선 고려하라. 짧고 구체적으로, 한국어로.';
    const stable = '## 룰\n' + ruleInfo().name + '\n\n## 출력 형식 (JSON 하나만)\n' +
      '{"now":{"scene":"지금 있는 곳과 장면 한 줄 (모르면 빈칸)","just":"방금 일어난 중요한 일 한두 문장 (없으면 빈칸)","agreed":"플레이어들이 하기로 정한 일 (없으면 빈칸)","held":"하다가 멈췄거나 미뤄 둔 일 (없으면 빈칸)"},' +
      '"items":[{"kind":"' + NEXT_KINDS.join('|') + '","title":"한 줄 제안 (예: 장미 정원의 분수대를 조사한다)","why":"그렇게 권하는 이유 한 문장 (기록 근거)","target":"관련 장소·인물 이름 (정리 목록의 이름 그대로, 없으면 빈칸)","prio":1,"src":[12,15],"guess":false}]}\n' +
      '규칙: items는 5~8개. prio는 1(지금 바로 할 만한 것)~3이고 prio 1은 많아야 3개. kind 장소=가 볼 곳, 인물=만나거나 물어볼 사람, 단서=확인·대조할 단서, 행동=해 볼 행동·판정, 준비=챙길 것·조심할 것. 같은 내용을 겹치지 마라. ' +
      'src는 근거가 된 "방금 한 말"의 #번호 (최대 3개, 요약·정리가 근거면 빈 배열). guess는 기록에서 확인되지 않은 짐작에 기대는 제안이면 true. now의 각 칸도 기록에 있는 것만 적어라.';
    const fresh = '## 누적 줄거리 (끝부분)\n' + (story || '(없음)') + '\n\n## 이번 세션 최근 요약\n' + (recent.join('\n\n') || '(없음)') +
      '\n\n## 장소\n' + (places || '(없음)') + '\n\n## NPC\n' + (npcs || '(없음)') + '\n\n## 풀리지 않은 단서\n' + (clues || '(없음)') +
      '\n\n## 플레이어가 북마크한 장면\n' + (bms || '(없음)') +
      '\n\n## 방금 한 말 (아직 요약되지 않은 대화 원문, 가장 새로운 정보)\n' + (raw.map(l => '#' + l.id + ' ' + l.name + ': ' + l.text).join('\n') || '(없음)');
    const r = publicAi(() => parseJson(claude(sys, [stable, fresh], 3000)));
    const rawIds = new Set(raw.map(l => l.id));
    const items = (Array.isArray(r.items) ? r.items : []).filter(x => x && x.title).slice(0, 10).map(x => ({
      kind: NEXT_KINDS.indexOf(String(x.kind)) >= 0 ? String(x.kind) : '행동', title: String(x.title).slice(0, 160), why: String(x.why || '').slice(0, 240),
      target: String(x.target || '').slice(0, 60), prio: Math.min(3, Math.max(1, Number(x.prio) || 2)),
      src: (Array.isArray(x.src) ? x.src : []).map(Number).filter(i => rawIds.has(i)).slice(0, 3), guess: !!x.guess })).sort((a, b) => a.prio - b.prio);
    items.forEach((x, i) => { if (x.prio === 1 && items.slice(0, i).filter(y => y.prio === 1).length >= 3) x.prio = 2; });      // "지금 할 일"은 세 개까지만
    const nw = r.now && typeof r.now === 'object' ? r.now : {};
    const o = { key, sess, rv: rv0, t: Date.now(), at: now(), items, basis,
      now: { scene: String(nw.scene || '').slice(0, 120), just: String(nw.just || '').slice(0, 300), agreed: String(nw.agreed || '').slice(0, 200), held: String(nw.held || '').slice(0, 200) } };
    // AI가 답하는 사이 기록이 초기화됐거나 세션이 넘어갔으면 옛 기록으로 만든 추천을 저장하지 않는다
    const saved = withLock(20000, () => {
      confLoad(true);
      if (String(getConf('resetVer') || '0') !== rv0 || String(getConf('session') || '1') !== sess) return false;
      setJson('nextSteps', o); return true;
    });
    if (!saved) return { ok: true, next: null, changed: true };
    // 만드는 사이 요약·정리가 바뀌었으면(key가 달라짐) 최신이라고 하지 않는다. 다음에 열 때 새로 만든다
    const keyNow = [getConf('sumVer'), getConf('notesVer'), sess, rv0].join('.'), b2 = Math.max(0, totalLines() - total);
    return { ok: true, next: o, fresh: keyNow === key && !b2, reusable: keyNow === key && b2 < NEXT_STALE_LINES, reused: false, moved: keyNow !== key, behind: b2 };
  } finally { c.remove('nextBusy'); }
}

/* ───────────── 📜 세션 기록 (대장 스타일) ─────────────
 * 한 세션의 요약·정리·캐릭터·북마크(공개 자료만)를 읽고, 대장이 한글 파일에 써 온 형식의 기록을 만든다.
 * 형식: 머리말(룰 시나리오 / KP·PL / PC(PL): 직업) → 장소마다 구분선 → 줄표 깊이로 사건 → [대괄호]는 확인된 사실·얻은 것·판정 결과 → 결말.
 * 아카이브 메모(실제 날짜, 한 줄 요약, 북마크, 미해결 단서, NPC, 내 PC가 한 일)는 따로 돌려준다.
 * 같은 입력이면 저장해 둔 결과를 다시 쓴다(요금 절약). 마스터 전용 자료는 읽지 않는다(publicAi). */
function myRecInput(sess) {
  const sums = sheet(SH.SUM);
  const rows = sums.getLastRow() >= 2 ? sums.getRange(2, 1, sums.getLastRow() - 1, 4).getValues() : [];
  const parts = rows.filter(r => String(r[0]) === sess).map(r => ({ from: String(r[1]), to: String(r[2]), text: decS(r[3]) }))
    .filter(x => x.text && !/^\s*-?\s*\(잡담 위주, 진행 없음\)\s*$/.test(x.text));
  const ls = sheet(SH.LINES), last = ls.getLastRow();
  let date = '', start = '', end = ''; const who = [], said = [];
  const ts = t => t instanceof Date ? Utilities.formatDate(t, TZ, 'yyyy-MM-dd HH:mm:ss') : String(t || '');
  if (last >= 2) { const v = ls.getRange(2, 2, last - 1, 4).getValues(); for (let i = 0; i < v.length; i++) if (String(v[i][1]) === sess) {
    const t = ts(v[i][0]); if (!start) start = t; end = t; if (!date) date = t.slice(0, 10);
    const w = decS(v[i][2]).trim(); if (w && who.indexOf(w) < 0 && who.length < 20) who.push(w);
    const x = decS(v[i][3]).trim(); if (w && x && !/^※/.test(x)) said.push({ who: w, text: x });
  } }
  const n = readNotes() || emptyNotes();
  const chars = sheet(SH.CHAR).getDataRange().getValues().slice(1).map(r => { let c = {}; try { c = JSON.parse(decS(r[2]) || '{}'); } catch (e) {} c = cardClean(c); return { player: decS(r[1]), name: c.name || decS(r[0]), job: c.occupation, san: c.san, hp: c.hp, luck: c.luck }; }).filter(c => c.name);
  const bms = confJson('bookmarks', []).filter(x => String(x.session) === sess).map(x => ({ text: String(x.text).replace(/\s*\(#[^)]*\)/g, ''), by: x.by || '' }));
  return { sess, date, start, end, who, said, parts, notes: n, chars, bms, keeper: getConf('keeperName') || '', room: roomTitle(), rule: ruleInfo() };
}
// 명대사 고르기용: 이 세션의 실제 대사 중 너무 짧거나 긴 것은 빼고, 고르게 최대 n줄
function myRecQuoteCands(said, n) {
  const c = said.filter(x => x.text.length >= 8 && x.text.length <= 120);
  if (c.length <= n) return c;
  const out = []; for (let i = 0; i < n; i++) out.push(c[Math.floor(i * c.length / n)]);
  return out;
}
const myRecNorm = t => String(t || '').replace(/[\s"'“”‘’「」『』.,!?~…·\-]/g, '');
// AI가 고른 명대사가 정말 이 세션에서 그 사람이 한 말인지 서버가 확인한다 (말 바꾸기·지어내기 막기)
function myRecQuotes(qs, said) {
  const out = [];
  (Array.isArray(qs) ? qs : []).forEach(q => {
    if (!q || out.length >= 3) return;
    const text = String(q.text || '').trim().replace(/^["“]|["”]$/g, ''), who = String(q.who || '').trim(), k = myRecNorm(text);
    if (k.length < 4 || text.length > 140) return;
    const hit = said.find(x => (!who || x.who === who) && myRecNorm(x.text).indexOf(k) >= 0);
    if (hit && !out.some(o => o.text === text)) out.push({ who: hit.who, text });
  });
  return out;
}
// 실제로 논 시간 (첫 말 ~ 마지막 말)
function myRecPlay(start, end) {
  if (!start || !end) return null;
  const p = t => { const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/.exec(t); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime() : NaN; };
  const mins = Math.round((p(end) - p(start)) / 60000);
  if (!(mins >= 0)) return null;
  return { start: start.slice(11, 16), end: end.slice(11, 16), endDate: end.slice(0, 10), mins };
}
function myRecord(sess, me, force) {
  if (!/^\d{1,5}$/.test(sess)) return { ok: false, error: '세션을 골라 주세요' };
  const rv0 = String(getConf('resetVer') || '0'), inp = myRecInput(sess);
  if (!inp.parts.length) return { ok: true, empty: true, error: '세션 ' + sess + '에는 아직 요약이 없어요. "지금 요약"을 누른 뒤 다시 해 주세요' };
  me = String(me || '').trim().slice(0, 30);
  const nm = x => x.name || x.title || '';
  const n = inp.notes;
  const myPc = me ? (inp.chars.find(c => c.player === me) || {}).name || '' : '';
  const pcs = inp.chars.map(c => c.name + '(' + (c.player || '?') + '): ' + [c.job, c.san ? '이성 ' + c.san : '', c.hp ? '체력 ' + c.hp : ''].filter(Boolean).join(', ')).join('\n');
  const npcs = (n.npcs || []).map(x => '- ' + nm(x) + (x.affil ? ' (' + x.affil + ')' : '') + (x.traits ? ': ' + String(x.traits).slice(0, 100) : '') + (x.relation ? ' / ' + String(x.relation).slice(0, 100) : '')).join('\n');
  const places = (n.places || []).map(x => '- ' + nm(x) + (x.desc ? ': ' + String(x.desc).slice(0, 100) : '') + (x.found ? ' / 발견: ' + String(x.found).slice(-200) : '')).join('\n');
  const clues = (n.clues || []).map(x => '- [' + (x.status || '미해결') + '] ' + String(x.text || '').slice(0, 160)).join('\n');
  const sumsTxt = inp.parts.map(x => '(' + x.from.slice(11, 16) + '~' + x.to.slice(11, 16) + ')\n' + x.text.replace(/\s*\(#[^)]*\)/g, '')).join('\n\n');
  const prev = sess !== '1' ? storyTail(1200) : '';
  const fresh = '## 방\n' + inp.room + ' · 룰 ' + inp.rule.name + ' (약자 ' + (inp.rule.abbr || '') + ')\n## 세션\n' + sess + '회차' + (inp.date ? ' · ' + inp.date : '') +
    '\n## 마스터(KP)\n' + (inp.keeper || '(모름)') + '\n## 탐사자(PC이름(플레이어): 직업, 지금 수치)\n' + (pcs || '(없음)') +
    (prev ? '\n\n## 지난 이야기 (참고만, 이번 기록에 옮기지 마라)\n' + prev : '') +
    '\n\n## 이번 세션 요약 (시간순, 【장소】로 나뉨)\n' + sumsTxt +
    '\n\n## 장소 정리\n' + (places || '(없음)') + '\n\n## NPC 정리\n' + (npcs || '(없음)') + '\n\n## 단서 정리\n' + (clues || '(없음)') +
    '\n\n## 플레이어가 북마크한 장면 (본문의 그 장면 줄 끝에 " 📌"를 붙인다)\n' + (inp.bms.map(b => '- ' + b.text).join('\n') || '(없음)') +
    '\n\n## 실제 대사 일부 (명대사는 여기서만 고르고, 글자를 바꾸지 말고 그대로 옮긴다)\n' + (myRecQuoteCands(inp.said, 150).map(x => x.who + ': ' + x.text.slice(0, 120)).join('\n') || '(없음)') +
    '\n\n## 이 기록을 내보내는 사람\n' + (me || '(모름)') + (myPc ? ' · 그 사람의 PC: ' + myPc : ' · 그 사람의 PC는 캐릭터 표에서 찾지 못함');
  const hash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, MYREC_VER + '|' + rv0 + '|' + fresh, Utilities.Charset.UTF_8));
  const sh = ensureSheet('세션기록');
  const old = sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues() : [];
  let rowAt = -1;
  for (let i = 0; i < old.length; i++) if (String(old[i][0]) === sess) { rowAt = i + 2; if (String(old[i][1]) === hash && !force) { try { return archiveAfter(sess, Object.assign({ ok: true, reused: true }, JSON.parse(decS(old[i][3]))), inp.who); } catch (e) {} } }
  const c = roomCache(), bk = 'myRecBusy:' + sess;
  if (c.get(bk)) return { ok: false, busy: true, error: '다른 사람이 이 세션 기록을 만드는 중이에요. 1~2분 뒤 다시 눌러 주세요' };
  c.put(bk, '1', 300);
  try {
    const sys = 'TRPG 세션의 공개 기록(요약·정리·캐릭터·북마크)을 읽고, 이 모임의 마스터가 오래 써 온 "세션 기록" 형식 그대로 한 세션의 기록을 쓰는 서기다. ' +
      '기록에 있는 사실만 쓴다. 요약·정리에 없는 사건·판정·수치·대사를 지어내지 마라. 요약에 "(추측)"이 붙은 것은 사실로 바꾸지 말고 "(추측)"을 남겨라. NPC의 말은 "~라고 함"으로 적어라. ' +
      '"※ 받아쓰기 끊김" 같은 기계 안내와 근거 번호(#12)는 옮기지 마라. 한국어로.';
    const stable = '## 형식 규칙 (이대로 흉내 낸다)\n' +
      '본문(body)은 이 모임 마스터가 써 온 키워드 메모 형식이다.\n' +
      '1. 첫 줄은 도입 한두 줄 (배경과 이번 세션이 어떻게 시작했는지). 이어서 빈 줄 없이 본문.\n' +
      '2. 이야기 속 날짜가 바뀌면 줄표로 감싼 한 줄: "-1922년 10월 27일 금요일-". 이야기 속 시각이 나오면: "-오후 3시-". 결정적 순간 외침도 같은 모양으로 쓸 수 있다: "-지금이야!-".\n' +
      '3. 장소가 바뀔 때마다 장소 줄 한 줄: "-[산타모니카 탐정 사무소]-" (줄표와 대괄호로 감싼 장소 이름, 문서에서 가운데 정렬된다). 요약의 【장소】를 따른다. 순서는 날짜 → 시각 → 장소.\n' +
      '4. 사건은 줄 맨 앞 줄표 개수로 깊이를 나타낸다: "-" 큰 사건, "--" 그 안의 세부, "---" 더 세부. 전투는 "--순서: A-B-C" 한 줄 뒤에 피해를 이어 적는다.\n' +
      '5. 문체는 키워드 메모: 완성된 문장 대신 "~함", "~음", "~중", 명사로 끝낸다. 조사는 줄여도 된다. 감정·분위기 묘사는 거의 쓰지 않는다. NPC의 중요한 말은 큰따옴표로 짧게 옮긴다.\n' +
      '6. 대괄호 [ ]는 확인된 사실·단서·얻은 물건·판정 결과에만 쓴다. 예: "[택시도 사라짐.]", "관찰력[어려운 성공]", "[38구경 권총, 마체테]".\n' +
      '7. 기록에 있는 숫자는 빠뜨리지 않는다: 피해 "4뎀", 판정 결과(대성공·극단적 성공·대실패), 이성 소모·회복, 행운 소모.\n' +
      '8. 본문 끝에 구분선을 따로 두지 않는다. 결말·후일담은 body에 쓰지 말고 따로 적는다.\n' +
      '9. 이모지·굵게·제목 기호(#, ■)는 쓰지 않는다. 꾸밈 없이 평평한 글. 예외: 플레이어가 북마크한 장면의 줄 끝에만 " 📌".\n\n' +
      '## 예시 (형식만 참고. 내용은 지어낸 것이니 절대 옮기지 마라)\n' +
      '{"title":"CoC 안개 낀 등대","pcs":["엘리 하퍼(소금빵): 기자. 겁이 많지만 끈질김.","토머스 레인(프레이피스): 의사. 냉정함."],"setting":"1920s 매사추세츠 해안",' +
      '"glance":{"one":"사흘째 꺼진 등대를 조사하다 등대지기의 일지를 찾음.","ending":"진행 중. 등대 꼭대기는 다음 회차에.","mine":"토머스(프레이피스): 잠긴 문 자물쇠를 땀.","keys":"[젖은 발자국] → [등대지기의 일지] → [녹슨 열쇠]"},' +
      '"body":"등대지기의 실종 소식을 듣고 섬으로 건너옴.\\n-1924년 9월 3일 수요일-\\n-오후 4시-\\n-[선착장]-\\n-어부 노인이 맞이함. 등대 불이 사흘째 꺼짐.\\n--노인은 등대지기가 밤마다 노래했다고 함.\\n---심리학[실패]: 노인의 속내 모름.\\n-[등대 1층]-\\n-문이 안에서 잠김. 토머스가 자물쇠 땀.\\n--관찰력[성공]: [바닥에 젖은 발자국, 바다 쪽으로.] 📌\\n-엘리 계단에서 미끄러짐. 2뎀.\\n[등대지기의 일지, 녹슨 열쇠]",' +
      '"ending":"진행 중. 다음 회차에 등대 꼭대기로.","epilogue":[],' +
      '"memo":{"npcs":["어부 노인: 선착장에서 맞이함. 등대지기가 노래했다고 함."],"places":["선착장","등대 1층"],"clues":["[해결] 등대 문이 잠긴 이유: 안에서 잠금. (등대 1층에서 앎)","[미해결] 바다로 이어진 젖은 발자국의 주인. (등대 1층에서 얻음 → 아직 안 쓰임)"],' +
      '"mine":["잠긴 문의 자물쇠를 따서 등대에 들어감."],"quotes":[{"who":"소금빵","text":"저 불 꺼진 거 우리 탓 아니죠?"}],' +
      '"dice":["엘리 하퍼(소금빵): 받은 피해 2","토머스 레인(프레이피스): 관찰력 성공 · 심리학 실패"],"relations":["토머스 ↔ 어부 노인: 처음엔 경계 → 일지 이야기 뒤 조금 믿음"],' +
      '"carry":["다음 회차로: 등대 꼭대기, 발자국의 주인"],"check":["노인의 이름이 기록에 없음."]}}\n\n' +
      '## 출력 형식 (JSON 하나만, 위 예시와 같은 키)\n' +
      'title: "룰약자 시나리오(방) 제목". pcs: 탐사자마다 "PC이름(플레이어): 직업. 한 줄 특징." (플레이어 이름은 주어진 그대로). setting: 시대·장소 한 마디 (모르면 빈칸).\n' +
      'glance: one=한 줄 요약(40자 안팎), ending=결말 한 줄, mine=내보내는 사람의 PC가 한 가장 큰 일 한 줄("PC이름(플레이어): ~", PC를 모르면 빈칸), keys=열쇠 단서의 흐름 "[A] → [B] → [C]".\n' +
      'body: 위 형식 규칙의 본문 (줄바꿈은 \\n). ending: 생환/로스트/진행 중 + 한마디 (세션이 이야기 중간에 끝났으면 "진행 중. 다음 회차에 ~"). epilogue: 후일담 줄들 (기록에 있을 때만, 없으면 빈 배열).\n' +
      'memo.npcs: "이름: 역할·한 일. → 운명(기록에 있을 때만)". 비중이 작은 NPC는 한 줄에 "A / B / C"로 묶는다. memo.places: 이번에 간 장소 이름. memo.clues: "[해결] ~" 또는 "[미해결] ~" (단서 정리의 상태와 요약을 근거로). ' +
      'memo.clues에는 기록에 있으면 얻은 곳 → 쓴 곳을 괄호로 붙인다 ("(등대 1층에서 얻음 → 선착장에서 노인에게 보여 줌)", 안 쓰였으면 "→ 아직 안 쓰임"). ' +
      'memo.mine: 내보내는 사람의 PC가 한 일 2~3줄 (기록에 있는 것만, PC를 모르면 빈 배열). ' +
      'memo.quotes: 이번 세션 명대사 0~3개 {"who":말한 사람 이름(대사 목록의 이름 그대로),"text":대사 그대로}. "실제 대사 일부"에 있는 말만, 글자 하나 바꾸지 말 것. 웃기거나 결정적이거나 캐릭터다운 말. 마땅한 게 없으면 빈 배열. ' +
      'memo.dice: PC마다 한 줄, 요약에 나온 판정·피해·이성·행운만 ("PC이름(플레이어): 대성공 1(관찰력) · 대실패 1(회피) · 받은 피해 4 · 이성 -3"). 요약에 판정 기록이 없는 PC는 빼고, 하나도 없으면 빈 배열. ' +
      'memo.relations: 이번에 눈에 띄게 달라진 관계만 "A ↔ B: 전 → 후" (없으면 빈 배열). ' +
      'memo.carry: 캠페인 이어 보기. 지난 이야기의 미해결이 이번에 풀린 것("지난 회차 [X] → 이번에 풀림: ~"), 다음 회차로 넘어가는 것("다음 회차로: ~"). 2~4줄, 없으면 빈 배열. ' +
      'memo.check: 기록이 헷갈리거나 빠진 곳, 이름이 섞인 곳 (사람이 확인할 것, 없으면 빈 배열).';
    const r = publicAi(() => parseJson(claude(sys, [stable, fresh], 12000)));
    const clean = t => String(t == null ? '' : t).replace(/\r/g, '').replace(/\s*\(#\d[^)]*\)/g, '').replace(/^※ 받아쓰기 끊김.*(\n|$)/gm, '');
    const arr = (a, n, len) => (Array.isArray(a) ? a : []).map(x => clean(x).trim().slice(0, len || 300)).filter(Boolean).slice(0, n);
    const body = clean(r.body).replace(/^-{20,}\s*([^-\s].*)$/gm, '-[$1]-').replace(/^-{20,}\s*$/gm, '').replace(/\n{3,}/g, '\n\n').trim();      // 옛 구분선 모양으로 써 와도 -[장소]-로
    if (body.length < 40) return { ok: false, error: 'AI가 기록을 거의 쓰지 않았어요. 다시 눌러 주세요' };
    const g = r.glance && typeof r.glance === 'object' ? r.glance : {}, mm = r.memo && typeof r.memo === 'object' ? r.memo : {};
    // 머리말: 둘째 줄 "KP: 마스터 / PL: 플레이어들"(내보내는 사람은 빼요: 본인은 당연히 참여), 셋째 줄 "캐릭터(나), 캐릭터(플레이어)" (캐릭터 서고 스크립트가 이 두 줄을 읽어요)
    const notMe = w => w && w !== me && w !== inp.keeper;
    let players = inp.chars.map(c => c.player).filter(notMe);
    if (!inp.chars.length) players = inp.who.filter(w => notMe(w) && !/^배포연습$/.test(w));        // 캐릭터 표가 비었으면 이 세션에서 말한 사람(마스터·나 빼고)
    players = players.filter((w, i) => players.indexOf(w) === i);
    const pcLine = inp.chars.filter(c => c.player !== inp.keeper).map(c => c.name + '(' + (me && c.player === me ? '나' : c.player || '?') + ')').join(', ');
    const mine = t => me ? t.split('(' + me + ')').join('(나)') : t;
    const o = { sess, date: inp.date, me, title: clean(r.title || (inp.rule.abbr ? inp.rule.abbr + ' ' : '') + inp.room).trim().slice(0, 120),
      kp: 'KP: ' + (inp.keeper || '?') + ' / PL: ' + (players.length ? players.join(', ') : '?'),
      pcLine, pcs: arr(r.pcs, 12, 200).map(mine), setting: clean(r.setting).trim().slice(0, 80),
      glance: { one: clean(g.one).trim().slice(0, 160), ending: clean(g.ending).trim().slice(0, 200), mine: mine(clean(g.mine).trim().slice(0, 200)), keys: clean(g.keys).trim().slice(0, 300) },
      body: body.slice(0, 40000), ending: clean(r.ending).trim().slice(0, 300), epilogue: arr(r.epilogue, 20, 400),
      memo: { npcs: arr(mm.npcs, 40), places: arr(mm.places, 40, 80), clues: arr(mm.clues, 40), mine: arr(mm.mine, 5), check: arr(mm.check, 10),
        quotes: myRecQuotes(mm.quotes, inp.said), dice: arr(mm.dice, 12).map(mine), relations: arr(mm.relations, 10), carry: arr(mm.carry, 6) },
      play: myRecPlay(inp.start, inp.end),
      bms: inp.bms.slice(0, 30), at: now() };
    if (!o.memo.clues.length) o.memo.clues = (n.clues || []).map(x => '[' + ((x.status || '미해결') === '해결' ? '해결' : '미해결') + '] ' + String(x.text || '').slice(0, 160)).slice(0, 30);
    if (!o.memo.npcs.length) o.memo.npcs = (n.npcs || []).map(x => nm(x) + (x.affil ? '(' + x.affil + ')' : '') + (x.traits ? ': ' + String(x.traits).slice(0, 60) : '')).filter(Boolean).slice(0, 30);
    const saved = withLock(20000, () => {
      confLoad(true); if (String(getConf('resetVer') || '0') !== rv0) return false;
      const v = JSON.stringify(o);
      if (rowAt > 0 && String(sh.getRange(rowAt, 1).getValue()) === sess) sh.getRange(rowAt, 1, 1, 4).setNumberFormat('@').setValues([[sess, hash, o.at, enc(v)]]);
      else sh.appendRow([sess, hash, o.at, enc(v)]);
      return true;
    });
    if (!saved) return { ok: false, stale: true, error: '만드는 사이 기록이 초기화됐어요. 새로 고친 뒤 다시 해 주세요' };
    return archiveAfter(sess, Object.assign({ ok: true, reused: false }, o), inp.who);
  } finally { c.remove(bk); }
}
const MYREC_VER = '3';
