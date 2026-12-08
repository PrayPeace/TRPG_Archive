// 🏁 완결한 방: 로비에서 "완결" 폴더로 모이고, 마스터면 이름 끝에 (완)을 붙여 저장. 방 안 마스터 도구에 완결 버튼
const { chromium } = require('playwright'); const { open, ok, done } = require('./harness.js');
const url = s => 'https://script.google.com/macros/s/ROOM' + s + '/exec';
(async () => {
  const b = await chromium.launch();
  const saves = [];
  const handle = (a, j, u) => {
    if (a === 'ver') return /done1/.test(u) ? { ok: true, ver: 'x', done: '2026-12-08' } : { ok: true, ver: 'x' };
    if (a === 'hubSave') { saves.push(j.rooms); return { ok: true, rooms: j.rooms }; }
    return null;
  };
  const { p, errs } = await open(b, { handle, viewport: { width: 420, height: 860 } });
  await p.waitForTimeout(1200);
  const rooms = [{ name: '질긴 결속', rule: 'coc', url: url('done1xxxxxx') }, { name: '관찰 책상', rule: 'coc', url: url('live2xxxxxx') }, { name: '펄프 유령의 집(완)', rule: 'coc', url: url('live3xxxxxx') }, { name: '트라이앵글', rule: 'triangle', url: url('live4xxxxxx') }];
  await p.evaluate(() => lobbyShow(false)); await p.waitForTimeout(600);
  await p.evaluate(rs => { L.hub = 'https://script.google.com/macros/s/ROOMlobby1/exec'; L.kt = 'KT'; L.rooms = rs; lobbyDraw(); return lobbyDoneCheck(); }, rooms);
  await p.waitForTimeout(500);
  const grid = await p.evaluate(() => [...document.querySelectorAll('#lGrid > .lb-app .lb-lb')].map(x => x.textContent));
  ok('진행 중인 방만 바깥에, 완결한 방은 "완결" 폴더 하나로', JSON.stringify(grid) === JSON.stringify(['관찰 책상', '트라이앵글', '완결 (2)', '설정']), JSON.stringify(grid));
  ok('마스터면 완결한 방 이름에 (완)을 붙여 저장 (이미 붙은 이름은 그대로)', saves.length === 1 && saves[0][0].name === '질긴 결속 (완)' && saves[0][2].name === '펄프 유령의 집(완)', JSON.stringify(saves));
  await p.evaluate(() => document.getElementById('lDoneFolder').click()); await p.waitForTimeout(400);
  const inF = await p.evaluate(() => [...document.querySelectorAll('#lSheet .lb-donegrid .lb-lb')].map(x => x.textContent));
  ok('폴더를 누르면 완결한 방들이 보임', inF.length === 2 && inF[0] === '질긴 결속 (완)', JSON.stringify(inF));
  await p.screenshot({ path: '/tmp/lobby_done.png' });
  ok('화면 오류 없음', !errs.length, errs.join(' | '));
  await b.close(); done();
})();
