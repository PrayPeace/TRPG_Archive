// 🩺 요약 품질 점검 화면 (12-02): 마스터 피드백 화면에서 눌러 결과를 보고, 근거 줄을 열 수 있는지
const { chromium } = require('playwright'); const { open, ok, done, baseData } = require('./harness.js');
const kb = { truth: '집사가 편지를 숨겼다', memo: '', glossary: '', done: [], deleted: {}, npcs: [], places: [], clues: [], rolls: [], scenes: [] };
const kData = { ok: true, kb, sources: [], pending: 0, chunks: 0, board: null, recaps: [], awardsLogs: [], feedbacks: [], npcLog: [], rollLog: [], recap: null, awards: null, rollsTotal: 0, sessions: [{ session: '1', count: 6 }], session: '1', keeperName: '키퍼', resetVer: '1', kbGen: '0', weak: false, code: '' };
const audit = { ok: true, session: '1', kb: true, lines: 120, sums: 6, keyWords: 20, coverage: 85, verdict: '확인 필요 (스포일러·판정 후보 있음)',
  gaps: [{ at: '2026-12-05 19:31:00', id: 9, chars: 140 }], missing: [{ word: '쇠사슬', n: 3, id: 9 }], names: [{ name: '할로런 신부', sec: 'npcs' }],
  flips: [{ skill: '심리학', sum: '- 심리학 성공으로 거짓말을 간파', id: 6 }], leaks: [{ word: '0412' }] };
(async () => {
  const b = await chromium.launch(); const asked = [];
  const handle = (a, j) => { if (a === 'kData') return Object.assign({}, kData, { code: window_code }); if (a === 'kAudit') { asked.push(j); return audit; } if (a === 'evidence') return { ok: true, lines: [{ id: 9, time: '2026-12-05 19:31:00', name: '키퍼', text: '쇠사슬 소리가 납니다', session: '1', focus: true }], missing: [] }; return null; };
  let window_code = '';
  const { p, errs } = await open(b, { handle, session: { t_kt: 'KT1' } });
  window_code = await p.evaluate(() => APP_VER);
  await p.waitForTimeout(2000);
  await p.evaluate(() => showTab('keeper')); await p.waitForTimeout(1000);
  await p.evaluate(() => { K.view = 'feedback'; kRender(); }); await p.waitForTimeout(300);
  ok('마스터 피드백 화면에 점검 단추가 있음 (AI 호출 0번이라고 적힘)', /AI 호출 0번/.test(await p.textContent('#kAuditBtn')));
  await p.click('#kAuditBtn'); await p.waitForTimeout(600);
  const t = await p.evaluate(() => document.getElementById('kview').textContent);
  ok('점검을 부르면 세션 번호를 보냄', asked.length === 1 && asked[0].session === '1', JSON.stringify(asked));
  ok('판정·비율·다섯 가지 후보가 보임', /확인 필요/.test(t) && /85%/.test(t) && /요약이 없는 시간대 1/.test(t) && /쇠사슬/.test(t) && /할로런 신부/.test(t) && /심리학/.test(t) && /0412/.test(t), t.slice(0, 300));
  await p.click('text=📎 #9 >> nth=0'); await p.waitForTimeout(500);
  ok('📎 근거를 누르면 원문 줄이 열림', /쇠사슬 소리가 납니다/.test(await p.evaluate(() => document.body.innerText)));
  ok('오류 없음', !errs.length, errs.join(' / '));
  await b.close(); done();
})();
