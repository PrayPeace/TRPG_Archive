/* TRPG Archive 엔진 · NPC·장소·단서 정리(AI) · 정정 요청
 * 엔진은 Code.gs(키·설정·공통) + engine/e01~e13 파일로 나뉘어 있다 (12-02, 예전 Code.gs 한 파일을 나눈 것).
 * 앱 스크립트에서는 모든 파일이 같은 전역 공간을 쓰고 Code.gs → e01 → … → e13 순서로 읽힌다. 순서를 바꾸지 말 것. */
/* ───────────── NPC·장소·단서 정리: 요약과 따로 (대기열) ─────────────
 * 요약은 짧고 빨리 끝나게 하고, 정리는 이 대기열에서 자기 속도로 처리한다.
 * 정리가 길어지거나 실패해도 요약은 밀리지 않는다. 대기열 한 건 = {k,s,f,t}(대화 구간 정리) 또는 {r:1,sec,id}(마스터가 "AI에게 다시 맡기기"한 항목). */
function taskSame(a, b) { return (!!b.k && a.k === b.k) || (!!b.r && !!a.r && a.sec === b.sec && a.id === b.id) || (!!b.pc && !!a.pc && a.player === b.player); }
function notesQ() { const q = confJson('notesQ', []); return Array.isArray(q) ? q : []; }
function notesQSet(q) { setJson('notesQ', q.length ? q : null); }
// 잠금 안에서 부른다
function queueNotes(task) {
  const q = notesQ();
  if (!q.some(x => taskSame(x, task))) q.push(task);
  if (q.length > NOTES_Q_MAX) notesFailAdd(q.splice(0, q.length - NOTES_Q_MAX), '대기가 너무 많이 밀림');   // 버리지 않고 실패 목록에 보관
  notesQSet(q);
}
/* 정리 실패 목록: 4번 실패했거나 대기가 넘쳐 빠진 정리 작업. 마스터가 '다시 정리'로 대기열에 되돌린다 (잠금 안에서 부른다) */
const NOTES_FAIL_MAX = 400;             // 설정 칸 하나(5만 자)에 들어가는 만큼
function notesFail() { return confJson('notesFail', []); }
function notesFailAdd(tasks, why) {
  const f = notesFail();
  tasks.forEach(t => { if (!f.some(x => taskSame(x, t))) f.push(Object.assign({}, t, { fails: 0, why: String(why || '').slice(0, 80), at: Date.now() })); });
  if (f.length > NOTES_FAIL_MAX) serverErr('정리 실패 목록', '실패 목록이 ' + f.length + '건이라 오래된 ' + (f.length - NOTES_FAIL_MAX) + '건을 뺐어요');
  setConf('notesFail', f.length ? JSON.stringify(f.slice(-NOTES_FAIL_MAX)) : '');
}
/* 실패 목록을 대기열로 되돌린다. 대기열 빈자리만큼만 옮기고, 못 옮긴 건 실패 목록에 그대로 남긴다 (대기열에 이미 있는 건은 옮긴 것으로 친다).
 * 몇 번을 눌러도 대기열+실패 목록의 작업 집합은 그대로다. */
function notesRetry() {
  return withLock(20000, () => {
    const f = notesFail(); if (!f.length) return { ok: true, n: 0, moved: 0, left: 0, message: '다시 정리할 실패 건이 없어요' };
    const q = notesQ(), keep = [];
    let moved = 0;
    f.forEach(t => {
      const c = Object.assign({}, t); delete c.why; delete c.at; c.fails = 0;
      if (q.some(x => taskSame(x, c))) { moved++; return; }
      if (q.length < NOTES_Q_MAX) { q.push(c); moved++; return; }
      keep.push(t);
    });
    notesQSet(q); setConf('notesFail', keep.length ? JSON.stringify(keep) : '');
    const msg = moved ? '실패했던 정리 ' + moved + '건을 다시 대기열에 넣었어요' + (keep.length ? '. 대기열이 꽉 차서 ' + keep.length + '건은 실패 목록에 남겼어요 (대기가 줄면 다시 눌러 주세요)' : '. 다음 요약 때(또는 지금 요약) 처리돼요')
                      : '대기열이 꽉 차서 옮기지 못했어요. 실패 ' + keep.length + '건은 그대로 남아 있어요 (대기가 줄면 다시 눌러 주세요)';
    return { ok: true, n: moved, moved, left: keep.length, message: msg };
  });
}
function notesCall(sys2, user2, maxTok, model) {
  const system =
    '너는 한국어 TRPG(' + R().name + ') 세션의 기록 담당이다. 음성 받아쓰기라서 단어가 잘못 적혀 있을 수 있다. ' +
    '용어집·캐릭터 이름·앞뒤 맥락으로 잘못 들린 고유명사를 바로잡아라. 없는 일을 지어내지 마라. ' + rl(FACT_RULES) + keeperRules() +
    '정정 메모는 사람이 바로잡아 준 사실이니 반드시 따르라. ' + sys2 + ' 반드시 JSON 하나만 출력하라.';
  return parseJson(claude(system, user2, maxTok, model));
}
function notesCommon() {
  return '## 용어집\n' + getConf('glossary') + '\n\n## 플레이어 = 캐릭터\n' + (charsText() || '(아직 없음)') + '\n\n## 정정 메모 (반드시 따를 것)\n' + correctionsText() + '\n\n';
}
const LINE_FMT = l => '#' + l.id + ' [' + String(l.time).slice(11) + '] ' + l.name + ': ' + l.text;
// 뜻이 없는 짧은 추임새 줄 (받아쓰기에 많이 섞인다). AI에 보내지 않는다 (기록에는 그대로 남는다).
const FILLER = /^(음+|어+|아+|오+|에+|네+|예+|응+|엉+|흠+|헐+|와+|우와|ㅋ+|ㅎ+|하+|허+|으+|그+|저+|넹|넵|웅|오케이|ok|okay|yes|no)$/i;
function isFiller(t) { const x = String(t || '').replace(/[\s.,!?~…·'"()\-]/g, ''); return x.length <= 1 || FILLER.test(x); }
// AI에 보낼 대화 글: 추임새 줄을 빼고, 시각은 [HH:MM] 줄로 분이 바뀔 때만 적는다 (줄마다 시각을 붙이면 글자 수가 크게 는다)
function aiLines(rows, keepAll) {
  let lastT = '', out = [];
  rows.forEach(l => {
    if (!keepAll && isFiller(l.text)) return;
    const t = String(l.time).slice(11, 16);
    if (t && t !== lastT) { out.push('[' + t + ']'); lastT = t; }
    out.push('#' + l.id + ' ' + l.name + ': ' + String(l.text).trim());
  });
  return out.join('\n');
}
// 대화 구간에서 NPC·장소·단서·핸드아웃을 뽑는다
function extractNotes(g, sess) {
  const transcriptText = aiLines(g);
  if (!transcriptText.replace(/\[\d\d:\d\d\]/g, '').trim()) return { notes: {} };
  // 캐시를 위해 바뀌지 않는 부분(용어집·캐릭터·정정 메모·출력 형식)을 앞에, 매번 바뀌는 부분(현재 정리·대화)을 뒤에 둔다
  return publicAi(() => notesCall('이 대화에서 장소·NPC·' + R().pc + '·단서·핸드아웃만 정리한다.', [
    notesCommon() + '## 출력 형식 (아래 "대화"를 정리한다)\n{"notes":{"places":[],"npcs":[],"pcs":[],"clues":[],"handouts":[]}}\n' + rl(NOTES_RULE) +
    '\n이야기 진행이 없거나 정리할 것이 없으면 {"notes":{}}로 답하라.\n\n',
    '## 현재 정리(notes) (이름이 나온 항목만 자세히, 나머지는 이름표만. 이름표 항목을 고치려면 id를 그대로 쓰고 바뀐 칸을 모두 적어라)\n' + notesForAiLite(readNotes() || emptyNotes(), transcriptText) + '\n\n' +
    '## 대화 (세션 ' + sess + ', 각 줄 앞 #번호는 발언 번호)\n' + transcriptText + '\n\n위 출력 형식대로 JSON 하나만 출력하라.'], 5000, MODEL_LIGHT));
}
// 마스터가 "AI에게 다시 맡기기"한 항목 하나를, 그 이름이 나온 대화 전체를 다시 읽고 새로 정리한다
function refineItem(sec, id) {
  const n = readNotes() || emptyNotes();
  const it = (n[sec] || []).find(x => x.id === id);
  if (!it) return { skip: '항목이 이미 지워졌어요' };
  if (sec === 'pcs') return buildPc(it.player || it.name, it.name);
  const nm = String(it.name || it.title || '').trim();
  const s = sheet(SH.LINES), last = s.getLastRow();
  if (last < 2) return { skip: '대화 기록이 없어요' };
  const from = Math.max(2, last - 3000 + 1);
  const all = rowsToLines(s.getRange(from, 1, last - from + 1, 6).getValues());
  const byText = nm.length >= 2 ? all.filter(l => String(l.text).indexOf(nm) >= 0) : [];
  const srcSet = new Set((it.src || []).map(String));
  const bySrc = all.filter(l => l.uid && srcSet.has(String(l.uid)));
  const seen = new Set(), picked = [];
  byText.slice(-60).concat(bySrc).forEach(l => { if (!seen.has(l.id)) { seen.add(l.id); picked.push(l); } });
  picked.sort((a, b) => a.id - b.id);
  if (!picked.length) return { skip: '대화에서 "' + nm + '"이(가) 나온 줄을 찾지 못했어요' };
  // 앞뒤 맥락: 선택한 줄 바로 다음 줄을 하나씩 붙인다 (마스터 묘사가 이어지는 경우가 많다)
  const byId = {}; all.forEach(l => { byId[l.id] = l; });
  picked.slice().forEach(l => { const nx = byId[l.id + 1]; if (nx && !seen.has(nx.id)) { seen.add(nx.id); picked.push(nx); } });
  picked.sort((a, b) => a.id - b.id);
  const lines = picked.slice(-90);
  const idMap = {}; lines.forEach(l => { idMap[l.id] = l.uid || ('id:' + l.id); });
  const cur = notesForAi({ [sec]: [it], deleted: n.deleted });
  const res = publicAi(() => notesCall('아래 항목 하나를 대화 전체를 근거로 다시 정리한다. 마스터가 이 항목을 AI에게 다시 맡겼다.',
    notesCommon() + '## 지금 저장된 항목 (' + sec + ')\n' + JSON.stringify(it && (function(o){ const y = Object.assign({}, o); delete y.img; delete y.editedAt; delete y.src; return y; })(it)) + '\n\n' +
    '## 이 항목과 관련된 대화 (각 줄 앞 #번호는 발언 번호, [시:분]은 시각)\n' + aiLines(lines) + '\n\n' +
    '## 출력 형식\n{"notes":{"' + sec + '":[{"id":"' + id + '", ...이 항목의 칸들}]}}\n' + rl(NOTES_RULE) +
    '\n이 항목 하나만 출력하라. id는 그대로 두고, 대화에서 확인되는 내용으로 칸을 새로 채워라. 대화에 없는 내용은 기존 칸을 지우지 말고 그대로 두어라.' + (sec === 'places' ? ' 이번에는 found_add를 쓰지 말고 found 전체를 새로 써라.' : ''), 3000, MODEL_LIGHT));
  const out = res && res.notes && Array.isArray(res.notes[sec]) ? res.notes[sec].filter(x => x && typeof x === 'object') : [];
  const mine = out.filter(x => String(x.id || '') === id)[0] || out[0];
  if (!mine) return { skip: 'AI가 새로 정리할 내용을 찾지 못했어요' };
  mine.id = id;
  const o = {}; o[sec] = [srcToUids({ [sec]: [mine] }, idMap)[sec][0]];
  return { notes: o };
}
// 탐사자 한 명의 특징을 그 플레이어 본인의 발언으로 (NPC 카드처럼) 만든다. 이미 카드가 있으면 거기에 합쳐 다시 쓴다.
function buildPc(player, cardName) {
  const nm = pcPlayerOf(player);
  if (!nm) return { skip: '플레이어 이름이 없어요' };
  if (nm === String(getConf('keeperName') || '').trim()) return { skip: '마스터는 플레이어 캐릭터(' + R().pc + ')가 아니라서 특징을 만들지 않아요' };
  const s = sheet(SH.LINES), last = s.getLastRow();
  if (last < 2) return { skip: '대화 기록이 없어요' };
  const from = Math.max(2, last - 3000 + 1);
  const all = rowsToLines(s.getRange(from, 1, last - from + 1, 6).getValues());
  const mine = all.filter(l => l.name === nm && String(l.text).trim().length >= 4);
  if (mine.length < 3) return { skip: all.some(l => l.name === nm) ? '"' + nm + '"님의 발언이 아직 너무 적어요 (' + mine.length + '줄)' : '"' + nm + '"(이)라는 이름으로 말한 기록이 없어요. 카드의 플레이어 칸에 이 캐릭터를 하는 사람의 접속 이름을 적어 주세요 (캐릭터시트를 연결하면 자동으로 찾아요)' };
  const byId = {}; all.forEach(l => { byId[l.id] = l; });
  const pick = mine.slice(-90), seen = new Set(pick.map(l => l.id)), lines = pick.slice();
  pick.forEach(l => { const pv = byId[l.id - 1]; if (pv && pv.name !== nm && !seen.has(pv.id)) { seen.add(pv.id); lines.push(pv); } });   // 바로 앞 줄(마스터의 물음 등)은 맥락으로만
  lines.sort((a, b) => a.id - b.id);
  const n = readNotes() || emptyNotes();
  const cn = pcNameOf(nm), want = String(cardName || '').trim();
  const ex = (n.pcs || []).find(x => want && String(x.name || '').trim() === want) || (n.pcs || []).find(x => String(x.player || '').trim() === nm || String(x.name || '').trim() === nm || (cn && String(x.name || '').trim() === cn));
  const idMap = {}; lines.forEach(l => { idMap[l.id] = l.uid || ('id:' + l.id); });
  const exJson = ex ? JSON.stringify((function (o) { const y = Object.assign({}, o); delete y.img; delete y.editedAt; delete y.src; return y; })(ex)) : '(아직 없음)';
  const res = publicAi(() => notesCall(rl('탐사자 한 명의 특징을 그 플레이어의 발언으로 정리한다.'),
    notesCommon() + '## 정리할 플레이어\n' + nm + (cn ? ' (캐릭터: ' + cn + ')' : '') + '\n\n## 지금 저장된 이 ' + R().pc + ' 항목\n' + exJson + '\n\n' +
    '## 대화 (' + nm + '님의 발언과, 이해를 돕는 바로 앞 줄. 각 줄 앞 #번호는 발언 번호)\n' + aiLines(lines) + '\n\n' +
    '## 출력 형식\n{"notes":{"pcs":[{"id":"' + (ex ? ex.id : '') + '","name":"캐릭터 이름","player":"' + nm + '","traits":"","said":"","relation":"","src":[]}]}}\n' + rl(NOTES_RULE) +
    '\n이 ' + R().pc + ' 항목 하나만 출력하라. ' + (ex ? 'id는 그대로 두고, 기존 특징과 새로 드러난 특징을 합쳐 전체를 다시 써라. 직접 적어 둔 내용은 지우지 마라.' : 'id는 비워라.') + ' ' + nm + '님 본인의 말에서 드러난 것만 쓰고, 대화에 없는 성격은 지어내지 마라.', 2500));
  const out = res && res.notes && Array.isArray(res.notes.pcs) ? res.notes.pcs.filter(x => x && typeof x === 'object') : [];
  const mineItem = out[0];
  if (!mineItem || !(mineItem.traits || mineItem.said || mineItem.relation)) return { skip: 'AI가 정리할 만한 특징을 찾지 못했어요' };
  mineItem.player = nm; mineItem.id = ex ? ex.id : '';
  mineItem.name = (ex && ex.name) || cn || mineItem.name || nm;     // 카드 이름은 바꾸지 않는다 (캐릭터 이름이 있으면 그것으로)
  return { notes: { pcs: [srcToUids({ pcs: [mineItem] }, idMap).pcs[0]] } };
}
function readLinesWindow(f, t, sess) {
  return readLines(f, t - f).filter(l => String(l.session) === String(sess) && String(l.text).trim());
}
// 대기열을 처리한다 (job은 이 실행이 잡고 있는 작업 표시). 한 건씩: AI(잠금 밖) → 저장(짧은 잠금) → 대기열에서 뺌
function processNotesQueue(job, t0, budget) {
  let done = 0, warn = '';
  while (Date.now() - t0 < budget) {
    const head = withLock(20000, () => jobAlive(job) ? (notesQ()[0] || null) : 'stale');
    if (head === 'stale') return { stale: true, done };
    if (!head) break;
    const lbl = head.r ? 'NPC·장소 데이터를 다시 읽는 중' : head.pc ? R().pc + ' 특징 만드는 중' : 'NPC·장소·단서 데이터 업데이트 중';
    setProg(job, lbl, pNotes(done, 0), pNotes(done, 1), '남은 정리 ' + notesQ().length + '건');
    let res = null, err = null;
    try {
      if (head.r) res = refineItem(head.sec, head.id);
      else if (head.pc) res = buildPc(head.player);
      else {
        const g = readLinesWindow(head.f, head.t, head.s).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.id - b.id));
        if (!g.length) res = { skip: '' };
        else {
          const idMap = {}; g.forEach(l => { idMap[l.id] = l.uid || ('id:' + job.rv + ':' + l.id); });
          const r = extractNotes(g, head.s);
          res = { notes: r && r.notes ? srcToUids(r.notes, idMap) : null };
        }
      }
    } catch (e) { err = e; }
    const outcome = withLock(30000, () => {
      if (!jobAlive(job)) return 'stale';
      const q = notesQ();
      const i = q.findIndex(x => taskSame(x, head));
      if (i < 0) return 'gone';
      let e2 = err;
      if (!e2) { try { if (res.notes) mergeWriteNotes(res.notes); } catch (x) { e2 = x; } }     // 저장이 실패해도 요약은 이미 끝났다. 이 건만 실패로 세고 다시 시도
      if (!e2) {
        q.splice(i, 1); notesQSet(q);
        return res.skip ? 'skip:' + res.skip : 'ok';
      }
      const t = q[i]; t.fails = (t.fails || 0) + 1;
      const cut = e2 && (e2.kind === 'truncated' || e2.kind === 'parse');
      if (head.k && cut && head.t - head.f > 1) {           // 답이 길어 끊김: 구간을 반으로 나눠 두 건으로
        const mid = head.f + Math.floor((head.t - head.f) / 2);
        q.splice(i, 1, { k: head.k + 'a', s: head.s, f: head.f, t: mid }, { k: head.k + 'b', s: head.s, f: mid, t: head.t });
        notesQSet(q); return 'split';
      }
      if (t.fails >= 4) { q.splice(i, 1); notesQSet(q); notesFailAdd([t], String(e2.message || e2)); return 'drop:' + String(e2.message || e2).slice(0, 160); }
      notesQSet(q); return 'retry:' + String(e2.message || e2).slice(0, 160);
    });
    if (outcome === 'stale') return { stale: true, done };
    if (outcome === 'ok') done++;
    else if (String(outcome).indexOf('skip:') === 0) { done++; warn = outcome.slice(5) || warn; }
    else if (String(outcome).indexOf('drop:') === 0) warn = '정리 한 건을 4번 실패해서 실패 목록에 보관했어요(마스터 탭 → 다시 정리): ' + outcome.slice(5);
    else if (String(outcome).indexOf('retry:') === 0) { warn = '정리가 잠깐 막혔어요 (곧 다시 시도): ' + outcome.slice(6); break; }   // 같은 문제로 계속 부르지 않고 다음 실행으로
  }
  return { done, warn };
}

function summarizeGroup(g, sess) {
  return publicAi(() => {
    const transcript = aiLines(g);
    if (!transcript.replace(/\[\d\d:\d\d\]/g, '').trim()) return { summary: '- (잡담 위주, 진행 없음)', storyAdd: '' };
    const card = recapText(sess);
    const system =
      '너는 한국어 TRPG(' + R().name + ') 세션의 기록 담당이다. 음성 받아쓰기라서 단어가 잘못 적혀 있을 수 있다. ' +
      '용어집·캐릭터 이름·앞뒤 맥락으로 잘못 들린 고유명사를 바로잡고, 의미 없는 조각은 무시하라. ' +
      '플레이어 잡담(규칙 질문, 농담, 현실 이야기)과 캐릭터로서의 행동·대사를 구분해서, 요약은 이야기 안의 일을 중심으로 캐릭터 이름으로 써라. ' +
      '없는 일을 지어내지 마라. ' + rl(FACT_RULES) + keeperRules() +
      '정정 메모는 사람이 바로잡아 준 사실이니 반드시 따르라. 반드시 JSON 하나만 출력하라.';
    // 캐시를 위해 바뀌지 않는 부분(마스터 이름·용어집·캐릭터·정정 메모·출력 형식)을 앞에, 매번 바뀌는 부분(줄거리·대화)을 뒤에 둔다
    const stable =
      '## 마스터 이름\n' + (getConf('keeperName') || '(미지정: 상황 묘사와 NPC 대사를 하는 사람이 마스터다)') + '\n\n' +
      '## 용어집\n' + getConf('glossary') + '\n\n' +
      '## 플레이어 = 캐릭터\n' + (charsText() || '(아직 없음)') + '\n\n' +
      '## 정정 메모 (반드시 따를 것)\n' + correctionsText() + '\n\n' +
      '## 출력 형식 (아래 "새로 들어온 대화"를 요약한다)\n' +
      '{"summary":"이 대화 구간의 요약. 읽기 쉽게 장소(장면) 기준으로 문단을 나눠라: 문단은 \\"【장소 이름】\\" 한 줄로 시작하고, 이어서 그 장소에서 일어난 일을 시간순으로 \\"- HH:MM 내용\\" 줄들(HH:MM은 그 일이 나온 대화의 시각)로 쓴다. 문단 사이는 빈 줄 하나. ' +
      '장소가 바뀌면 새 문단이고, 같은 장소로 돌아오면 그 장소 문단에 이어 써도 된다. 장소를 알 수 없으면 \\"【장소 미상】\\". ' +
      '길이: 구간 전체 12줄 안팎(최대 16줄), 문단마다 2~5줄. 한 줄은 한두 문장으로 핵심만 쓴다. ' +
      '마스터가 준 정보(이름·장소·단서·판정 결과·NPC의 주장)는 빠뜨리지 말고 한 줄에 압축해서 담되, 분위기 묘사 문장은 줄여라 (자세한 묘사는 NPC·장소·단서 정리에 따로 남는다). ' +
      '줄마다 끝에 근거 발언 번호를 (#12, #15)처럼 붙여라",' +
      '"storyAdd":"이 구간에서 누적 줄거리 뒤에 덧붙일 내용. 이야기가 크게 움직인 일(새 장소로 감, 중요한 단서·사실을 알아냄, 큰 결정, 전투·죽음, 결말)만 1~2문장(150자 이내)으로, 짧고 쉬운 이야기체로. 판정 요구·규칙 이야기·아직 결과가 안 난 일·마스터가 한 말 전달(\\"마스터는 ~라고 밝혔다\\")은 쓰지 마라. 누적 줄거리를 다시 쓰지 말고 새로 더할 부분만. 큰 진행이 없으면 빈칸 (대부분의 구간은 빈칸이어도 된다)"}\n' +
      '(NPC·장소·단서 정리는 따로 처리하니 여기서는 출력하지 마라.)\n' +
      '\n새 대화에 이야기 진행이 거의 없으면 summary는 "- (잡담 위주, 진행 없음)"으로 하고 storyAdd는 빈칸으로 하라.' + '\n';
    const fresh =
      '## 지금까지의 누적 줄거리 중 최근 부분 (참고용, 다시 쓰지 않는다)\n' + (storyTail(STORY_REF) || '(처음)') + '\n\n' +
      (card ? '## 지난 회차 정리 카드\n' + card + '\n\n' : '') +
      '## 새로 들어온 대화 (세션 ' + sess + ', 각 줄 앞 #번호는 발언 번호, [시:분] 줄은 그 뒤 발언들의 시각)\n' + transcript + '\n\n' +
      '위 출력 형식대로 JSON 하나만 출력하라.';
    return parseJson(claude(system, [stable, fresh], 6500));
  });
}
/* 누적 줄거리 저장소 (설정 시트의 story 칸 하나)
 * 줄거리 글과 "이미 반영한 요약 구간 목록"을 한 칸에 함께 담는다: {"_story":1,"t":"글","k":["구간키",...]}
 * → 글을 붙이는 것과 "반영함" 표시가 한 번의 쓰기로 끝나서, 그 직후에 실패해도 다시 붙지 않는다.
 * → 같은 구간인지는 구간키로만 판단한다. 글이 같아도 구간이 다르면 각각 남는다.
 * 예전 버전이 남긴 글(그냥 문장)은 그대로 읽고, 다음에 쓸 때 새 형식이 된다. 사람이 고치거나 AI가 줄여 써도 구간 목록은 유지한다. */
function storyDoc() {
  const v = getConfLong('story');
  if (v.charAt(0) === '{') {
    try { const o = JSON.parse(v); if (o && o._story === 1 && typeof o.t === 'string') return { t: o.t, k: Array.isArray(o.k) ? o.k.map(String) : [] }; } catch (e) {}
  }
  return { t: v, k: [], legacy: true };       // 예전 버전이 남긴 글 (구간 목록 없음)
}
function storyText() { return storyDoc().t; }
// 정정 AI가 돌려준 줄거리 전체가 원래보다 너무 짧으면(답이 끊김 등) 버린다. 【세션 N】 구분 줄이 하나라도 사라져도 버린다.
function storyKeepsFront(oldT, newT) {
  oldT = String(oldT || ''); newT = String(newT || '');
  if (newT.length < oldT.length * 0.7) return false;
  const tags = t => (t.match(/【세션 [^】]*】/g) || []).join('|');
  return tags(oldT) === tags(newT);
}
function storyTail(n) { const t = storyDoc().t; return t.length <= n ? t : '…' + t.slice(-n); }
function storyWrite(text, keys) { setConfLong('story', JSON.stringify({ _story: 1, t: String(text || ''), k: (keys || []).slice(-600) })); }
// 요약 한 구간의 줄거리 반영 (잠금 안에서 부른다). 이미 반영한 구간이면 아무것도 하지 않는다.
function storyApply(segKey, r) {
  const d = storyDoc();
  if (d.k.indexOf(segKey) >= 0) return false;
  let t = d.t;
  if (r.story) t = String(r.story);              // 예전 버전이 보관해 둔 결과 (줄거리 전체를 다시 쓴 것)
  else {
    const add = String(r.storyAdd || '').replace(/&#39;|&apos;/g, "'").replace(/&#34;|&quot;/g, '"').replace(/&amp;/g, '&').trim();
    // 예전 버전에서 넘어온 직후 한 번만: 예전 버전이 이 구간 글을 붙인 직후에 멈췄다면 줄거리 맨 끝이 바로 그 글이다 → 다시 붙이지 않고 표시만 남긴다
    const already = d.legacy && add && t.replace(/\s+$/, '').slice(-add.length) === add;
    if (add && !already) {
      let lastTag = null, m; const re = /【세션 (\d+)】/g;
      while ((m = re.exec(t))) lastTag = m[1];
      if (lastTag !== String(r.session)) t += (t ? '\n\n' : '') + '【세션 ' + r.session + '】';
      t = t + '\n' + add;      // 길이 상한 없음 (.38): 앞부분을 자르지 않는다. 예전 2만·4만 자 상한은 앞 세션을 잘라 먹었다
    }
  }
  storyWrite(t, d.k.concat([segKey]));
  return true;
}
// 누적 줄거리가 길어지면 한 번 줄여 쓴다. 실패해도 기록에는 영향이 없다 (다음 정리 때 다시 시도).
/* 줄여 쓰기 (11-27.36·.37 고침): 지난 세션 줄거리는 건드리지 않고, 맨 마지막 【세션 N】 부분(지금 세션)만 길어지면 줄여 쓴다.
 * (.36 전에는 답 한도 2600에 잘려 매번 실패했고, .36은 줄거리 전체를 다시 써서 지난 세션까지 바뀔 수 있었다. 대장: "세션1의 사건은 그대로 두고")
 * 줄이기 전 글은 storyBak에 한 벌 남긴다. 실패하면 storyFail에 이유를 남긴다. */
const STORY_TAIL_MAX = 7000;     // 지금 세션 부분이 이보다 길면 줄여 쓴다 (목표 5000자 안팎: 대장 "세션마다 5천자 정리로 하자" 11-27)
function storySplit(t) {
  t = String(t || ''); const i = t.lastIndexOf('【세션 ');
  return i < 0 ? { head: '', tail: t } : { head: t.slice(0, i), tail: t.slice(i) };
}
// 이번 세션의 시간대별 요약 (요약 탭에 보이는 것, 시간 순). 줄거리를 줄여 쓸 때 바탕으로 준다 (대장 11-28: "시간대별로 말을 잘 정리해두잖아? 그걸 토대로")
function storySessionSums(sess) {
  const sh = sheet(SH.SUM); if (!sh || sh.getLastRow() < 2) return '';
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().filter(r => String(r[0]) === String(sess));
  const hm = v => { const t = v instanceof Date ? Utilities.formatDate(v, TZ, 'HH:mm') : String(v || '').slice(11, 16); return t; };
  return rows.map(r => ({ f: hm(r[1]), to: hm(r[2]), t: decS(r[3]).trim() }))
    .filter(x => x.t && !/^\s*-?\s*\(잡담 위주, 진행 없음\)\s*$/.test(x.t))
    .map(x => '[' + x.f + (x.to && x.to !== x.f ? '~' + x.to : '') + ']\n' + x.t).join('\n\n');
}
function storyTailLong() { return storySplit(storyText()).tail.length > STORY_TAIL_MAX; }
function compactStory(job) {
  const story = storyText(), sp = storySplit(story);
  if (sp.tail.length <= STORY_TAIL_MAX) return false;
  const m = /^(【세션 ([^】]*)】)\s*/.exec(sp.tail), hdr = m ? m[1] : '', body = m ? sp.tail.slice(m[0].length) : sp.tail;
  const sums = storySessionSums(m ? m[2].trim() : String(getConf('session') || '1'));
  let res;
  try {
    res = publicAi(() => parseJson(claude(
      '너는 TRPG 세션 기록 담당이다. 이번 세션의 길어진 줄거리를 줄여 다시 쓴다. 없는 내용을 더하지 마라. JSON 하나만 출력하라.',
      (sp.head ? '## 지난 세션 줄거리 (참고만, 다시 쓰지 않는다)\n' + sp.head.slice(-1500) + '\n\n' : '') +
      (sums ? '## 이번 세션 시간대별 요약 (이것을 토대로 쓴다. 줄 끝 (#번호)는 근거 표시라서 줄거리에 옮기지 않는다)\n' + sums + '\n\n' : '') +
      '## 지금까지 쌓인 이번 세션' + (hdr ? ' ' + hdr : '') + ' 줄거리' + (sums ? ' (참고)' : '') + '\n' + body + '\n\n## 할 일\n' +
      (sums ? '시간대별 요약을 토대로, 이번 세션에 있었던 일을 처음부터 끝까지 시간 순서대로 ' : '이번 세션 줄거리만 ') + '4500~5000자로 다시 써라. 너무 짧게 깎지 말고, 장면마다 무슨 일이 있었는지 알 수 있게 남겨라. 【세션 N】 구분 줄은 쓰지 않는다.\n' +
      '- 문체: 짧고 쉬운 평서문 이야기체 ("~했다"). 판정 요구·규칙 설명·"결과는 아직 나오지 않았다" 같은 진행 상황, "마스터는 ~라고 밝혔다" 같은 말 전달은 빼고 이야기 속 사건으로만 쓴다. 같은 일을 되풀이하지 않는다. 장면이 바뀌면 문단을 나눈다.\n' +
      '- 인물·장소 이름과 중요한 사건·결정·알아낸 사실·결말은 빠뜨리지 마라. 확인된 사실, NPC의 주장, ' + R().pc + '의 추측을 섞지 마라.\n' +
      '## 출력 형식\n{"story":"줄여 쓴 이번 세션 줄거리"}', 8000)));
  } catch (e) { try { withLock(20000, () => setJson('storyFail', { at: now(), error: String(e && e.message || e).slice(0, 200), len: sp.tail.length })); } catch (x) {} throw e; }
  const outBody = String(res.story || '').replace(/^【세션 [^】]*】\s*/, '').trim();
  if (outBody.length < 100 || outBody.length >= body.length) return false;
  return withLock(20000, () => {
    const d = storyDoc();
    if (!jobAlive(job) || d.t !== story) return false;     // 그 사이 초기화됐거나 누가 고쳤으면 그대로 둔다
    setConfLong('storyBak', JSON.stringify({ at: now(), t: story }));
    storyWrite(sp.head + (hdr ? hdr + '\n' : '') + outBody, d.k); setJson('storyFail', null); bump('sumVer');      // 지난 세션 부분(head)은 글자 그대로
    return true;
  });
}
// 마스터가 공개한 지난 회차 카드 (공개 자료라서 요약 AI에 줘도 된다)
function recapText(sess) {
  const r = confJson('recap', null);
  if (!r || Number(r.session) >= Number(sess)) return '';
  const arr = a => (Array.isArray(a) ? a : []).join(' / ');
  return ['세션 ' + r.session + ' 마지막 장면: ' + (r.lastScene || ''), '알아낸 것: ' + arr(r.learned), '하기로 한 일: ' + arr(r.plans), '남은 의문: ' + arr(r.open)].join('\n').slice(0, 2500);
}

function newSession() {
  let proc;
  try { proc = processNow(true); } catch (e) { proc = { ok: false, error: String(e && e.message || e) }; }
  const s = withLock(20000, () => {
    const n = String(Number(getConf('session') || 1) + 1);
    setConf('session', n); setConf('sessionAt', String(Date.now())); bump('sumVer');
    try { snapChars(); } catch (e) {}       // 새 세션 시작 시점의 체력·이성 등을 적어 둔다 (세션별 변화 계산용)
    return n;
  });
  const res = { ok: true, session: s };
  const prev = String(Number(s) - 1);
  if (!proc.ok) res.warning = '세션 ' + s + '을 시작했지만 이전 대화 요약은 실패했어요: ' + proc.error + '. 이전 대화는 세션 ' + prev + ' 번호 그대로 남아 있어서, 다음 정리 때 세션 ' + prev + ' 요약으로 들어가요.';
  else if (proc.more) res.warning = '세션 ' + s + '을 시작했어요. 이전 대화 중 ' + proc.left + '줄은 아직 요약 전이라 이어서 정리해요 (세션 ' + prev + '으로 들어감).';
  return res;
}

/* ───────────── AI에게 정정 요청 ───────────── */
function correct(text, who) {
  text = String(text || '').trim();
  if (!text) return { ok: false, error: '정정할 내용을 적어 주세요' };
  const job = acquireJob('correct', 45000);
  if (!job) return { ok: false, busy: true, error: '지금 요약을 만드는 중이에요. 1~2분 뒤 다시 눌러 주세요 (적은 내용은 그대로 남아 있어요)' };
  try {
    const sh = sheet(SH.SUM);
    const rows = sh.getDataRange().getValues().slice(1).map((r, i) => ({ id: i + 2, session: String(r[0]), text: decS(r[3]) }));
    const recent = rows.slice(-8);
    setProg(job, 'AI가 정정 요청을 읽고 고치는 중', 10, 85);
    const res = publicAi(() => {
      const system = '너는 TRPG 세션 기록 담당이다. 사람이 기록의 잘못된 부분을 정정해 달라고 했다. ' +
        '요청에 맞게 누적 줄거리, 요약, 정리를 고쳐라. 이번에는 locked 항목도 요청과 관계있으면 고쳐도 된다. 요청과 관계없는 부분은 바꾸지 마라. ' +
        '요약 줄 끝의 (#번호) 근거 표시와 줄거리의 【세션 N】 줄은 그대로 두어라. 답이 길면 중간에 끊기니 꼭 고쳐야 하는 것만 출력하라. ' + FACT_RULES + 'JSON 하나만 출력하라.';
      const user =
        '## 정정 요청 (' + (who || '플레이어') + ')\n' + text + '\n\n' +
        '## 기존 정정 메모\n' + correctionsText() + '\n\n' +
        '## 플레이어 = 캐릭터\n' + (charsText() || '(없음)') + '\n\n' +
        '## 누적 줄거리\n' + (storyText() || '(없음)') + '\n\n' +
        '## 최근 요약들\n' + recent.map(r => '[id ' + r.id + ', 세션 ' + r.session + ']\n' + r.text).join('\n\n') + '\n\n' +
        '## 현재 정리(notes)\n' + notesForAi(readNotes() || emptyNotes()) + '\n\n' +
        '## 출력 형식\n{"reply":"무엇을 고쳤는지 한두 문장","memo":"앞으로 기억해야 할 정정 사실 한 줄 (없으면 빈칸)",' +
        '"story":"고친 누적 줄거리 전체 (줄거리에 틀린 내용이 있을 때만. 없으면 빈칸)","summaries":[{"id":숫자,"text":"고친 요약 전문"}] (고친 것만),' +
        '"notes":{"places":[],"npcs":[],"clues":[],"handouts":[]} (고칠 게 없으면 생략)}\n' + rl(NOTES_RULE) +
        '\n정정할 때는 src를 출력하지 마라 (기존 근거가 유지된다).';
      return parseJson(claude(system, user, 5000));
    });
    setProg(job, '고친 내용을 저장하는 중', 90, 98);
    const okIds = new Set(recent.map(r => r.id));
    const applied = withLock(30000, () => {
      if (!jobAlive(job)) return false;                      // 그 사이 초기화됨 → 아무것도 쓰지 않음
      if (res.story && storyKeepsFront(storyText(), String(res.story))) storyWrite(String(res.story), storyDoc().k);   // 답이 끊겨 앞이나 뒤가 사라진 줄거리는 쓰지 않는다
      const last = sh.getLastRow();
      (res.summaries || []).forEach(x => { const id = Number(x.id); if (okIds.has(id) && id <= last && x.text) sh.getRange(id, 4).setValue(enc(String(x.text).slice(0, 20000))); });
      if (res.notes) { SECTIONS.forEach(s => (res.notes[s] || []).forEach(x => { if (x) delete x.src; })); mergeWriteNotes(res.notes, true); }
      if (res.memo) {
        const c = confJson('corrections', []);
        c.push({ text: String(res.memo).slice(0, 300), by: who || '', at: now() });
        setConf('corrections', JSON.stringify(c.slice(-40)));
      }
      bump('sumVer');
      return true;
    });
    if (!applied) return { ok: false, error: '정정하는 사이 기록이 초기화돼서 적용하지 않았어요' };
    return { ok: true, reply: res.reply || '고쳤어요' };
  } catch (e) {
    return { ok: false, error: '정정 실패: ' + String(e && e.message || e) };
  } finally { releaseJob(job); }
}
