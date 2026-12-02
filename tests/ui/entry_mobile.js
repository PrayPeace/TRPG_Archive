// 12-02: 처음 들어오는 친구 화면 (닉네임만 적고 입장, 방 주소·비밀번호 접기), 휴대폰 위쪽 저장 상태·참여자 칸 접기, 세션 기록의 서고 안내
const { chromium } = require('playwright'); const { open, ok, done, baseData } = require('./harness.js');
(async () => {
  const b = await chromium.launch();
  // ① 링크로 들어온 친구: 주소·비밀번호는 채워져 있고 접혀 있음, 닉네임만 적고 Enter
  {
    const { p, errs } = await open(b, { store: { t_name: '' }, session: { t_enter: '' } });
    await p.evaluate(() => { localStorage.removeItem('t_name'); cfg.name = ''; showJoin(); }); await p.waitForTimeout(150);
    const st = await p.evaluate(() => ({ open: $('jMore').open, sum: $('jMoreSum').textContent, url: $('jUrl').value, vis: $('jUrl').checkVisibility ? $('jUrl').checkVisibility({ contentVisibilityAuto: true }) && $('jUrl').getBoundingClientRect().height > 0 : true, focus: document.activeElement.id }));
    ok('링크로 들어오면 주소·비밀번호 칸은 접혀 있음', !st.open && !st.vis && /채워져/.test(st.sum), JSON.stringify(st));
    ok('처음엔 닉네임 칸에 커서', st.focus === 'jName', st.focus);
    await p.fill('#jName', '소금빵'); await p.press('#jName', 'Enter'); await p.waitForTimeout(800);
    ok('닉네임 + Enter로 바로 입장', await p.evaluate(() => !$('app').classList.contains('hide') && cfg.name === '소금빵'));
    ok('오류 없음', !errs.length, errs.join(' / '));
  }
  // ② 주소 없이 처음 연 사람: 칸이 펼쳐져 있고, 비어 있으면 무엇이 필요한지 알려 줌
  {
    const { p } = await open(b, { store: { t_url: '', t_pw: '', t_name: '' }, session: { t_enter: '', t_in: '' } });
    await p.evaluate(() => { localStorage.clear(); cfg.name = ''; cfg.pw = ''; showJoin(); }); await p.waitForTimeout(150);
    ok('주소가 없으면 칸이 펼쳐져 있음', await p.evaluate(() => $('jMore').open));
    await p.click('#jGo');
    ok('닉네임이 비면 닉네임을 달라고 함', /닉네임/.test(await p.textContent('#jMsg')));
    await p.fill('#jName', '소금빵'); await p.click('#jGo');
    ok('주소·비밀번호가 비면 그걸 달라고 함 (칸 펼침)', /방 주소와 비밀번호/.test(await p.textContent('#jMsg')) && await p.evaluate(() => $('jMore').open));
  }
  // ③ 휴대폰: 위쪽에 '내 말 저장됨', 참여자 칸은 접혀 있다가 눌러서 펼침
  {
    const handle = (a) => a === 'presence' || a === 'poll' ? null : null;
    const { p, errs } = await open(b, { viewport: { width: 380, height: 760 }, handle });
    await p.waitForTimeout(1200);
    await p.evaluate(() => { queue = []; sentOnce = true; sendErr = ''; sendState(); });
    const pill = await p.evaluate(() => ({ t: $('sendPill').textContent.trim(), hide: $('sendPill').classList.contains('hide'), y: $('sendPill').getBoundingClientRect().top }));
    ok('휴대폰 위쪽에 "내 말 저장됨"이 보임', !pill.hide && /저장됨/.test(pill.t) && pill.y < 200, JSON.stringify(pill));
    const shut = await p.evaluate(() => getComputedStyle($('whoList')).display);
    ok('휴대폰에선 참여자 목록이 접혀 있음', shut === 'none', shut);
    await p.click('#whoHead'); await p.waitForTimeout(100);
    ok('참여자 제목을 누르면 펼쳐짐', await p.evaluate(() => getComputedStyle($('whoList')).display !== 'none' && $('whoHead').getAttribute('aria-expanded') === 'true'));
    ok('휴대폰 가로 넘침 없음', await p.evaluate(() => document.documentElement.scrollWidth <= 381));
    ok('오류 없음', !errs.length, errs.join(' / '));
  }
  // ④ 넓은 화면에선 참여자 목록이 언제나 보임
  {
    const { p } = await open(b, {});
    await p.waitForTimeout(1000);
    ok('넓은 화면은 참여자 목록 그대로', await p.evaluate(() => getComputedStyle($('whoList')).display !== 'none'));
  }
  // ⑤ 세션 기록: 서고에 연결된 방이면 미리 알려 줌
  {
    const handle = (a) => a === 'data' ? Object.assign(baseData(), { archiveOn: '프레이피스' }) : a === 'sessions' ? { ok: true, sessions: [{ session: '1', count: 3 }] } : null;
    const { p } = await open(b, { handle });
    await p.waitForTimeout(1200);
    await p.evaluate(() => showTab('sum')); await p.click('#exportBtn'); await p.waitForTimeout(400);
    const t = await p.evaluate(() => (document.querySelector('.arcNote') || {}).textContent || '');
    ok('서고에 연결된 방은 세션 기록이 서고에도 올라간다고 미리 알려 줌', /서고에도 올라가요/.test(t) && /프레이피스님/.test(t), t);
  }
  {
    const { p } = await open(b, { handle: (a) => a === 'sessions' ? { ok: true, sessions: [{ session: '1', count: 3 }] } : null });
    await p.waitForTimeout(1200);
    await p.evaluate(() => showTab('sum')); await p.click('#exportBtn'); await p.waitForTimeout(400);
    ok('연결 안 된 방은 서고 안내 없음', await p.evaluate(() => !document.querySelector('.arcNote')));
  }
  await b.close(); done();
})();
