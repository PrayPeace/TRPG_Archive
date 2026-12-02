/* TRPG Archive 엔진 · 마스터링 피드백 · 요약 품질 점검 · 자체 점검
 * 엔진은 Code.gs(키·설정·공통) + engine/e01~e13 파일로 나뉘어 있다 (12-02, 예전 Code.gs 한 파일을 나눈 것).
 * 앱 스크립트에서는 모든 파일이 같은 전역 공간을 쓰고 Code.gs → e01 → … → e13 순서로 읽힌다. 순서를 바꾸지 말 것. */
/* ───────────── 마스터링 피드백 (마스터만 봄) ─────────────
 * full이 참일 때만 '사건의 진상 전체'를 AI에 보낸다. 꺼져 있으면 핵심 단서와 장면 제목만 보낸다. 보낸 범위는 sent로 돌려준다. */
/* ═══ 🩺 요약 품질 점검 (12-02, AI 호출 0번) ═══
 * 실제 세션이 끝난 뒤 마스터가 누르면, 대화 원문과 공개된 요약·정리를 비교해 "사람이 확인할 후보"를 숫자와 함께 뽑는다.
 *  ① 요약이 없는 시간대   ② 마스터가 여러 번 말한 낱말이 요약에 없음(빠진 사건 후보)   ③ 정리에 있는데 대화에 없는 이름(지어냄·잘못 들음 후보)
 *  ④ 판정 성공/실패가 대화와 반대로 적힌 곳   ⑤ 마스터 자료의 비밀 칸에만 있는 낱말이 공개 화면에 나옴(스포일러 후보)
 * 정규식·낱말 비교라서 "후보"일 뿐이다. 마스터가 근거 줄을 보고 맞다/아니다를 정한다. auditCore는 시트를 읽지 않아 시험할 수 있다. */
const AUDIT_STOP = new Set(('그리고 그래서 그러면 그런데 하지만 그럼 이제 일단 근데 아니 진짜 정말 혹시 우리 저희 여기 거기 저기 이거 그거 저거 지금 오늘 다음 이번 하나 두개 사람 생각 느낌 ' +
  '있어요 없어요 했어요 해요 합니다 했습니다 있습니다 없습니다 됩니다 같아요 하는 하고 해서 했다 있다 없다 된다 한다 보면 보니 그냥 너무 많이 조금 다시 계속 먼저 바로 같이 모두 ' +
  '판정 굴림 주사위 성공 실패 대성공 대실패 체크 탐사자 마스터 키퍼 플레이어 세션 장면 시작 끝 요약 정리 번호 사실 이유 방법 시간 장소 모습 이야기 소리 정도 부분 처음 마지막').split(' '));
function auditWords(t) {
  const out = [];
  String(t || '').replace(/[0-9A-Za-z가-힣]+/g, w => {
    w = w.replace(/(에게서|에서는|으로는|에게는|에는|에게|에서|으로|부터|까지|처럼|보다|이랑|하고|이나|이라|이다|입니다|이에요|예요|은|는|이|가|을|를|에|의|와|과|도|만|로|랑|께|야|요)$/, '');
    if (w.length >= 2 && !AUDIT_STOP.has(w) && !/^\d{1,2}$/.test(w)) out.push(w);
    return w;
  });
  return out;
}
function auditCore(o) {
  const lines = (o.lines || []).filter(l => String(l.text || '').trim()), sums = o.sums || [], keeper = String(o.keeper || '').trim();
  const sumText = sums.map(x => String(x.text || '')).join('\n'), pubText = [sumText, o.story || '', o.notesText || ''].join('\n');
  const talk = lines.map(l => String(l.text)).join('\n'), allTalk = String(o.allTalk || talk);
  const R = { lines: lines.length, sums: sums.length, gaps: [], missing: [], names: [], flips: [], leaks: [] };
  // ① 요약이 없는 시간대: 10분 단위로, 말이 충분히 있었는데(추임새 빼고 100자 이상) 어느 요약 구간에도 들지 않는 곳
  const spans = sums.map(x => [tms(x.from), tms(x.to)]).filter(x => x[0] && x[1]);
  const bk = {};
  lines.forEach(l => { const t = tms(l.time); if (!t || isFiller(l.text)) return; const k = Math.floor(t / 600000); (bk[k] = bk[k] || { n: 0, first: l }).n += String(l.text).replace(/\s+/g, '').length; });
  Object.keys(bk).sort().forEach(k => { const b = bk[k], t0 = k * 600000, t1 = t0 + 600000; if (b.n >= 100 && !spans.some(s => s[0] < t1 && s[1] >= t0)) R.gaps.push({ at: b.first.time, id: b.first.id, chars: b.n }); });
  // ② 마스터가 두 번 넘게 말한 낱말(또는 마스터 자료의 이름)이 요약 어디에도 없음
  const kc = {}, first = {};
  lines.forEach(l => { if (keeper && l.name !== keeper) return; auditWords(l.text).forEach(w => { kc[w] = (kc[w] || 0) + 1; if (!first[w]) first[w] = l.id; }); });
  const kbNames = (o.kbNames || []).filter(n => n && n.length >= 2);
  const imp = Object.keys(kc).filter(w => kc[w] >= 3 || kbNames.some(n => n.indexOf(w) >= 0 && w.length >= 2 && kc[w] >= 1 && n.length - w.length <= 2));
  R.keyWords = imp.length;
  imp.forEach(w => { if (sumText.indexOf(w) < 0) R.missing.push({ word: w, n: kc[w], id: first[w] }); });
  R.missing.sort((a, b) => b.n - a.n);
  R.coverage = imp.length ? Math.round(100 * (imp.length - R.missing.length) / imp.length) : null;
  // ③ 정리(NPC·장소·탐사자)에 있는 이름인데 이 방 대화 어디에도 앞 두 글자조차 나오지 않음
  (o.noteNames || []).forEach(x => { const n = String(x.name || '').trim(); if (n.length < 2) return; const head = n.replace(/\s.*$/, '').slice(0, 2); if (allTalk.indexOf(head) < 0) R.names.push({ name: n, sec: x.sec }); });
  // ④ 판정 결과: 대화에 "기능 … 성공/실패"가 한쪽으로만 나왔는데 요약에는 그 기능이 반대 결과로 적힘
  const res = {}, RX = /([가-힣A-Za-z]{2,8})\s*(?:판정|체크|굴림|롤)?[^\n.!?]{0,14}?(대성공|대실패|성공|실패)/g;
  lines.forEach(l => { let m; RX.lastIndex = 0; while ((m = RX.exec(String(l.text)))) { if (AUDIT_STOP.has(m[1])) continue; const ok = /성공/.test(m[2]); (res[m[1]] = res[m[1]] || { ok: 0, no: 0, id: l.id })[ok ? 'ok' : 'no']++; } });
  sumText.split('\n').forEach(t => { let m; RX.lastIndex = 0; while ((m = RX.exec(t))) { const r = res[m[1]]; if (!r) continue; const ok = /성공/.test(m[2]); if ((ok && r.ok === 0 && r.no > 0) || (!ok && r.no === 0 && r.ok > 0)) R.flips.push({ skill: m[1], sum: t.trim().slice(0, 120), id: r.id }); } });
  // ⑤ 마스터 자료의 비밀 칸(진상·NPC 비밀·숨은 장소)에만 있는 낱말이 공개 요약·줄거리·정리에 나옴 (대화에는 한 번도 안 나옴)
  const sec = {}; auditWords(o.kbSecret || '').forEach(w => { sec[w] = 1; });
  Object.keys(sec).forEach(w => { if (pubText.indexOf(w) >= 0 && allTalk.indexOf(w) < 0) R.leaks.push({ word: w }); });
  R.missing = R.missing.slice(0, 20); R.names = R.names.slice(0, 20); R.flips = R.flips.slice(0, 10); R.leaks = R.leaks.slice(0, 20);
  R.verdict = R.leaks.length || R.flips.length ? '확인 필요 (스포일러·판정 후보 있음)' : R.gaps.length || (R.coverage != null && R.coverage < 70) || R.names.length > 2 ? '확인 필요' : '큰 문제 없어 보임';
  return R;
}
function kAudit(session) {
  session = String(session || getConf('session') || '');
  const rows = allLineRows(), lines = rows.filter(l => String(l.session) === session).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.id - b.id));
  if (!lines.length) return { ok: true, session, empty: true };
  const sums = SS().getSheetByName(SH.SUM).getDataRange().getValues().slice(1).filter(r => String(r[0]) === session).map(r => ({ from: String(r[1]), to: String(r[2]), text: decS(r[3]) }));
  const notes = readNotes() || emptyNotes(), noteNames = [];
  ['npcs', 'places', 'pcs'].forEach(k => (notes[k] || []).forEach(x => { if (x && x.name) noteNames.push({ name: x.name, sec: k }); }));
  const notesText = SECTIONS.map(k => (notes[k] || []).map(x => Object.keys(x).filter(f => !/^(id|src|img|url|portrait)$/.test(f) && typeof x[f] === 'string').map(f => x[f]).join(' ')).join('\n')).join('\n');
  let kb = null; try { kb = kbRead(); } catch (e) {}
  const kbNames = kb ? [].concat(kb.npcs.map(x => x.name), kb.places.map(x => x.name)).filter(Boolean) : [];
  const kbSecret = kb ? [kb.truth].concat(kb.npcs.map(x => [x.secret, x.motive, x.lies, x.knows].filter(Boolean).join(' ')), kb.places.map(x => x.hidden || '')).join('\n') : '';
  const r = auditCore({ lines, sums, keeper: getConf('keeperName') || '', story: storyText(), notesText, noteNames, kbNames, kbSecret, allTalk: rows.map(l => String(l.text)).join('\n') });
  return Object.assign({ ok: true, session, kb: !!(kb && (kb.truth || kb.npcs.length)) }, r);
}
function kFeedback(session, full) {
  const rv = getConf('resetVer') || '0', gen = getConf('kbGen') || '0';
  session = sessOf(session);
  const sums = sessionSummaries(session, 40000);
  if (!sums.count) return { ok: false, error: '세션 ' + session + '의 요약이 아직 없어요' };
  const st = sessionStats(session), kb = kbRead();
  const core = kb.clues.filter(c => c.core).map(c => pickF(c, ['text', 'where', 'how'])), scenes = kb.scenes.map(s => s.title);
  const res = parseJson(claude(
    '너는 TRPG 마스터(게임 마스터)가 자기 진행을 돌아보는 것을 돕는 조수다. 이 피드백은 마스터만 본다. ' +
    '규칙: ① 마스터의 진행(정보 전달, 속도 조절, 플레이어에게 기회를 나눠 주는 방식)만 다루고 플레이어 개인을 평가하지 마라. ' +
    '② 모든 항목은 요약에 있는 구체적인 장면을 근거로 하고 text 끝에 (#번호)를 붙여라. 근거 없는 말이나 "몰입감이 좋았다" 같은 두루뭉술한 말은 쓰지 마라. ' +
    '③ 받아쓰기 기록이라 목소리·분위기·연기는 알 수 없다. 그런 평가는 하지 마라. ' +
    '④ 아쉬운 점에는 다음에 해 볼 구체적인 방법(tip)을 붙여라. 듣기 좋은 말보다 쓸모 있는 말을 하라. JSON 하나만 출력하라.',
    '## 숫자 (받아쓰기에서 계산)\n' + statsText(st) + '\n\n' +
    '## 시나리오 자료 (마스터 전용)\n' + (full ? '진상: ' + (kb.truth || '(없음)') + '\n' : '') + '핵심 단서: ' + JSON.stringify(core) + '\n장면 흐름: ' + JSON.stringify(scenes) + '\n\n' +
    '## 세션 ' + session + ' 요약 (시각 포함)\n' + sums.text + '\n\n' +
    '## 출력 형식\n{"good":[{"text":"잘된 진행 (#번호)"}] (최대 4개),"improve":[{"text":"아쉬운 진행 (#번호)","tip":"다음에 해 볼 방법"}] (최대 4개),' +
    '"scenes":[{"name":"장면·장소","from":"HH:MM","to":"HH:MM","note":"빨랐는지 막혔는지 한마디"}] (최대 10개),' +
    '"clues":[{"clue":"핵심 단서","status":"전달됨|일부|아직","when":"HH:MM (모르면 빈칸)"}],' +
    '"spotlight":"플레이어별 비중에 대한 한두 문장 (위 숫자를 근거로)","next":["다음 회차에 해 볼 것"] (최대 3개)}', 3000));
  const ev = x => /#\d+/.test(x);
  const result = {
    good: (Array.isArray(res.good) ? res.good : []).map(g => ({ text: txt(g && g.text, 500) })).filter(g => g.text && ev(g.text)).slice(0, 4),
    improve: (Array.isArray(res.improve) ? res.improve : []).map(g => ({ text: txt(g && g.text, 500), tip: txt(g && g.tip, 400) })).filter(g => g.text && ev(g.text)).slice(0, 4),
    scenes: (Array.isArray(res.scenes) ? res.scenes : []).slice(0, 10).map(s => ({ name: txt(s && s.name, 60), from: txt(s && s.from, 5), to: txt(s && s.to, 5), note: txt(s && s.note, 200) })).filter(s => s.name),
    clues: (Array.isArray(res.clues) ? res.clues : []).slice(0, 20).map(c => ({ clue: txt(c && c.clue, 200), status: txt(c && c.status, 10), when: txt(c && c.when, 5) })).filter(c => c.clue),
    spotlight: txt(res.spotlight, 500), next: arr(res.next, 3, 300),
    sent: { truth: !!full, clues: core.length, scenes: scenes.length }
  };
  if (!klogAdd('feedback', session, '피드백', { full: !!full }, result, { rv, gen })) return staleOut();
  return { ok: true, feedback: result, stats: st, session, rv };
}

/* ═══════════════════════════════════════════════════════════════════════════
 * 자가 점검 (Apps Script 편집기에서 직접 실행: 함수 목록에서 selfTest 를 고르고 ▶ 실행)
 *
 * selfTest()   실제 구글 시트에서 아래를 확인하고 결과를 실행 로그에 PASS/FAIL로 적는다. AI는 부르지 않는다.
 *               임시 시트('자가점검_…')를 하나 만들어 쓰고 끝나면 지운다. 기존 기록은 건드리지 않는다.
 *                · "=1+1" 같은 글이 수식으로 바뀌지 않고 글자 그대로 저장되는지 (setValues·setValue·appendRow 세 길 모두)
 *                · 날짜·숫자처럼 보이는 글("1/2", "0012")이 바뀌지 않는지
 *                · 긴 글을 여러 칸에 나눠 쓰고 다시 읽었을 때 똑같은지
 *                · 잠금, 캐시, 시트 구성, 5분 자동 정리 트리거, 비밀번호 설정
 * selfTestAi() Claude와 Deepgram에 아주 짧게 한 번씩 연결해 본다 (Claude 호출 1번: 몇 원 수준).
 * 비밀번호·API 키의 값은 로그에 적지 않는다.
 * ═══════════════════════════════════════════════════════════════════════════ */
function selfTest() {
  const ss = SS(), log = [];
  let fails = 0;
  const check = (label, pass, extra) => { if (!pass) fails++; log.push((pass ? 'PASS' : 'FAIL') + ' · ' + label + (extra ? ' · ' + extra : '')); };
  const s = ss.insertSheet('자가점검_' + Date.now());
  try {
    // 1) 수식처럼 보이는 글, 숫자·날짜처럼 보이는 글
    const samples = ['=1+1', '+1+1', '-1+1', '@SUM(1,2)', '=IMPORTDATA("https://example.com/x")', '- 줄표로 시작하는 요약 (#1)', '- IMPORTDATA("https://example.com/x")', '-',
      '1/2', '0012', '2026-01-02', '12:30', 'TRUE', '1e5', '50%', '§표시로 시작하는 글', "'작은따옴표로 시작", ' =앞에 빈칸', '철수', '=철수'];
    const rng = s.getRange(1, 1, samples.length, 1);
    rng.setNumberFormat('@').setValues(samples.map(x => [enc(x)]));
    SpreadsheetApp.flush();
    const back = rng.getValues(), fm = rng.getFormulas();
    samples.forEach((x, i) => {
      const v = back[i][0], good = fm[i][0] === '' && typeof v === 'string' && dec(v) === x;
      check('글자 그대로 저장 (여러 칸 쓰기): ' + JSON.stringify(x), good, good ? '' : (fm[i][0] ? '수식으로 바뀜' : '읽은 값 ' + JSON.stringify(v)));
    });
    // 2) 한 칸 쓰기, 줄 덧붙이기
    const one = s.getRange(1, 3);
    one.setNumberFormat('@').setValue(enc('=2+2'));
    s.appendRow([enc('=3+3'), enc('+4+4'), enc('-5+5'), enc('@x')]);
    SpreadsheetApp.flush();
    check('글자 그대로 저장 (한 칸 쓰기)', one.getFormula() === '' && dec(String(one.getValue())) === '=2+2');
    const lr = s.getLastRow(), ar = s.getRange(lr, 1, 1, 4);
    check('글자 그대로 저장 (줄 덧붙이기)', ar.getFormulas()[0].every(f => f === '') && ar.getValues()[0].map(v => dec(String(v))).join('|') === '=3+3|+4+4|-5+5|@x');
    // 3) 글자 형식을 지정하지 않은 칸에서도 § 표시만으로 수식이 되지 않는지
    const plain = s.getRange(2, 5, 3, 1);
    plain.setValues([[enc('=6+6')], [enc('+7+7')], [enc('-8+8')]]);
    SpreadsheetApp.flush();
    check('형식을 지정하지 않은 칸에서도 수식이 되지 않음', plain.getFormulas().every(r => r[0] === '') && plain.getValues().map(r => dec(String(r[0]))).join('|') === '=6+6|+7+7|-8+8');
    // 4) 긴 글 나눠 쓰기
    const big = JSON.stringify({ a: '='.repeat(NOTE_CHUNK + 10), b: '가'.repeat(NOTE_CHUNK), c: ['=x', '+y', '-z'] });
    const parts = toCells(big).map(x => [x]);
    const br = s.getRange(1, 7, parts.length, 1);
    br.setNumberFormat('@').setValues(parts);
    SpreadsheetApp.flush();
    check('긴 글을 ' + parts.length + '칸에 나눠 쓰고 다시 읽기', fromCells(br.getValues().map(r => r[0])) === big && br.getFormulas().every(r => r[0] === ''));
    // 5) 잠금 (겹쳐 잡아도 멈추지 않는지), 캐시
    let nested = false;
    try { nested = withLock(5000, () => withLock(5000, () => true)); } catch (e) {}
    check('잠금 겹쳐 잡기', nested === true);
    let cacheOk = false;
    try { const c = roomCache(); c.put('selftest', '1', 30); cacheOk = c.get('selftest') === '1'; c.remove('selftest'); } catch (e) {}
    check('캐시 쓰기·읽기', cacheOk);
    // 6) 설정 칸: 수식처럼 보이는 값을 쓰고 다시 읽기 (끝나면 그 줄을 지운다)
    let confOk = false;
    try {
      confOk = withLock(10000, () => {
        setConf('selftest', '=1+1'); SpreadsheetApp.flush(); confLoad(true);
        const c = _conf.selftest, good = getConf('selftest') === '=1+1' && confSheet().getRange(c.row, 2).getFormula() === '';
        confSheet().deleteRow(c.row); confLoad(true);
        return good;
      });
    } catch (e) {}
    check('설정 칸에 수식처럼 보이는 값 쓰고 읽기', confOk);
  } catch (e) {
    check('점검 도중 오류', false, String(e && e.message || e));
  } finally {
    try { ss.deleteSheet(s); } catch (e) { log.push('참고 · 임시 시트를 지우지 못했어요. 직접 지워 주세요: ' + s.getName()); }
  }
  // 7) 시트 구성, 트리거, 비밀번호 (값은 적지 않는다)
  const need = [SH.CONF, SH.LINES, SH.SUM, SH.NOTES, SH.CHAR, SH.IMG, SH.STAGE].concat(Object.keys(HEADERS));
  const missing = need.filter(n => !ss.getSheetByName(n));
  check('필요한 시트가 모두 있음', !missing.length, missing.length ? '없음: ' + missing.join(', ') + ' → setup을 실행해 주세요' : '');
  Object.keys(HEADERS).forEach(n => {
    const sh = ss.getSheetByName(n); if (!sh) return;
    const h = sh.getRange(1, 1, 1, HEADERS[n].length).getValues()[0];
    check("'" + n + "' 시트 머리글 " + HEADERS[n].length + '칸', HEADERS[n].every((t, i) => String(h[i]) === t), '다르면 setup을 다시 실행해 주세요');
  });
  let trig = 0;
  try { trig = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === (_hosted ? 'tickAll' : 'tick')).length; } catch (e) {}
  check('5분 자동 정리 트리거 1개', trig === 1, trig === 1 ? '' : '지금 ' + trig + '개 → ' + (_hosted ? '엔진에서 engineSetup' : 'setup') + '을 실행해 주세요');
  const pw = pwWarnings();
  check('비밀번호 설정', !pw.filter(w => !/10자/.test(w)).length, pw.join(' / '));
  if (pw.some(w => /10자/.test(w))) log.push('참고 · ' + pw.filter(w => /10자/.test(w))[0]);
  log.push(fails ? '결과: FAIL ' + fails + '건. 위 FAIL 줄을 확인해 주세요.' : '결과: 모두 PASS');
  Logger.log(log.join('\n'));
  return { ok: !fails, fails, log };
}
/* 핵심 규칙 점검 (AI·시트 쓰기 없음, 몇 초): 비용 계산, 마스터 자료 격리, 요약 건너뛰기 기준, 읽기 요청.
 * 엔진 Code.gs를 고친 뒤 함수 선택에서 selfTestCore ▶ 실행 → 실행 로그에 PASS/FAIL. */
function selfTestCore() {
  const log = []; let fails = 0;
  const check = (label, pass, extra) => { if (!pass) fails++; log.push((pass ? 'PASS' : 'FAIL') + ' · ' + label + (extra ? ' · ' + extra : '')); };
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  // 1) 비용 계산 (PRICE 표: 백만 토큰당 달러)
  const s = PRICE['claude-sonnet-5-5'], h = PRICE['claude-haiku-5-5'];
  check('비용: 소네트 입력 100만 토큰', near(costUsd('claude-sonnet-5-5', { input_tokens: 1e6 }), s[0]));
  check('비용: 소네트 출력 100만 토큰', near(costUsd('claude-sonnet-5-5', { output_tokens: 1e6 }), s[1]));
  check('비용: 캐시 쓰기는 입력값의 1.25배', near(costUsd('claude-sonnet-5-5', { cache_creation_input_tokens: 1e6 }), s[0] * 1.25));
  check('비용: 캐시 읽기', near(costUsd('claude-sonnet-5-5', { cache_read_input_tokens: 1e6 }), s[2]));
  check('비용: 하이쿠 작은 요청', near(costUsd('claude-haiku-5-5', { input_tokens: 1000 }), h[0] * 1000 / 1e6));
  check('비용: 하이쿠 10만 토큰 넘으면 비싼 단가', near(costUsd('claude-haiku-5-5', { input_tokens: 200000 }), 0.5 * 0.2));
  check('비용: 모르는 모델은 소네트 단가', near(costUsd('claude-unknown', { input_tokens: 1e6 }), s[0]));
  // 2) 마스터 자료 격리: 공개 기록용 AI 작업 안에서는 마스터 자료를 못 읽어야 한다
  let blocked = false; try { publicAi(() => kbRead()); } catch (e) { blocked = /마스터 자료/.test(String(e.message)); }
  check('격리: 공개 작업 안에서 시나리오 정리본 읽기 막힘', blocked);
  let blocked2 = false; try { publicAi(() => publicAi(() => keeperOnly('점검'))); } catch (e) { blocked2 = true; }
  check('격리: 겹친 공개 작업 안에서도 막힘', blocked2);
  try { publicAi(() => { throw new Error('일부러'); }); } catch (e) {}
  let free = true; try { keeperOnly('점검'); } catch (e) { free = false; }
  check('격리: 공개 작업이 오류로 끝나도 바깥은 다시 열림', free && _publicAi === 0);
  // 3) 자동 요약 건너뛰기 기준
  const line = (name, n) => ({ name, text: '가'.repeat(n) });
  check('요약: 새 대화가 적으면 쉰다', sumWait([line('철수', 100)], '', 1) === true);
  check('요약: 충분히 쌓이면 한다', sumWait([line('철수', SUM_MIN_CHARS)], '', 1) === false);
  check('요약: 마스터가 말이 없으면 쉰다', sumWait([line('철수', SUM_MIN_CHARS)], '키퍼', 1) === true);
  check('요약: 마스터가 말했으면 한다', sumWait([line('철수', SUM_MIN_CHARS), line('키퍼', 5)], '키퍼', 2) === false);
  check('요약: 줄이 한 구간만큼 쌓이면 기다리지 않는다', sumWait([line('철수', 1)], '키퍼', WINDOW_LINES) === false);
  // 4) 읽기 요청
  check('읽기: 모르는 요청은 처리 안 함', readAction({ action: 'nope' }) === null);
  if (SS()) check('읽기: ping', !!(readAction({ action: 'ping' }) || {}).ok);
  else log.push('건너뜀 · 읽기: ping (시트에 붙은 방에서 실행하면 점검해요)');
  log.push(fails ? '결과: FAIL ' + fails + '건' : '결과: 모두 PASS');
  Logger.log(log.join('\n'));
  return { ok: !fails, fails, log };
}
function selfTestAi() {
  const log = [];
  const t0 = Date.now();
  try { const a = claude('시키는 말만 그대로 출력하라.', '"확인"이라고만 답하라.', 20); log.push('PASS · Claude 연결 (' + MODEL + ') · ' + (Date.now() - t0) + 'ms · 답 길이 ' + String(a).length + '자'); }
  catch (e) { log.push('FAIL · Claude 연결 · ' + String(e && e.message || e)); }
  if (MODEL_LIGHT !== MODEL) {
    try { claude('시키는 말만 그대로 출력하라.', '"확인"이라고만 답하라.', 20, MODEL_LIGHT); log.push('PASS · 정리용 모델 연결 (' + MODEL_LIGHT + ')'); }
    catch (e) { log.push('FAIL · 정리용 모델 연결 (' + MODEL_LIGHT + ') · ' + String(e && e.message || e) + ' · Code.gs의 MODEL_LIGHT 줄을 MODEL 과 같게 바꾸면 소네트로 정리해요'); }
  }
  try { const d = deepgramToken(); log.push((d.ok ? 'PASS' : 'FAIL') + ' · Deepgram 임시 토큰 발급' + (d.ok ? '' : ' · ' + d.error)); }
  catch (e) { log.push('FAIL · Deepgram 연결 · ' + String(e && e.message || e)); }
  Logger.log(log.join('\n'));
  return log;
}
