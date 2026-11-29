// 📚 서고 연결 (마스터 도구): 지금 쓰는 연결 코드가 보이고 복사 버튼이 있음, 연결 안 된 방은 다른 방 코드를 채워 둠
const { chromium } = require('playwright'); const { open, ok, done, baseData } = require('./harness.js');
const CODE = 'https://script.google.com/macros/s/AKfyTESTseogo123/exec#' + 'k'.repeat(32);
(async () => {
  for (const linked of [true, false]) {
    const b = await chromium.launch();
    const handle = (a) => {
      if (a === 'data') return baseData();
      if (a === 'kArchive') return linked ? { ok: true, linked: true, code: CODE, me: '프레이피스', sent: {} } : { ok: true, linked: false, code: '', me: '', sent: {}, suggest: { code: CODE, me: '프레이피스' } };
      return null;
    };
    const { p, errs } = await open(b, { handle });
    await p.waitForTimeout(1200);
    await p.evaluate(() => { cfg.kt = 'KT1'; return kArcLoad(); }); await p.waitForTimeout(200);
    const s = await p.evaluate(() => ({ row: !document.getElementById('kArcNowRow').classList.contains('hide'), now: document.getElementById('kArcNow').value, inp: document.getElementById('kArcCode').value, me: document.getElementById('kArcMe').value, st: document.getElementById('kArcState').textContent }));
    if (linked) ok('연결된 방: 지금 쓰는 연결 코드가 칸에 그대로 보이고 복사 버튼', s.row && s.now === CODE && /연결됨/.test(s.st), JSON.stringify(s));
    else ok('연결 안 된 방: 코드 보기 칸은 숨기고, 다른 방 코드·주인 이름을 입력 칸에 채워 둠', !s.row && s.inp === CODE && s.me === '프레이피스' && /넣어 두었어요/.test(s.st), JSON.stringify(s));
    ok('페이지 오류 없음', !errs.length, errs.join(' | '));
    await b.close();
  }
  done();
})();
