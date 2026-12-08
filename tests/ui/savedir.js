// 📁 세션 기록 저장 폴더 (.45): 고른 폴더에 바로 저장, 같은 이름은 덮지 않고 (2), 폴더가 없거나 허락이 없으면 다운로드로
const { chromium } = require('playwright'); const { open, ok, done, baseData } = require('./harness.js');
const rec = s => ({ ok: true, sess: s, date: '2026-11-2' + s, title: '등대', me: '대장', kp: 'KP: 달토끼', pcLine: '토머스(나)', pcs: [], glance: {}, body: '본문', ending: '진행 중.', epilogue: [], memo: {}, bms: [] });
(async () => {
  const b = await chromium.launch();
  const handle = (a, j) => { if (a === 'myRecord') return rec(j.session); if (a === 'data') return baseData(); if (a === 'sessions') return { ok: true, sessions: [{ session: '1', count: 10 }] }; return null; };
  const { p, errs } = await open(b, { handle });
  await p.waitForTimeout(1500);
  // 가짜 폴더 (브라우저 허락 창 없이): 파일 이름 → 내용
  await p.evaluate(() => {
    window.__files = {}; window.__perm = 'granted'; let saved = null;
    const fake = { name: '세션', queryPermission: async () => window.__perm, requestPermission: async () => window.__perm,
      getFileHandle: async (n, o) => { if (!(n in window.__files) && !(o && o.create)) throw new DOMException('없음', 'NotFoundError');
        return { createWritable: async () => { let buf = []; return { write: async x => buf.push(x), close: async () => { window.__files[n] = await new Blob(buf).text(); } }; } }; } };
    SaveDir.ok = true; SaveDir.get = async () => saved; SaveDir.set = async h => { saved = h; }; SaveDir.clear = async () => { saved = null; }; SaveDir.pick = async () => { saved = fake; return fake; };
    const o = window.saveBlob; window.__dl = []; window.saveBlob = (bl, n) => { window.__dl.push(n); };
  });
  await p.evaluate(() => showTab('sum')); await p.waitForTimeout(200);
  await p.click('#exportBtn'); await p.waitForTimeout(400);
  ok('저장 폴더 줄: 처음엔 없음', /없음/.test(await p.textContent('#myRec_dir')));
  await p.click('text=📁 저장 폴더 정하기'); await p.waitForTimeout(200);
  ok('폴더를 고르면 이름을 보여 줌', /세션/.test(await p.textContent('#myRec_dir')));
  await p.selectOption('#modalBody select', '1');
  await p.click('#myRec_txt'); await p.waitForFunction(() => Object.keys(window.__files).length === 1);
  await p.click('#myRec_txt'); await p.waitForFunction(() => Object.keys(window.__files).length === 2);
  const names = await p.evaluate(() => Object.keys(window.__files));
  ok('고른 폴더에 바로 저장, 같은 이름이면 (2)를 붙여 덮지 않음', /세션기록 1회차\.txt$/.test(names[0]) && /세션기록 1회차 \(2\)\.txt$/.test(names[1]) && (await p.evaluate(() => window.__dl.length)) === 0, JSON.stringify(names));
  ok('저장한 곳을 알려 줌', /📁 세션\\.*에 저장했어요/.test(await p.textContent('#modalBody')));
  await p.evaluate(() => { window.__perm = 'denied'; });
  await p.click('#myRec_txt'); await p.waitForFunction(() => window.__dl.length === 1);
  ok('허락하지 않으면 예전처럼 다운로드로', (await p.evaluate(() => Object.keys(window.__files).length)) === 2);
  await p.click('#myRec_dirOff'); await p.waitForTimeout(200);
  ok('해제하면 다시 다운로드 폴더', /없음/.test(await p.textContent('#myRec_dir')));
  ok('화면 오류 없음', !errs.length, errs.join(' | '));
  await b.close(); done();
})();
