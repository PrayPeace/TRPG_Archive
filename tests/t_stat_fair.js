// 통계 상을 골고루 (.50): 한 사람 통계 상 2개까지, 못 받은 플레이어는 가장 돋보인 기록으로 상 하나 (화면 코드 js/keeper.js의 statAwards·statFair를 꺼내 시험)
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'keeper.js'), 'utf8');
const grab = name => { const i = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', i); for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && --d === 0) return src.slice(i, k + 1); } };
const withChar = p => p + (p === '프레이피스' ? ' (천소휘)' : p === '동백' ? ' (이나린)' : '');
eval(grab('statAwards') + '\n' + grab('statFair'));
let pass = 0, fail = 0; const ok = (l, v, x) => { v ? pass++ : fail++; console.log((v ? 'PASS ' : 'FAIL ') + l + (x ? '  ' + x : '')); };
// 관찰 책상: 네 통계 상이 모두 프레이피스에게 가던 경우
const st = { people: [
  { name: '프레이피스', chars: 52000, share: 52.2, lines: 1129, replies: 421, questions: 295, longest: 436, longestId: 1 },
  { name: '동백', chars: 47000, share: 47.8, lines: 1045, replies: 380, questions: 210, longest: 300, longestId: 9 },
  { name: '도학대사', keeper: true, chars: 90000 }], chars: [], rolls: { people: [] } };
const a = statAwards(st), by = n => a.filter(x => x.winner.startsWith(n));
ok('한 사람은 통계 상 2개까지', by('프레이피스').length === 2, JSON.stringify(a.map(x => x.title + '→' + x.winner)));
ok('다른 플레이어도 같은 개수만큼 (가장 돋보인 기록, 숫자 그대로)', by('동백').length === 2 && /\d/.test(by('동백')[0].text), JSON.stringify(by('동백')));
ok('마스터는 상을 받지 않음', !by('도학대사').length);
const one = statAwards({ people: [{ name: 'A', chars: 10, share: 100, lines: 3, replies: 0, questions: 0, longest: 10 }], chars: [], rolls: { people: [] } });
ok('혼자면 그대로', one.length === 1 && one[0].title === '수다왕');
console.log('\n합계: PASS ' + pass + ' / FAIL ' + fail); process.exit(fail ? 1 : 0);
