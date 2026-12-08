/* TRPG Archive 엔진 · 공통 재료 · NPC 반응 · 판정 보조 · 현황판 · 시작 카드 · 통계 · 코코포리아 · 시상식
 * 엔진은 Code.gs(키·설정·공통) + engine/e01~e13 파일로 나뉘어 있다 (12-02, 예전 Code.gs 한 파일을 나눈 것).
 * 앱 스크립트에서는 모든 파일이 같은 전역 공간을 쓰고 Code.gs → e01 → … → e13 순서로 읽힌다. 순서를 바꾸지 말 것. */
/* ───────────── 공통 재료 ───────────── */
function tms(t) { const d = new Date(String(t).replace(' ', 'T') + '+09:00').getTime(); return isNaN(d) ? 0 : d; }
function pickF(x, fields) { const o = {}; fields.forEach(f => { if (x[f] !== '' && x[f] != null) o[f] = x[f]; }); return o; }
function sameName(a, b) { return String(a || '').replace(/\s+/g, '') === String(b || '').replace(/\s+/g, ''); }
function recentTalk(n) {
  const total = totalLines();
  return readLines(Math.max(0, total - n), n).map(l => '[' + String(l.time).slice(11, 19) + '] ' + l.name + ': ' + l.text).join('\n');
}
function sessionSummaries(session, cap) {
  const rows = sheet(SH.SUM).getDataRange().getValues().slice(1)
    .filter(r => String(r[0]) === String(session))
    .map(r => ({ from: String(r[1]), to: String(r[2]), text: decS(r[3]) }))
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  let outS = rows.map(r => '[' + r.from.slice(11, 16) + '~' + r.to.slice(11, 16) + ']\n' + r.text).join('\n\n');
  cap = cap || 40000;
  if (outS.length > cap) outS = '(앞부분 생략)\n' + outS.slice(-cap);
  return { text: outS, count: rows.length };
}
// 정리본에서 지금 상황과 관계있는 부분만 고른다 ("해당 부분만 AI에 주기")
//  - 그 항목의 이름이 상황 설명(hay)에 나오거나, 고른 NPC·장소 이름(names)이 그 항목 내용에 나오면 관계있다고 본다.
function kbRelated(kb, hay, names, skipId, cap) {
  hay = String(hay || ''); names = (names || []).map(x => String(x || '').trim()).filter(x => x.length >= 2);
  const outR = []; let size = 0;
  const hit = nm => { nm = String(nm || '').trim(); return nm.length >= 2 && hay.indexOf(nm) >= 0; };
  const mention = x => { const t = JSON.stringify(x); return names.some(n => t.indexOf(n) >= 0); };
  const push = (label, o) => { const s = label + ' ' + JSON.stringify(o); if (size + s.length > cap) return; size += s.length; outR.push(s); };
  kb.places.forEach(p => { if (hit(p.name) || mention(p)) push('[장소]', pickF(p, KB_FIELDS.places)); });
  kb.npcs.forEach(n => { if (n.id !== skipId && (hit(n.name) || mention(n))) push('[다른 NPC]', pickF(n, ['name', 'role', 'secret', 'lies', 'knows'])); });
  kb.clues.forEach(c => { if (hit(c.where) || mention(c)) push('[단서]', pickF(c, KB_FIELDS.clues)); });
  kb.rolls.forEach(r => { if (hit(r.where) || hit(r.skill) || mention(r)) push('[판정]', pickF(r, KB_FIELDS.rolls)); });
  kb.scenes.forEach(s => { if (hit(s.title) || mention(s)) push('[장면]', pickF(s, KB_FIELDS.scenes)); });
  return outR;
}
const LEVELS = ['대성공', '극단적 성공', '어려운 성공', '성공', '실패', '대실패'];
function sessOf(v) { return /^\d{1,5}$/.test(String(v == null ? '' : v)) ? String(v) : String(getConf('session') || '1'); }     // 세션 번호는 숫자만 (아니면 지금 세션)
function txt(v, n) { return String(v == null ? '' : v).trim().slice(0, n || 600); }
function arr(v, n, len) { return (Array.isArray(v) ? v : (v ? [v] : [])).map(x => txt(x, len || 300)).filter(Boolean).slice(0, n || 8); }

/* ───────────── NPC 반응 제안 ───────────── */
function kNpc(b) {
  const rv = getConf('resetVer') || '0', gen = getConf('kbGen') || '0';
  const name = txt(b.npc, 60);
  const situation = txt(b.situation, 2000);
  if (!name) return { ok: false, error: 'NPC를 고르거나 이름을 적어 주세요' };
  if (!situation) return { ok: false, error: '지금 상황을 한 줄이라도 적어 주세요' };
  const kb = kbRead(), notes = readNotes() || emptyNotes();
  const place = txt(b.place, 60), skill = txt(b.skill, 40), level = LEVELS.indexOf(b.level) >= 0 ? b.level : '';
  const kn = kb.npcs.find(x => sameName(x.name, name));
  const pub = (notes.npcs || []).find(x => sameName(x.name, name));
  const claims = (notes.clues || []).filter(c => c.kind === '주장').slice(-30).map(c => '- ' + c.text);   // "집사는 ~라고 주장함"처럼 이름 대신 호칭으로 적힌 것도 있어서 모두 준다
  const rel = kbRelated(kb, [name, place, situation, skill].join(' '), [name, place], kn && kn.id, 5000);
  const system =
    '너는 TRPG 마스터(게임 마스터)의 진행을 돕는 비공개 조수다. 마스터가 NPC를 연기할 수 있게 그 NPC의 반응을 제안하라. ' +
    '규칙: ① NPC는 자기가 아는 것만 말한다. 진상이나 다른 NPC의 비밀 가운데 이 NPC가 모르는 것은 대사에 넣지 마라. ' +
    '② NPC가 숨기는 것은 판정 결과가 충분히 좋거나 상황이 그럴 만할 때만 조금 드러내라. 판정이 실패면 둘러대게 하라. ' +
    '③ 이 NPC가 이전에 한 말(주장)과 어긋나지 않게 하라. 어긋날 수밖에 없으면 warn에 적어라. ' +
    '④ 자료에 없는 사실을 새로 지어내지 마라. 자료가 부족하면 warn에 "자료에 없음"이라고 적고 무난한 반응을 제안하라. ' +
    '⑤ 대사는 한국어 구어체로 짧게, 마스터가 바로 소리 내어 읽을 수 있게 써라. JSON 하나만 출력하라.';
  const user =
    '## NPC 이름\n' + name + '\n\n' +
    '## 이 NPC의 비공개 설정 (마스터 전용)\n' + (kn ? JSON.stringify(pickF(kn, KB_FIELDS.npcs)) : '(정리본에 없음)') + '\n\n' +
    '## 관계있는 비공개 자료 (마스터 전용)\n' + (rel.length ? rel.join('\n') : '(없음)') + '\n\n' +
    (b.full ? '## 사건의 진상 전체 (마스터 전용, 이 NPC가 모르는 부분은 대사에 쓰지 말 것)\n' + (kb.truth || '(없음)') + '\n\n' : '') +
    '## 플레이어가 이 NPC에 대해 아는 것 (공개 기록)\n' + (pub ? JSON.stringify(pickF(pub, ['name', 'affil', 'age', 'traits', 'said', 'relation'])) : '(아직 기록 없음)') + '\n\n' +
    '## 공개 기록에 남은 NPC들의 주장 (이 가운데 이 NPC가 한 말이 있으면 그것과 어긋나지 않게)\n' + (claims.length ? claims.join('\n') : '(없음)') + '\n\n' +
    '## 방금까지의 대화 (받아쓰기)\n' + (recentTalk(30) || '(없음)') + '\n\n' +
    '## 지금 상황\n' + (place ? '장소: ' + place + '\n' : '') + situation + '\n' +
    (skill || level ? '판정: ' + (skill || '(기술 미지정)') + ' → ' + (level || '(결과 미지정)') + '\n' : '') + '\n' +
    '## 출력 형식\n{"lines":["대사 후보 1","대사 후보 2","대사 후보 3"],"expression":"표정·몸짓·목소리","inner":"속마음 (마스터만 봄)",' +
    '"reveal":"이번에 드러내도 되는 정보 (없으면 빈칸)","hide":"계속 숨겨야 하는 것 (없으면 빈칸)","consistency":"이전 주장과 맞는지 한 문장","warn":"주의할 점 (없으면 빈칸)"}';
  const res = parseJson(claude(system, user, 1500));
  const result = { lines: arr(res.lines, 4, 400), expression: txt(res.expression), inner: txt(res.inner), reveal: txt(res.reveal), hide: txt(res.hide), consistency: txt(res.consistency), warn: txt(res.warn) };
  // used: 실제로 AI에 보낸 마스터 자료의 범위 (화면에 그대로 보여 준다)
  const used = { inKb: !!kn, related: rel.length, full: !!b.full };
  if (!klogAdd('npc', getConf('session'), name, { npc: name, place, situation, skill, level, full: !!b.full }, result, { rv, gen })) return staleOut();
  return { ok: true, result, used };
}

/* ───────────── 판정 결과 보조 ───────────── */
// 원문에서 기술 이름이 나오는 대목을 찾아 앞뒤를 잘라 보여 준다 (AI 없이, 원문 글자 그대로)
// page: 그 대목이 있던 PDF의 쪽 번호. 올릴 때 쪽 표시가 남은 자료에서만 알 수 있고, 모르면 null (짐작해서 채우지 않는다)
function ksrcFind(skill, place, max) {
  skill = String(skill || '').trim(); place = String(place || '').trim();
  if (skill.length < 2) return [];
  const found = [], strip = t => t.replace(new RegExp(PAGE_MARK.source, 'g'), ' ').replace(/^[^⟦⟧]{0,10}⟧/, '').replace(/⟦[^⟦⟧]{0,10}$/, '').trim();
  ksrcEffective(ksrcAll(true)).forEach(r => {
    let i = -1, n = 0;
    while ((i = r.text.indexOf(skill, i + 1)) >= 0 && n < 3) {
      const a = Math.max(0, i - 220), z = Math.min(r.text.length, i + skill.length + 380);
      const ex = r.text.slice(a, z);
      const near = place.length >= 2 && ex.indexOf(place) >= 0, inPart = place.length >= 2 && r.text.indexOf(place) >= 0;
      found.push({ source: r.source, part: ordLabel(r.ord), page: pageAt(r.text, i), text: (a > 0 ? '…' : '') + strip(ex) + (z < r.text.length ? '…' : ''),
        place: near ? 'near' : (inPart ? 'part' : ''), score: near ? 2 : (inPart ? 1 : 0) });
      i += 300; n++;
    }
  });
  return found.sort((x, y) => y.score - x.score).slice(0, max || 3).map(f => ({ source: f.source, part: f.part, page: f.page, text: f.text, place: f.place }));
}
/* 판정 보조. 돌려주는 것은 세 종류이고 화면에서 서로 다르게 표시한다.
 *  written  = AI가 시나리오를 읽고 만든 정리본의 판정 항목 (원문 그대로가 아니다. 마스터가 고친 항목은 locked)
 *  excerpts = 원문에서 글자 그대로 잘라 온 대목 (파일 이름·쪽 번호와 함께)
 *  ai       = 지금 새로 만든 AI 제안 (b.ai가 참일 때만 AI를 한 번 부른다. 아니면 AI 호출 0번)
 * 진상 전체는 b.ai와 b.full을 모두 켰을 때만 AI에 보낸다. */
function kRoll(b) {
  const rv = getConf('resetVer') || '0', gen = getConf('kbGen') || '0';
  const skill = txt(b.skill, 40), place = txt(b.place, 60), memo = txt(b.text, 1000), level = LEVELS.indexOf(b.level) >= 0 ? b.level : '';
  if (!skill) return { ok: false, error: '기술 이름을 적어 주세요' };
  const kb = kbRead();
  const norm = x => String(x || '').replace(/\s+/g, '');
  const sk = norm(skill), pl = norm(place);
  const bySkill = kb.rolls.filter(r => { const s = norm(r.skill); return s && (s.indexOf(sk) >= 0 || sk.indexOf(s) >= 0); });
  const here = pl ? bySkill.filter(r => { const w = norm(r.where); return w && (w.indexOf(pl) >= 0 || pl.indexOf(w) >= 0); }) : bySkill;
  const otherPlace = !here.length && !!pl && bySkill.length > 0;       // 이 장소의 판정은 없고, 다른 장소의 같은 기술만 있다
  const written = (here.length ? here : bySkill).map(r => Object.assign({ otherPlace, locked: !!r.locked }, pickF(r, ['id'].concat(KB_FIELDS.rolls))));
  const excerpts = ksrcFind(skill, place, 3);
  const wantAi = !!b.ai, full = wantAi && !!b.full;
  let ai = null, related = 0;
  if (wantAi) {
    const rel = kbRelated(kb, [place, memo, skill].join(' '), [place], null, 5000);
    related = rel.length;
    const res = parseJson(claude(
      '너는 TRPG 마스터(게임 마스터)의 진행을 돕는 비공개 조수다. 판정 결과에 따라 플레이어에게 무엇을 줄지 제안하라. ' +
      '규칙: ① 시나리오에 적힌 판정 결과가 있으면 그것을 그대로 따르고 basis를 "scenario"로 하라. 없을 때만 자료와 어긋나지 않는 선에서 제안하고 basis를 "ai"로 하라. ' +
      '다른 장소의 판정이라고 표시된 것은 참고만 하고, 이 장소의 결과로 그대로 옮기지 마라(그때는 basis를 "ai"로 하라). ' +
      '② 자료에 없는 단서나 사실을 새로 만들지 마라. ③ 이야기 진행에 꼭 필요한 단서는 실패해도 다른 길(대가를 치르거나 시간이 더 걸리는 방식)이 있게 alt에 적어라. ' +
      '④ 플레이어에게 읽어 줄 묘사는 flavor에 한두 문장으로 써라. JSON 하나만 출력하라.',
      '## 판정\n기술: ' + skill + '\n결과: ' + (level || '(미지정)') + (place ? '\n장소: ' + place : '') + (memo ? '\n상황: ' + memo : '') + '\n\n' +
      '## 시나리오에 적힌 판정 (마스터 전용 정리본' + (otherPlace ? ', 주의: 아래는 모두 다른 장소의 판정이다' : '') + ')\n' + (written.length ? JSON.stringify(written.map(w => pickF(w, KB_FIELDS.rolls))) : '(정리본에 없음)') + '\n\n' +
      '## 원문에서 찾은 대목 (마스터 전용)\n' + (excerpts.length ? excerpts.map(e => e.text).join('\n---\n') : '(없음)') + '\n\n' +
      '## 관계있는 비공개 자료 (마스터 전용)\n' + (rel.length ? rel.join('\n') : '(없음)') + '\n\n' +
      (full ? '## 사건의 진상 전체 (마스터 전용)\n' + (kb.truth || '(없음)') + '\n\n' : '') +
      '## 방금까지의 대화 (받아쓰기)\n' + (recentTalk(20) || '(없음)') + '\n\n' +
      '## 출력 형식\n{"basis":"scenario 또는 ai","give":"이 결과에서 줄 정보","hold":"아직 주지 말 것 (없으면 빈칸)","flavor":"읽어 줄 묘사 한두 문장","alt":"실패했을 때의 다른 길 (해당 없으면 빈칸)"}', 1200));
    ai = { basis: (res.basis === 'scenario' && !otherPlace) ? 'scenario' : 'ai', give: txt(res.give, 800), hold: txt(res.hold), flavor: txt(res.flavor), alt: txt(res.alt) };
  }
  // sent: 실제로 AI에 보낸 것 (AI를 부르지 않았으면 아무것도 보내지 않았다)
  const sent = { ai: wantAi, full, written: wantAi ? written.length : 0, excerpts: wantAi ? excerpts.length : 0, related };
  const id = klogAdd('roll', getConf('session'), skill + (level ? ' · ' + level : ''), { skill, level, place, text: memo, ai: wantAi, full }, { written: written.length, excerpts: excerpts.length, ai }, { rv, gen });
  if (!id) return staleOut();
  return { ok: true, written, excerpts, ai, level, otherPlace, sent };
}

/* ───────────── 진행 현황판 ───────────── */
/* full이 참일 때만 '사건의 진상 전체'를 AI에 보낸다.
 * 꺼져 있어도 단서 목록과 NPC의 비밀·거짓말은 보낸다 (그것 없이는 현황판을 만들 수 없다). 무엇을 보냈는지는 sent로 돌려줘서 화면에 보여 준다. */
function kBoard(full, scene) {
  const rv = getConf('resetVer') || '0', gen = getConf('kbGen') || '0', sess0 = String(getConf('session') || '1');
  const kb = kbRead(), notes = readNotes() || emptyNotes();
  if (!kb.clues.length && !kb.truth) return { ok: false, error: '먼저 시나리오 자료를 올려서 정리본을 만들어 주세요' };
  const sums = sheet(SH.SUM).getDataRange().getValues().slice(1).slice(-8).map(r => '[세션 ' + r[0] + ' ' + String(r[1]).slice(11, 16) + ']\n' + decS(r[3])).join('\n\n');
  const npcs = kb.npcs.map(n => pickF(n, ['name', 'secret', 'lies'])).filter(n => n.secret || n.lies);
  const basis = { processedId: Number(getConf('processedId') || 0), total: totalLines(), at: now(), session: sess0, scene: txt(scene, 60) };     // AI에 보낸 자료를 읽은 시점 (AI가 답한 시점이 아님)
  const res = parseJson(claude(
    '너는 TRPG 마스터(게임 마스터)만 보는 진행 현황판을 만드는 조수다. 마스터만 아는 시나리오 자료와, 플레이어들이 지금까지 알아낸 공개 기록을 비교하라. ' +
    '공개 기록에 실제로 있는 내용만 "found"로 판단하고 짐작하지 마라. 주어진 자료만으로 판단할 수 없는 것은 적지 마라. 짧게 써라. JSON 하나만 출력하라.',
    (full ? '## 사건의 진상 (마스터 전용)\n' + (kb.truth || '(없음)') + '\n\n' : '') +
    '## 단서 목록 (마스터 전용)\n' + JSON.stringify(kb.clues.map(c => pickF(c, ['id', 'text', 'where', 'how', 'core']))) + '\n\n' +
    '## NPC의 비밀과 거짓말 (마스터 전용)\n' + JSON.stringify(npcs) + '\n\n' +
    '## 공개 기록: 누적 줄거리\n' + (storyText() || '(없음)') + '\n\n' +
    '## 공개 기록: 플레이어 쪽에 정리된 단서\n' + JSON.stringify((notes.clues || []).map(c => pickF(c, ['text', 'kind', 'status']))) + '\n\n' +
    '## 공개 기록: 최근 요약\n' + (sums || '(없음)') + '\n\n' +
    '## 출력 형식\n{"clues":[{"id":"단서 id","status":"found|partial|unfound","note":"공개 기록의 어떤 내용과 맞는지, 또는 무엇이 빠졌는지 (40자 이내)"}],' +
    '"wrong":[{"text":"플레이어가 잘못 짚고 있는 추측","why":"실제와 어떻게 다른지"}],' +
    '"lies":[{"npc":"이름","claim":"공개 기록에 남은 그 NPC의 주장","verdict":"거짓|참|일부만 참|불명","truth":"실제는 (30자 이내)"}],' +
    '"hints":["진행이 막혔을 때 자연스럽게 줄 수 있는 힌트 (최대 3개)"],"next":"지금 마스터가 챙기면 좋은 것 한두 문장"}\n' +
    '단서 목록의 모든 id에 대해 status를 출력하라. wrong과 lies는 공개 기록에 근거가 있는 것만 적어라.', 3500));
  const ids = new Set(kb.clues.map(c => c.id));
  const result = {
    clues: (Array.isArray(res.clues) ? res.clues : []).filter(c => c && ids.has(c.id)).map(c => ({ id: c.id, status: ['found', 'partial', 'unfound'].indexOf(c.status) >= 0 ? c.status : 'unfound', note: txt(c.note, 200) })),
    wrong: (Array.isArray(res.wrong) ? res.wrong : []).slice(0, 8).map(w => ({ text: txt(w && w.text, 300), why: txt(w && w.why, 300) })).filter(w => w.text),
    lies: (Array.isArray(res.lies) ? res.lies : []).slice(0, 15).map(l => ({ npc: txt(l && l.npc, 60), claim: txt(l && l.claim, 300), verdict: txt(l && l.verdict, 20), truth: txt(l && l.truth, 200) })).filter(l => l.claim),
    hints: arr(res.hints, 5, 300), next: txt(res.next, 500),
    basis,
    sent: { truth: !!full, clues: kb.clues.length, npcs: npcs.length }
  };
  // AI가 답하는 사이 회차가 넘어갔으면 지난 회차 기록으로 만든 현황판을 새 회차에 저장하지 않는다
  if (!klogAdd('board', sess0, '현황판', { full: !!full }, result, { rv, gen, sess: sess0 })) return String(getConf('session') || '1') !== sess0 ? { ok: false, stale: true, error: 'AI가 답을 만드는 사이에 다음 회차로 넘어갔어요. 지난 회차 기록으로 만든 현황판이라 저장하지 않았어요. 필요하면 다시 눌러 주세요' } : staleOut();
  return { ok: true, board: result };
}
// 마스터가 직접 "찾음/아직"을 표시 (AI 판단보다 우선해서 보여 준다)
function kClueMark(id, mark) {
  return withLock(20000, () => {
    const kb = kbRead(), c = kb.clues.find(x => x.id === id);
    if (!c) return { ok: false, error: '단서를 찾지 못했어요' };
    c.mark = mark === 'found' || mark === 'unfound' ? mark : '';
    kbWrite(kb);
    return { ok: true };
  });
}

/* ───────────── 다음 회차 시작 카드 (공개 기록만으로 만든다) ───────────── */
function cleanCard(c) {
  c = c || {};
  return { lastScene: txt(c.lastScene, 600), learned: arr(c.learned, 8, 300), plans: arr(c.plans, 6, 300), open: arr(c.open, 6, 300) };
}
function kRecap(session) {
  const rv = getConf('resetVer') || '0';
  session = sessOf(session);
  const sums = sessionSummaries(session, 30000);
  if (!sums.count) return { ok: false, error: '세션 ' + session + '의 요약이 아직 없어요. 먼저 "지금 바로 정리"를 눌러 주세요' };
  // publicAi 안이라 마스터 자료를 읽을 수 없다 → 이 카드에는 진상이 들어갈 수 없다
  const res = publicAi(() => {
    const notes = readNotes() || emptyNotes();
    return parseJson(claude(
      '너는 TRPG 세션 기록 담당이다. 다음 회차를 시작할 때 플레이어들이 읽을 "지난 회차 카드"를 만든다. ' +
      '아래 기록에 있는 내용만 쓰고 지어내지 마라. "하기로 한 일"에는 플레이어들이 실제로 합의했거나 분명히 선언한 계획만 넣어라. ' +
      '한 사람의 추측, 지나가는 말, NPC의 주장은 계획이 아니다. 근거가 분명하지 않으면 그 칸은 비워라. ' +
      '항목마다 끝에, 요약에 붙어 있던 (#번호) 근거 표시를 그대로 옮겨 붙여라. JSON 하나만 출력하라.',
      '## 세션 ' + session + ' 요약\n' + sums.text + '\n\n' +
      '## 아직 풀리지 않은 단서 (플레이어 쪽 정리)\n' + ((notes.clues || []).filter(c => c.status !== '해결').map(c => '- ' + c.text).join('\n') || '(없음)') + '\n\n' +
      '## 출력 형식\n{"lastScene":"마지막 장면 한두 문장 (#번호)","learned":["알아낸 것 (#번호)"] (최대 6개),' +
      '"plans":["하기로 한 일 (#번호)"] (없으면 빈 배열),"open":["아직 갈린 의견이나 남은 의문 (#번호)"] (최대 4개)}', 1500));
  });
  const card = cleanCard(res);
  const draftId = klogAdd('recap', session, '시작 카드', { mode: 'public' }, card, { rv });      // 회의록만 읽었으니 초기화번호만 건다
  if (!draftId) return staleOut('회의록');
  return { ok: true, card, session, draftId, rv };
}
/* 공개: 서버가 정한 칸(cleanCard)만 저장한다. 화면이 보낸 객체나 AI 답을 통째로 저장하지 않는다.
 * rv·draftId는 초안을 만들 때 받은 값이다. 서버가 "그 초안이 지금 회의록에서 만든 것인지"를 확인하고,
 * 초안을 만든 뒤 회의록을 지웠으면(다른 탭에서 지운 것 포함) 공개하지 않는다. */
function kRecapPublish(card, rv, draftId) {
  const c = cleanCard(card);
  if (!c.lastScene && !c.learned.length && !c.plans.length) return { ok: false, error: '카드 내용이 비어 있어요' };
  return withLock(20000, () => {
    const d = draftCheck('recap', rv, draftId);
    if (d.error) return d;
    setJson('recap', Object.assign({ session: d.log.session, at: now() }, c));
    bump('sumVer');
    return { ok: true, session: d.log.session };
  });
}
// 초안 확인 (잠금 안에서 부른다): 초기화번호가 지금과 같고, 그 초안이 지금 기록에 남아 있어야 한다
function draftCheck(kind, rv, draftId) {
  const stale = { ok: false, stale: true, error: '이 초안은 지금 회의록에서 만든 것이 아니에요 (초안을 만든 뒤 회의록을 지웠거나 오래된 초안이에요). 새로 만들어 주세요' };
  if (String(rv == null ? '' : rv) !== (getConf('resetVer') || '0')) return stale;
  const log = klogRows().find(l => l.id === String(draftId || '') && l.kind === kind);
  return log ? { log } : stale;
}

/* ───────────── 세션 통계 (AI 없이 계산) ───────────── */
function numOf(v) { const m = /-?\d+/.exec(String(v == null ? '' : v)); return m ? Number(m[0]) : null; }
function charDeltas(session) {
  const s = ensureSheet(SH.CSNAP), last = s.getLastRow();
  if (last < 2) return [];
  const by = {}, order = [];
  s.getRange(2, 1, last - 1, 9).getValues().forEach(raw => {
    const r = raw.map(x => (typeof x === 'string' ? dec(x) : x));
    if (String(r[1]) !== String(session) || !r[2]) return;
    const k = String(r[2]);
    if (!by[k]) { by[k] = { tab: k, player: String(r[3]), name: String(r[4]), first: r, last: r }; order.push(k); }
    by[k].last = r; by[k].player = String(r[3]); by[k].name = String(r[4]);
  });
  const pair = (a, b2) => { const x = numOf(a), y = numOf(b2); return x == null || y == null ? null : { from: x, to: y, diff: y - x }; };
  return order.map(k => { const g = by[k]; return { tab: g.tab, player: g.player, name: g.name, hp: pair(g.first[5], g.last[5]), san: pair(g.first[6], g.last[6]), mp: pair(g.first[7], g.last[7]), luck: pair(g.first[8], g.last[8]) }; });
}
function rollRows() {
  keeperOnly('판정 기록');
  const s = ensureSheet(SH.ROLLS), last = s.getLastRow();
  if (last < 2) return [];
  return s.getRange(2, 1, last - 1, 8).getValues().map(r => ({ session: String(r[1]), name: decS(r[2]).trim(), skill: decS(r[3]).trim(), target: numOf(r[4]), value: numOf(r[5]), level: String(r[6]), text: decS(r[7]).trim() }));
}
function rollStats(session) {
  const by = {}, order = [];
  let total = 0;
  rollRows().forEach(r => {
    if (r.session !== String(session)) return;
    total++;
    if (!by[r.name]) { by[r.name] = { name: r.name, n: 0, ok: 0, fail: 0, crit: 0, extreme: 0, hard: 0, fumble: 0, sum: 0, cnt: 0 }; order.push(r.name); }
    const p = by[r.name]; p.n++;
    if (r.level === '대실패') { p.fumble++; p.fail++; } else if (r.level === '실패') p.fail++; else p.ok++;
    if (r.level === '대성공') p.crit++; if (r.level === '극단적 성공') p.extreme++; if (r.level === '어려운 성공') p.hard++;
    if (r.value != null) { p.sum += r.value; p.cnt++; }
  });
  return { total, people: order.map(k => { const p = by[k]; return { name: p.name, n: p.n, ok: p.ok, fail: p.fail, crit: p.crit, extreme: p.extreme, hard: p.hard, fumble: p.fumble, rate: p.n ? Math.round(p.ok / p.n * 100) : 0, avg: p.cnt ? Math.round(p.sum / p.cnt) : null }; }) };
}
function sessionStats(session) {
  session = String(session);
  const keeper = getConf('keeperName') || '';
  const lines = allLineRows().filter(l => l.session === session).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.id - b.id));
  const base = { session, keeper, chars: charDeltas(session), rolls: rollStats(session) };
  if (!lines.length) return Object.assign(base, { empty: true });
  const per = {}, P = n => per[n] || (per[n] = { name: n, lines: 0, chars: 0, questions: 0, replies: 0, longest: 0, longestId: 0 });
  const t0 = tms(lines[0].time), buckets = [], gaps = [];
  let prev = null, para = null, quiet = 0;
  lines.forEach(l => {
    const p = P(l.name), t = tms(l.time), len = String(l.text).length;
    p.lines++; p.chars += len;
    if (/[?？]/.test(l.text)) p.questions++;
    if (prev) {
      const gap = t - tms(prev.time);
      if (gap >= 5 * 60000) { gaps.push({ from: prev.time, to: l.time, min: Math.round(gap / 60000) }); quiet += gap; }
      if (keeper && prev.name === keeper && l.name !== keeper && gap <= 20000) p.replies++;     // 마스터 말을 바로 받아친 횟수
    }
    if (para && para.name === l.name && t - para.last <= 20000) { para.chars += len; para.last = t; }
    else para = { name: l.name, chars: len, last: t, id: l.id };
    if (para.chars > p.longest) { p.longest = para.chars; p.longestId = para.id; }
    const bi = Math.floor((t - t0) / 600000);
    if (bi >= 0 && bi < 200) { const bk = buckets[bi] || (buckets[bi] = {}); bk[l.name] = (bk[l.name] || 0) + len; }
    prev = l;
  });
  for (let i = 0; i < buckets.length; i++) if (!buckets[i]) buckets[i] = {};
  const people = Object.keys(per).map(k => per[k]).sort((a, b) => b.chars - a.chars);
  const total = people.reduce((a, p) => a + p.chars, 0);
  const kChars = keeper && per[keeper] ? per[keeper].chars : 0;
  const plTotal = total - kChars;
  people.forEach(p => { p.keeper = !!keeper && p.name === keeper; p.share = p.keeper ? null : (plTotal ? Math.round(p.chars / plTotal * 1000) / 10 : 0); });
  const span = tms(lines[lines.length - 1].time) - t0;
  const idle = sheet(SH.SUM).getDataRange().getValues().slice(1)
    .filter(r => String(r[0]) === session && /잡담 위주/.test(decS(r[3]))).map(r => ({ from: String(r[1]), to: String(r[2]) }));
  return Object.assign(base, {
    from: lines[0].time, to: lines[lines.length - 1].time, lines: lines.length,
    minutes: Math.round(span / 60000), activeMinutes: Math.round((span - quiet) / 60000),
    total, keeperShare: total ? Math.round(kChars / total * 1000) / 10 : 0, people,
    buckets: { start: lines[0].time, step: 10, data: buckets }, gaps, idle
  });
}
function statsText(st) {
  if (st.empty) return '(대화 없음)';
  return '전체 ' + st.lines + '줄, ' + st.minutes + '분 (쉬는 시간 뺀 ' + st.activeMinutes + '분). 마스터(' + (st.keeper || '미지정') + ') 발언 비율 ' + st.keeperShare + '%.\n' +
    '플레이어별 발언 비중(글자 수 기준): ' + st.people.filter(p => !p.keeper).map(p => p.name + ' ' + p.share + '% (' + p.lines + '줄)').join(', ') + '\n' +
    '5분 넘게 조용했던 구간: ' + (st.gaps.map(g => g.from.slice(11, 16) + '~' + g.to.slice(11, 16)).join(', ') || '없음') + '\n' +
    '잡담 위주로 요약된 구간: ' + (st.idle.map(g => g.from.slice(11, 16) + '~' + g.to.slice(11, 16)).join(', ') || '없음');
}

/* ───────────── 코코포리아 판정 로그 ─────────────
 * 화면(브라우저)이 로그 HTML에서 1D100 판정만 골라 보내 준다. 로그에는 시각이 없어서,
 * "예전에 올린 것 다음부터가 이번 세션"이라고 본다 (mode auto). 로그 앞부분이 예전과 다르면 화면이 어떻게 할지 묻는다. */
function kRollsSave(b) {
  const session = /^\d{1,5}$/.test(String(b.session || '')) ? String(b.session) : (getConf('session') || '1');
  const mode = ['auto', 'append', 'replace'].indexOf(b.mode) >= 0 ? b.mode : 'auto';
  const rolls = (Array.isArray(b.rolls) ? b.rolls : []).slice(0, 5000).map(r => ({
    name: txt(r && r.name, 60), skill: txt(r && r.skill, 60), target: numOf(r && r.target), value: numOf(r && r.value),
    level: LEVELS.indexOf(r && r.level) >= 0 ? r.level : '', text: txt(r && r.text, 300)
  })).filter(r => r.name && r.level);
  if (!rolls.length) return { ok: false, error: '로그에서 1D100 판정을 찾지 못했어요' };
  return withLock(30000, () => {
    const s = ensureSheet(SH.ROLLS), old = rollRows();
    let add = rolls;
    if (mode === 'replace') { if (s.getLastRow() > 1) s.deleteRows(2, s.getLastRow() - 1); }
    else if (mode === 'auto') {
      const same = old.length <= rolls.length && old.every((o, i) => o.name === rolls[i].name && o.text === rolls[i].text);
      if (!same) return { ok: false, mismatch: true, stored: old.length, found: rolls.length, error: '이 로그의 앞부분이 예전에 올린 판정 기록과 달라요 (코코포리아 로그를 지웠거나 다른 방 로그일 수 있어요)' };
      add = rolls.slice(old.length);
    }
    const start = mode === 'replace' ? 0 : old.length;
    if (add.length) {
      const rows = add.map((r, i) => [String(start + i + 1), session, enc(r.name), enc(r.skill), r.target == null ? '' : enc(String(r.target)), r.value == null ? '' : enc(String(r.value)), r.level, enc(r.text)]);
      s.getRange(s.getLastRow() + 1, 1, rows.length, 8).setNumberFormat('@').setValues(rows);
    }
    return { ok: true, added: add.length, total: start + add.length, session };
  });
}

/* ───────────── 시상식 ─────────────
 * 두 단계로 나뉜다. 두 단계의 AI 호출은 서로 다른 호출이고, 진상은 둘째 호출에만 들어간다.
 *  ① kAwards        : 공개 기록(세션 요약·캐릭터 이름)만 읽어 후보를 만든다. publicAi 안에서 돌아서 마스터 자료를 읽으면 오류가 난다.
 *                      → 공개될 수 있는 글(상 이름·받는 사람·설명)은 진상을 모르는 AI가 쓴다. 후보마다 바뀌지 않는 id를 붙인다.
 *  ② kAwardsCompare : 마스터가 누를 때만. 이미 만든 후보와 진상을 보내서 후보별 '마스터 메모'만 받는다.
 *                      서버는 답에서 notes(후보 id → 메모)만 꺼내 따로 저장한다. 답에 다른 칸이 있어도 버리므로
 *                      후보의 상 이름·받는 사람·설명은 바뀌지 않는다. 실패해도 ①의 후보는 그대로 남고 ②만 다시 할 수 있다. */
// 글 속의 근거 발언 번호: (#12), (#12, #15), (#12, 15)
function evIds(text) {
  const out = []; const re = /#(\d+)((?:\s*[,，·]\s*#?\d+)*)/g; let m;
  while ((m = re.exec(String(text || '')))) { out.push(Number(m[1])); (m[2].match(/\d+/g) || []).forEach(x => out.push(Number(x))); }
  return Array.from(new Set(out));
}
// 번호가 지금 회의록에 실제로 있고, 고른 세션의 발언인지 확인한다.  { ok:[...], none:[없는 번호], other:[다른 회차 번호] }
function evCheck(ids, session, rows) {
  const r = { ok: [], none: [], other: [] };
  ids.forEach(n => {
    const l = n > 0 ? rows[n - 1] : null;
    if (!l || l.id !== n) r.none.push(n); else if (l.session !== String(session)) r.other.push(n); else r.ok.push(n);
  });
  return r;
}
/* 시상식을 골고루 (.48): 상을 받을 플레이어 = 연결된 캐릭터의 플레이어 (마스터 빼고) */
function awardPlayers() {
  const keeper = String(getConf('keeperName') || '').trim();
  try { return Array.from(new Set(sheet(SH.CHAR).getDataRange().getValues().slice(1).map(r => decS(r[1]).trim()).filter(x => x && x !== keeper))); } catch (e) { return []; }
}
/* 후보를 플레이어별로 한 바퀴씩 돌아가며 늘어놓는다 (한 사람이 앞자리를 다 차지하지 않게). 한 사람당 최대 per개, 전체 max개 */
function awardsBalance(list, players, per, max) {
  const key = h => { const p = String(h.player || '').trim(); const hit = (players || []).find(x => x === p || (p && (p.indexOf(x) >= 0 || x.indexOf(p) >= 0))); return hit || p || '?'; };
  const groups = new Map(); (players || []).forEach(p => groups.set(p, []));
  list.forEach(h => { const k = key(h); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(h); });
  const out = [];
  for (let round = 0; round < per && out.length < max; round++)
    groups.forEach(g => { if (g[round] && out.length < max) out.push(g[round]); });
  const missing = (players || []).filter(p => !(groups.get(p) || []).length);
  return { list: out, missing };
}
function kAwards(session) {
  const rv = getConf('resetVer') || '0';
  session = sessOf(session);
  const players = awardPlayers();
  const res = publicAi(() => {
    const sums = sessionSummaries(session, 40000);
    if (!sums.count) return null;
    return parseJson(claude(
      '너는 TRPG 세션이 끝난 뒤 여는 "시상식"의 후보를 뽑는 조수다. 세션 요약을 읽고 플레이어의 활약 장면을 찾아라. ' +
      '규칙: ① 요약에 실제로 있는 일만 쓰고, text 끝에 근거 발언 번호 (#번호)를 반드시 붙여라. 근거가 없으면 후보에서 빼라. ' +
      '② 말을 많이 한 사람이 유리하지 않게, 결정적인 한마디나 행동을 찾아라. 상은 플레이어들이 골고루 받아야 한다: ' +
      '"상을 받을 플레이어" 모두에게 한 개 이상씩, 한 사람에게 두 개 넘게 주지 마라. 조용했던 플레이어도 요약에서 그 사람의 장면을 꼭 찾아 봐라 (작은 기여도 좋다). 없으면 지어내지 마라. ' +
      '③ title과 text는 플레이어 모두에게 공개된다. 요약에 없는 일을 짐작해서 쓰지 마라. ' +
      '④ 놀리거나 깎아내리는 상은 만들지 마라. JSON 하나만 출력하라.',
      '## 플레이어 = 캐릭터\n' + (charsText() || '(연결된 캐릭터 없음: 요약에 나온 이름을 그대로 써라)') + '\n\n' +
      (players.length ? '## 상을 받을 플레이어 (모두 한 개 이상, 한 사람 최대 두 개)\n' + players.join(', ') + '\n\n' : '') +
      '## 세션 ' + session + ' 요약\n' + sums.text + '\n\n' +
      '## 출력 형식\n{"highlights":[{"category":"핵심 단서 발견|결정적 추리|위기를 넘긴 행동|정보를 끌어낸 대화|명장면","player":"플레이어 이름","character":"캐릭터 이름",' +
      '"title":"상 이름 (재치 있게, 14자 이내)","text":"무슨 일이 있었는지 한두 문장 (#번호)"}]} (최대 10개, player는 위 이름 그대로)', 2500));
  });
  if (!res) return { ok: false, error: '세션 ' + session + '의 요약이 아직 없어요' };
  // 근거 번호 검증: "#숫자가 있다"가 아니라, 그 번호의 발언이 지금 회의록에 실제로 있고 이 세션에 속해야 인정한다.
  // 없는 번호나 다른 회차 번호가 하나라도 섞인 후보, 근거가 하나도 없는 후보는 뺀다. 뺀 이유는 dropped로 알려 준다. 통과한 번호는 ev에 저장한다.
  const lineRows = allLineRows(), highlights = [], dropped = [];
  (Array.isArray(res.highlights) ? res.highlights : []).slice(0, 12).forEach(h => {
    const o = { id: 'a' + Utilities.getUuid().replace(/-/g, '').slice(0, 8),
      category: txt(h && h.category, 30), player: txt(h && h.player, 40), character: txt(h && h.character, 40), title: txt(h && h.title, 40), text: txt(h && h.text, 400) };
    if (!o.text) return;
    const ids = evIds(o.text).slice(0, 12), chk = evCheck(ids, session, lineRows), name = o.title || o.player || '(이름 없음)';
    if (!ids.length) { dropped.push({ title: name, why: '근거 발언 번호가 없어요' }); return; }
    if (chk.none.length || chk.other.length) {
      dropped.push({ title: name, why: (chk.none.length ? '회의록에 없는 번호 ' + chk.none.map(n => '#' + n).join(' ') : '') + (chk.none.length && chk.other.length ? ' · ' : '') + (chk.other.length ? '다른 회차의 번호 ' + chk.other.map(n => '#' + n).join(' ') : '') });
      return;
    }
    o.ev = chk.ok;
    highlights.push(o);
  });
  const bal = awardsBalance(highlights, players, 2, 10);          // 플레이어마다 한 바퀴씩 돌아가며, 한 사람 최대 2개
  const draftId = klogAdd('awards', session, '시상식 후보', { mode: 'public' }, { highlights: bal.list, dropped, missing: bal.missing }, { rv });
  if (!draftId) return staleOut('회의록');
  return { ok: true, draftId, highlights: bal.list, dropped, missing: bal.missing, session, rv };
}
function kAwardsCompare(draftId) {
  const rv = getConf('resetVer') || '0', gen = getConf('kbGen') || '0';
  const d = klogRows().find(l => l.id === String(draftId || '') && l.kind === 'awards');
  if (!d) return { ok: false, stale: true, error: '견줄 후보를 찾지 못했어요 (회의록을 지웠거나 오래된 후보예요). 후보를 다시 받아 주세요' };
  if (!d.input || d.input.mode !== 'public') return { ok: false, error: '예전 방식으로 만든 후보라서 견줄 수 없어요. 후보를 다시 받아 주세요' };
  const cands = ((d.result && d.result.highlights) || []).map(h => pickF(h, ['id', 'player', 'character', 'title', 'text']));
  if (!cands.length) return { ok: false, error: '견줄 후보가 없어요' };
  const kb = kbRead();
  if (!kb.truth && !kb.clues.length) return { ok: false, error: '견줄 시나리오 자료가 없어요. 먼저 시나리오 자료를 올려 주세요' };
  const res = parseJson(claude(
    '너는 TRPG 마스터(게임 마스터)만 보는 메모를 쓰는 조수다. 이미 정해진 시상식 후보 하나하나를 마스터 전용 시나리오 자료와 견줘서, ' +
    '그 장면이 실제 진상에 얼마나 다가갔는지(맞았는지, 일부만 맞았는지, 헛짚었는지)를 마스터만 보는 메모로 써라. ' +
    '후보의 상 이름·받는 사람·설명은 이미 확정됐고 바꿀 수 없다. 메모만 출력하라. JSON 하나만 출력하라.',
    '## 시상식 후보 (확정, 바꿀 수 없음)\n' + JSON.stringify(cands) + '\n\n' +
    '## 사건의 진상 (마스터 전용)\n' + (kb.truth || '(없음)') + '\n\n' +
    '## 핵심 단서 (마스터 전용)\n' + JSON.stringify(kb.clues.filter(c => c.core).map(c => pickF(c, ['text', 'where']))) + '\n\n' +
    '## 출력 형식\n{"notes":[{"id":"후보 id","kNote":"마스터만 보는 메모 (120자 이내, 견줄 내용이 없으면 빈칸)"}]}', 1500));
  const ids = new Set(cands.map(c => c.id)), notes = {};
  (Array.isArray(res.notes) ? res.notes : []).forEach(n => { if (n && ids.has(String(n.id)) && txt(n.kNote, 400)) notes[String(n.id)] = txt(n.kNote, 400); });   // notes 말고는 아무것도 쓰지 않는다
  if (!klogAdd('awardsNote', d.session, '시상식 마스터 메모', { draftId: d.id }, { notes }, { rv, gen })) return staleOut();
  return { ok: true, draftId: d.id, notes };
}
/* 공개: 항목마다 상 이름·받는 사람·설명 세 칸만 저장한다 (마스터 메모는 받지도 저장하지도 않는다).
 * AI 후보에서 고른 항목(id가 있는 항목)이 하나라도 있으면, 그 후보 묶음(draftId)이 지금 회의록에서 '공개 기록만으로' 만든 것인지 서버가 확인한다.
 * rv는 화면이 후보·통계를 받았을 때의 초기화번호다. 그 뒤에 회의록을 지웠으면 공개하지 않는다. */
function kAwardsPublish(session, items, rv, draftId) {
  const src = (Array.isArray(items) ? items : []).slice(0, 12);
  const list = src.map(x => ({ title: txt(x && x.title, 40), winner: txt(x && x.winner, 60), text: txt(x && x.text, 400) })).filter(x => x.title && x.winner);
  if (!list.length) return { ok: false, error: '공개할 항목을 하나 이상 골라 주세요' };
  const aiIds = src.map(x => String((x && x.id) || '')).filter(Boolean);
  return withLock(20000, () => {
    const stale = { ok: false, stale: true, error: '이 후보·통계는 지금 회의록에서 만든 것이 아니에요 (그 뒤에 회의록을 지웠어요). 다시 불러온 뒤 공개해 주세요' };
    if (String(rv == null ? '' : rv) !== (getConf('resetVer') || '0')) return stale;
    let sess = /^\d{1,5}$/.test(String(session || '')) ? String(session) : (getConf('session') || '1');
    if (aiIds.length) {
      const d = draftCheck('awards', rv, draftId);
      if (d.error) return d;
      if (!d.log.input || d.log.input.mode !== 'public') return { ok: false, error: '예전 방식(진상을 함께 보낸 AI 호출)으로 만든 후보는 공개할 수 없어요. "AI 활약 장면 후보 받기"로 다시 받아 주세요' };
      const have = new Set(((d.log.result && d.log.result.highlights) || []).map(h => h.id));
      if (aiIds.some(id => !have.has(id))) return { ok: false, error: '고른 항목이 이 후보 묶음에 없어요. 화면을 새로 고친 뒤 다시 골라 주세요' };
      sess = d.log.session;
      const rows = allLineRows();          // 후보에 저장된 근거 번호가 지금도 이 세션의 발언인지 다시 확인한다
      const badEv = ((d.log.result && d.log.result.highlights) || []).filter(h => aiIds.indexOf(h.id) >= 0).filter(h => !Array.isArray(h.ev) || !h.ev.length || evCheck(h.ev, sess, rows).ok.length !== h.ev.length);
      if (badEv.length) return { ok: false, error: '근거 발언을 확인할 수 없는 후보가 있어요 (' + badEv.map(h => h.title || h.id).join(', ') + '). 후보를 다시 받아 주세요' };
    }
    setJson('awards', { session: sess, at: now(), items: list });
    bump('sumVer');
    return { ok: true, count: list.length };
  });
}
