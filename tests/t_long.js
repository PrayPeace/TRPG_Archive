// 긴 세션 부하 시험 (12-02): 4시간 · 6명 · 실제 같은 말 빠르기로 쌓고, 5분마다 tick. 가상 시계로 AI 지연(한 번 25초)을 흉내 낸다.
// 확인: ① 한 번의 tick이 앱 스크립트 실행 한도(6분)에 넉넉히 들어오는지 ② 말이 하나도 빠지지 않고 요약되는지
//       ③ 칸(5만 자)·속성(9KB)·캐시(100KB) 한도를 넘지 않는지 ④ 끝나고 세션 기록을 만들 수 있는지
const { makeStore, exec, room, run, post, ok, done } = require('./lib.js');
const A = '1LLLLLLLLLLLLLLLLLLLLLLLLLLLLLLL';
const st = makeStore(); st.vclock = { t: Date.parse('2026-12-05T10:00:00Z') };
room(st, A, 'pwL');
const ex = () => exec(st, A);
const NAMES = ['키퍼', '철수', '영희', '민준', '서연', '하늘'];
run(ex(), "setConf('keeperName','키퍼')");
const SAY = ['그 문 열어 볼게요', '도서관에서 기록을 찾아봅니다 혹시 마을 지도 같은 게 있을까요', '이성 판정 굴릴게요 45 나왔습니다 성공', '아니 그건 좀 위험하지 않아요? 일단 밖에서 지켜보죠',
  '노인이 천천히 고개를 들며 말합니다 그날 밤 등대 불은 꺼지지 않았소', '네', '음', '목소리 들리세요?', '손전등을 비춰 계단 아래를 확인합니다', '수첩에 적힌 이름을 다시 읽어 봐요 엘리자베스 하트',
  '근력 대항 판정입니다', '총을 꺼내 들고 문 옆에 붙어요', '그럼 저는 경찰서로 갈게요 거기서 실종 신고를 확인해 볼게요', '하하 그건 너무했다'];
const HOURS = 4, PER_MIN = 14;               // 4시간, 1분에 14마디 (6명 합계, 녹취에서 흔한 빠르기)
const SLOW = process.env.SLOW ? +process.env.SLOW : 25000;
st.aiDelay = () => SLOW;                     // AI 한 번에 25초 (SLOW=60000 으로 느린 날 흉내)
// 줄거리 덧붙임을 실제처럼 길게 (구간마다 600자 안팎)
st.aiReply = (sys, text) => { if (!/"storyAdd"|storyAdd/.test(sys)) return ''; const ids = (text.match(/^#(\d+) [^:\n]{1,40}: /gm) || []).map(x => x.slice(1).split(' ')[0]); return JSON.stringify({ summary: '- 요약 ' + ids.map(i => '#' + i).join(' '), storyAdd: '탐사자들은 ' + '등대와 마을을 오가며 단서를 모았다. '.repeat(30), notes: null }); };
let uid = 0, maxTick = 0, ticks = 0, aiBefore = 0, aiMax = 0, longTicks = 0, errs = [];
const t0 = st.vclock.t, end = t0 + HOURS * 3600e3;
for (let m = 0; st.vclock.t < end; m++) {
  // 1분 동안 각자 브라우저가 30초마다 모아 보냄
  for (const half of [0, 1]) {
    const items = [];
    for (let i = 0; i < PER_MIN / 2; i++) { const n = uid++; items.push({ uid: 'u' + n, name: NAMES[(n * 7 + (n >> 3)) % 6], session: '1', t: new Date(st.vclock.t + i * 4000).toISOString(), text: SAY[(n * 5) % SAY.length] + ' ' + n }); }
    const r = post(ex(), { action: 'lines', pw: 'pwL', items });
    if (!r.ok) errs.push(r.error);
    st.vclock.t += 30000;
  }
  if ((m + 1) % 5 === 0) {                   // 5분 트리거
    const a = st.vclock.t; aiBefore = st.aiCalls || 0;
    try { run(ex(), 'tick()'); } catch (e) { errs.push('tick: ' + e.message); }
    const ms = st.vclock.t - a; ticks++; maxTick = Math.max(maxTick, ms); aiMax = Math.max(aiMax, (st.aiCalls || 0) - aiBefore);
    if (ms > 300000) longTicks++;
    st.vclock.t = a;                          // 트리거 실행 시간은 사람들이 말하는 시간과 겹친다
    // 밀린 걸 잇는 tickMore 트리거가 예약됐으면 1분 뒤 돌린다
    const more = st.triggers.filter(t => t.getHandlerFunction() === 'tickMore');
    if (more.length) { st.triggers = st.triggers.filter(t => !more.includes(t)); const b = st.vclock.t; try { run(ex(), 'tickMore()'); } catch (e) { errs.push('tickMore: ' + e.message); } maxTick = Math.max(maxTick, st.vclock.t - b); st.vclock.t = b; }
  }
}
// 세션 끝: 남은 것 마저 정리 (마지막 자동 정리 두 번)
for (let i = 0; i < 4; i++) { st.vclock.t += 5 * 60e3 + 10 * 60e3; const a = st.vclock.t; try { run(ex(), 'tick()'); } catch (e) { errs.push('tick: ' + e.message); } maxTick = Math.max(maxTick, st.vclock.t - a); }
const total = Number(run(ex(), 'totalLines()')), processed = Number(run(ex(), "getConf('processedId')"));
console.log(`말 ${uid}줄 · tick ${ticks}번 · 가장 긴 tick ${(maxTick / 1000).toFixed(0)}초 · tick 한 번 AI 최대 ${aiMax}번 · 전체 AI ${st.aiCalls}번`);
ok('4시간 동안 말 저장 오류 없음', errs.length === 0, errs.slice(0, 3).join(' / '));
ok('모든 말이 저장됨 (빠짐 없음)', total === uid, total + ' / ' + uid);
ok('세션이 끝나면 모든 말이 요약됨', processed === total, processed + ' / ' + total);
ok('가장 긴 tick도 5분 안 (실행 한도 6분에 여유)', maxTick <= 300000, (maxTick / 1000) + '초');
// 요약 구간이 모두 이어지는지: 요약 탭에 적힌 #번호를 모아 1..N이 다 있는지
const sums = run(ex(), "sheet(SH.SUM).getDataRange().getValues().slice(1).map(r => decS(r[3])).join('\\n')");
const seen = new Set((sums.match(/#(\d+)/g) || []).map(x => +x.slice(1)));
let miss = 0; for (let i = 1; i <= total; i++) if (!seen.has(i)) miss++;
ok('요약에 빠진 줄 없음 (가짜 AI가 받은 줄 번호로 확인)', miss === 0, miss + '줄 빠짐');
// 한도
const big = [];
for (const b of Object.values(st.books)) for (const sh of b.sheets) for (const r of sh.rows) for (const v of (r || [])) if (typeof v === 'string' && v.length > 40000) big.push(sh.name + ' ' + v.length);
ok('시트 칸이 한도(5만 자)의 80%를 넘지 않음', big.length === 0, big.slice(0, 3).join(', '));
const bigP = Object.entries(st.props).filter(([k, v]) => Buffer.byteLength(v) > 7000).map(([k, v]) => k + ' ' + Buffer.byteLength(v));
ok('스크립트 속성이 한 칸 한도(9KB)에 여유', bigP.length === 0, bigP.join(', '));
const bigC = Object.entries(st.cache).filter(([k, v]) => v.length > 80000).map(([k, v]) => k + ' ' + v.length);
ok('캐시가 한도(100KB)에 여유', bigC.length === 0, bigC.join(', '));
const story = run(ex(), 'storyText()');
console.log('누적 줄거리 ' + story.length + '자');
// 세션 기록 (내 스타일): 4시간짜리도 한 번에 만들 수 있는지
st.aiReply = (sys) => /세션 기록/.test(sys) ? JSON.stringify({ title: '긴 세션', pcs: ['토머스(철수): 의사.'], setting: '', glance: { one: '등대를 조사함', ending: '진행 중', mine: '', keys: '' }, body: '등대지기 실종 소식을 듣고 섬으로 건너옴.\n' + '-[선착장]-\n-노인이 맞이함.\n'.repeat(60), ending: '생환', epilogue: ['편지'], memo: { quotes: [] } }) : '';
const a = st.vclock.t;
const rec = post(ex(), { action: 'myRecord', pw: 'pwL', session: '1', me: '철수' });
ok('4시간 세션도 세션 기록을 만들 수 있음 (2분 안)', rec.ok && st.vclock.t - a < 120000, JSON.stringify(rec).slice(0, 160));
const sent = (st.lastAi || {}).text || '';
console.log('세션 기록 때 AI에 보낸 글 ' + sent.length + '자');
ok('세션 기록 때 AI에 보내는 글이 너무 길지 않음 (20만 자 아래)', sent.length < 200000, String(sent.length));
done();
