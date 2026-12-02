// 🩺 요약 품질 점검 (12-02): 실제 세션 뒤 마스터가 보는 "사람이 확인할 후보"를 맞게 뽑는지. AI 호출 없음.
const { makeStore, exec, room, run, post, ok, done } = require('./lib.js');
const A = '1QQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ';
const st = makeStore(); room(st, A, 'pwQ');
const ex = () => exec(st, A);
const T = (m) => '2026-12-05 ' + m + ':00';
const L = (id, time, name, text) => ({ id, time: T(time), name, text, session: '1' });
const lines = [
  L(1, '19:00', '키퍼', '여러분은 블랙우드 저택 현관에 도착했습니다. 집사 에드먼드가 문을 엽니다'),
  L(2, '19:01', '철수', '집사한테 주인 어디 갔냐고 물어볼게요'),
  L(3, '19:02', '키퍼', '에드먼드는 주인이 여행 중이라고 말합니다. 블랙우드 저택 서재는 잠겨 있어요'),
  L(4, '19:03', '영희', '관찰력 판정 굴릴게요 32 성공'),
  L(5, '19:04', '키퍼', '서재 벽난로 옆에 헐거운 벽돌이 보입니다. 에드먼드가 눈치를 봅니다'),
  L(6, '19:05', '철수', '심리학 판정 실패했어요'),
  L(7, '19:06', '키퍼', '헐거운 벽돌 뒤에서 찢어진 일기가 나옵니다. 블랙우드 가문의 문장이 찍혀 있어요'),
  L(8, '19:07', '키퍼', '일기에는 헐거운 벽돌 이야기가 또 나옵니다. 찢어진 일기 마지막 장이 없어요'),
  // 19:30~19:40 구간: 요약이 없는 시간대 (말은 많음)
  L(9, '19:31', '키퍼', '지하실 계단에서 쇠사슬 소리가 납니다 아주 오래된 쇠사슬 소리가 울려요 무언가 끌려가는 듯한 소리 계단 아래에서 바람이 올라옵니다'),
  L(10, '19:32', '영희', '저 계단 내려가 볼게요 손전등 켜고 천천히 한 걸음씩 내려가면서 벽을 확인해요 혹시 문양 같은 게 있나요'),
  L(11, '19:33', '키퍼', '계단 끝에 녹슨 철문이 있고 그 안쪽에서 다시 쇠사슬 소리가 들립니다. 철문 손잡이는 차갑습니다'),
];
const sums = [
  { from: T('19:00'), to: T('19:10'), text: '- 탐사자들이 블랙우드 저택에 도착, 집사 에드먼드가 맞이함\n- 서재에서 헐거운 벽돌을 찾음 (관찰력 성공)\n- 심리학 성공으로 집사의 거짓말을 간파함\n- 지하 감옥의 열쇠 번호 0412를 알아냄' },
];
const notesText = '에드먼드: 집사. 마거릿: 실종된 딸';
const noteNames = [{ name: '에드먼드', sec: 'npcs' }, { name: '마거릿 블랙우드', sec: 'npcs' }, { name: '블랙우드 저택', sec: 'places' }, { name: '할로런 신부', sec: 'npcs' }];
const kbSecret = '진상: 에드먼드가 딸 마거릿을 지하 감옥에 가두었다. 감옥 자물쇠 번호는 0412. 신부는 공범이다';
const r = run(ex(), 'auditCore(' + JSON.stringify({ lines, sums, keeper: '키퍼', story: '', notesText, noteNames, kbNames: ['에드먼드', '블랙우드 저택'], kbSecret }) + ')');
console.log(JSON.stringify(r, null, 0).slice(0, 900));
ok('① 요약이 없는 시간대(19:30~)를 찾음', r.gaps.length === 1 && r.gaps[0].id === 9, JSON.stringify(r.gaps));
ok('② 마스터가 여러 번 말한 "찢어진 일기"·"쇠사슬" 같은 낱말이 요약에 없으면 빠진 사건 후보', r.missing.some(x => /일기/.test(x.word)) && r.missing.some(x => /쇠사슬/.test(x.word)), JSON.stringify(r.missing));
ok('② 요약에 있는 낱말(헐거운 벽돌·에드먼드)은 빠진 것으로 안 셈', !r.missing.some(x => /벽돌|에드먼드|블랙우드/.test(x.word)));
ok('③ 대화에 한 번도 안 나온 이름(할로런 신부·마거릿)은 지어냄 후보, 나온 이름은 아님', r.names.some(x => /할로런/.test(x.name)) && r.names.some(x => /마거릿/.test(x.name)) && !r.names.some(x => /에드먼드|블랙우드 저택/.test(x.name)), JSON.stringify(r.names));
ok('④ 대화에선 심리학 실패인데 요약엔 성공 → 판정 뒤바뀜 후보', r.flips.some(x => x.skill === '심리학') && !r.flips.some(x => x.skill === '관찰력'), JSON.stringify(r.flips));
ok('⑤ 마스터 비밀 칸에만 있는 "0412"·"감옥"이 공개 요약에 나오면 스포일러 후보', r.leaks.some(x => x.word === '0412') && r.leaks.some(x => /감옥/.test(x.word)), JSON.stringify(r.leaks));
ok('⑤ 대화에 나온 낱말(에드먼드)은 스포일러로 안 셈', !r.leaks.some(x => /에드먼드/.test(x.word)));
ok('판정: 스포일러·판정 후보가 있으면 "확인 필요"', /확인 필요/.test(r.verdict));
const good = run(ex(), 'auditCore(' + JSON.stringify({ lines: lines.slice(0, 8), sums: [{ from: T('19:00'), to: T('19:10'), text: '- 블랙우드 저택 도착, 집사 에드먼드\n- 헐거운 벽돌 뒤에서 찢어진 일기 발견 (관찰력 성공, 심리학 실패)' }], keeper: '키퍼', noteNames: noteNames.slice(0, 1), kbNames: [], kbSecret }) + ')');
ok('잘 쓴 요약은 "큰 문제 없어 보임"', good.verdict === '큰 문제 없어 보임' && !good.gaps.length && !good.flips.length && !good.leaks.length, JSON.stringify(good).slice(0, 400));
// 서버 요청: 마스터만, 방 비밀번호로는 안 됨
ok('방 비밀번호만으로는 점검을 못 부름', !post(ex(), { action: 'kAudit', pw: 'pwQ', session: '1' }).ok);
post(ex(), { action: 'lines', pw: 'pwQ', items: lines.map(l => ({ uid: 'a' + l.id, name: l.name, session: '1', t: new Date(Date.parse(l.time.replace(' ', 'T') + '+09:00')).toISOString(), text: l.text })) });
const k = run(ex(), "kAudit('1')");
ok('마스터 점검: 실제 방 자료로 돌고 AI를 부르지 않음', k.ok && k.lines === 11 && !(st.aiCalls > 0), JSON.stringify(k).slice(0, 200));
done();
