/* 엔진 자동 배포에서 쓴다 (GitHub Actions). 12-02: 엔진이 Code.gs + engine/e01~e13 파일로 나뉜 뒤의 올리기 준비.
 * clasp pull로 받은 엔진 폴더에서
 *   ① Code.gs: 저장소 판으로 바꾸되 맨 위 키 네 줄은 엔진 값 그대로 (tools/engine-merge.js)
 *   ② 예전에 올린 eNN_*.gs는 지우고 저장소 engine/의 파일을 새로 넣음 (이름을 바꾸거나 뺀 파일이 남아 함수가 겹치지 않게)
 *   ③ .clasp.json에 filePushOrder를 적어 Code.gs → e01 → … → e13 순서로 올라가게 함 (앱 스크립트는 이 순서로 파일을 읽음)
 * 하나라도 이상하면 아무것도 올리지 않게 오류로 멈춘다. 키 값은 화면에 찍지 않는다.
 * 사용: node tools/engine-stage.js <엔진에서 받은 폴더> <저장소 폴더> */
const fs = require('fs'), path = require('path');
const { merge } = require('./engine-merge.js');
const PART = /^e\d\d_[A-Za-z0-9_]+\.(gs|js)$/;
function engineParts(repo) {
  const d = path.join(repo, 'engine');
  return fs.existsSync(d) ? fs.readdirSync(d).filter(f => PART.test(f)).sort() : [];
}
function stage(dir, repo) {
  const all = fs.readdirSync(dir);
  const codes = all.filter(f => /\.(gs|js)$/.test(f) && !PART.test(f) && /const CODE_VER\s*=/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  if (codes.length !== 1) throw new Error('엔진에서 Code.gs로 보이는 파일이 ' + codes.length + '개예요 (1개여야 함): ' + codes.join(', '));
  const code = codes[0], target = path.join(dir, code);
  const before = (fs.readFileSync(target, 'utf8').match(/const CODE_VER\s*=\s*'([^']*)'/) || [])[1] || '?';
  const merged = merge(fs.readFileSync(target, 'utf8'), fs.readFileSync(path.join(repo, 'Code.gs'), 'utf8'));
  const parts = engineParts(repo);
  if (!parts.length) throw new Error('저장소 engine/ 폴더에 엔진 파일이 없어요');
  // 같은 이름의 함수가 두 파일에 있으면 앱 스크립트에서 뒤 것이 앞 것을 덮어 버린다 → 올리기 전에 막는다
  const seen = {}, dup = [];
  [[code, merged]].concat(parts.map(f => [f, fs.readFileSync(path.join(repo, 'engine', f), 'utf8')])).forEach(([f, s]) => {
    (s.match(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm) || []).forEach(m => { const n = m.replace(/^(?:async\s+)?function\s+/, ''); if (seen[n] && seen[n] !== f) dup.push(n + ' (' + seen[n] + ', ' + f + ')'); seen[n] = f; });
  });
  if (dup.length) throw new Error('같은 이름의 함수가 여러 파일에 있어요: ' + dup.slice(0, 5).join(', '));
  fs.writeFileSync(target, merged);
  const removed = all.filter(f => PART.test(f));
  removed.forEach(f => fs.unlinkSync(path.join(dir, f)));
  parts.forEach(f => fs.copyFileSync(path.join(repo, 'engine', f), path.join(dir, f.replace(/\.js$/, '.gs'))));
  const cj = path.join(dir, '.clasp.json'), conf = fs.existsSync(cj) ? JSON.parse(fs.readFileSync(cj, 'utf8')) : {};
  conf.filePushOrder = [code].concat(parts);
  fs.writeFileSync(cj, JSON.stringify(conf));
  const after = (merged.match(/const CODE_VER\s*=\s*'([^']*)'/) || [])[1] || '?';
  return { code, before, after, parts, removed };
}
module.exports = { stage, engineParts };
if (require.main === module) {
  const [dir, repo] = process.argv.slice(2);
  try {
    const r = stage(dir, repo);
    console.log('엔진 ' + r.code + ': ' + r.before + ' → ' + r.after + ' (키 네 줄은 엔진 값 그대로) · 나눈 파일 ' + r.parts.length + '개 넣음' + (r.removed.length ? ' · 예전 것 ' + r.removed.length + '개 뺌' : ''));
  } catch (e) { console.error('::error::' + e.message); process.exit(1); }
}
