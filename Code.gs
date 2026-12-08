/****************************************************************
 * TRPG Archive — 구글 시트 스크립트
 *
 * ※ 이 스프레드시트는 마스터 구글 계정에만 두세요. 플레이어에게 시트를 공유하면
 *    마스터 전용 시트(키퍼자료·키퍼원문·키퍼기록·판정기록)가 그대로 보입니다.
 * ※ 방 비밀번호와 마스터 비밀번호는 반드시 서로 다르게 정하세요. (같으면 마스터 기능이 잠깁니다)
 * ※ 마스터 비밀번호는 10자 이상을 권합니다. 짧아도 동작하지만 화면과 실행 로그에 경고가 나옵니다.
 *
 * 1) 아래 네 줄에 키와 비밀번호를 넣는다. (따옴표 '' 안에)
 * 2) 위쪽 함수 선택에서 setup 을 고르고 ▶실행 (권한 허용). 새 방이면 아래 RULE 줄에서 룰을 먼저 고른다.
 *    (이미 쓰던 방에 코드를 새로 붙였다면 setup 대신 fixTrigger 를 한 번 실행해도 5분마다 자동 정리가 맞춰진다)
 *    코드를 새로 붙여 넣었을 때도 setup 을 한 번 실행한다. (기존 기록은 그대로 두고 빠진 칸만 채움)
 * 3) 배포 → 새 배포 → 웹 앱 / 실행: 나 / 액세스: 모든 사용자 → 배포.
 *    코드를 고친 뒤에는 배포 → 배포 관리 → 연필 → 버전: 새 버전 → 배포.
 * 4) (권장) 함수 선택에서 selfTest 를 고르고 ▶실행 → 실행 로그가 "결과: 모두 PASS"인지 확인한다.
 *    실제 구글 시트에서 "=1+1" 같은 글이 수식으로 바뀌지 않는지 등을 점검한다. 기존 기록은 건드리지 않는다. (맨 아래 설명 참고)
 *
 * ★ 라이브러리 방식 (권장, 11-20.15부터): 이 파일은 "🎲TRPG Archive 엔진" 프로젝트 하나에만 두고,
 *   방 시트(로비 포함)에는 저장소의 Room.gs(짧은 연결 코드)만 붙여 라이브러리 TRPG(HEAD 개발 모드)로 부른다.
 *   그러면 업데이트는 엔진의 이 파일만 바꿔 저장하면 끝 (방마다 붙이기·다시 배포 불필요). 키 네 줄도 엔진에만 넣는다.
 *   방 비밀번호는 방마다 설정 탭(roomPw)에 있고, 마스터 비밀번호는 아래 KEEPER_PW (로비 🔑로 바꾸면 방마다 설정 탭이 우선).
 ****************************************************************/
const CLAUDE_KEY   = '여기에_클로드_API_키';
const DEEPGRAM_KEY = '여기에_딥그램_API_키';
const ROOM_PW      = '방비밀번호';      // 플레이어 모두가 아는 비밀번호 (로비에서 방을 개설했거나 ⚙ 설정에서 바꿨으면 설정 탭의 값이 우선)
const KEEPER_PW    = '키퍼비밀번호';    // 마스터만 아는 비밀번호 (로비 ⚙ 설정에서 바꿨으면 그게 우선. 바꾼 뒤엔 여기를 고쳐도 소용없음)

// 새 방을 만들 때 어떤 룰로 진행할지 고른다 (아래 RULES의 이름 중 하나). 이미 만든 방은 마스터 탭에서 바꿀 수 있다.
const RULE = 'coc';
const RULES = {
  coc:       { abbr: 'CoC', name: '크툴루의 부름', pc: '탐사자', en: 'INVESTIGATOR', hint: '',
               gloss: '요그소토스, 틴달로스의 사냥개, 크툴루, 니알라토텝, 아자토스, 슈브니구라스, 네크로노미콘, 이성 판정' },
  triangle:  { abbr: 'TA', name: '트라이앵글 에이전시', pc: '요원', en: 'AGENT',
               hint: '이 세션은 트라이앵글 에이전시 룰이다. 플레이어 캐릭터는 "요원"이라 부른다. 룰 용어와 설정은 대화에 나온 것만 적고, 알고 있다고 짐작해서 보태지 마라. ',
               gloss: '트라이앵글 에이전시, 요원, 이상 현상' },
  unlimited: { abbr: 'UW', name: '언리미티드 월드', pc: '캐릭터', en: 'CHARACTER',
               hint: '이 세션은 언리미티드 월드 룰이다. 룰 용어와 설정은 대화에 나온 것만 적고, 짐작해서 보태지 마라. ',
               gloss: '언리미티드 월드' },
  shinobi:   { abbr: 'SG', name: '시노비가미', pc: '닌자', en: 'SHINOBI',
               hint: '이 세션은 시노비가미 룰이다. 플레이어 캐릭터는 "닌자"라 부른다. 비밀·사명·인연·감정·유파·닌법 같은 룰 용어는 대화에 나온 그대로 적고, 나오지 않은 설정은 보태지 마라. ',
               gloss: '시노비가미, 닌법, 유파, 비밀, 사명, 인연' },
  etc:       { abbr: 'ETC', name: '기타 TRPG', pc: '캐릭터', en: 'CHARACTER', hint: '', gloss: '' }
};
function ruleKey() { const k = String(getConf('rule') || RULE); return RULES[k] ? k : 'coc'; }
function R() { return RULES[ruleKey()]; }
function ruleInfo() { const r = R(); return { key: ruleKey(), name: r.name, pc: r.pc, en: r.en, list: Object.keys(RULES).map(k => ({ key: k, name: RULES[k].name })) }; }
// 스프레드시트(방) 이름 규칙: "🎲TRPG Archive · 룰약자 방이름" (예: 🎲TRPG Archive · CoC 질긴 결속)
function roomFileName(rule, name) { return '🎲TRPG Archive · ' + (RULES[rule] || RULES.coc).abbr + ' ' + String(name || '').trim(); }
// 완결한 방 이름 끝의 "(완)" (방 이름·서고로 보낼 때는 떼고 쓴다)
const DONE_MARK_RE = /\s*\(완\)\s*$/;
function bareRoomName(full) {
  const ab = Object.keys(RULES).map(k => RULES[k].abbr).join('|');
  return String(full || '').replace(/^\s*(?:🎲)?\s*TRPG Archive\s*[·\-]\s*/, '').replace(new RegExp('^(?:' + ab + ')\\s+'), '').replace(DONE_MARK_RE, '').trim();
}
// 지금 방의 이름을 규칙에 맞게 고친다 (setup·룰 바꾸기 때). 방 이름은 그대로, 앞부분과 룰 약자만 맞춘다
function fixRoomName() {
  try {
    const ss = SS(), cur = String(ss.getName() || '');
    const bare = bareRoomName(cur) || cur;
    // 로비 전용 시트(이름이 "로비"로 시작)는 룰 약자 없이 "🎲TRPG Archive · 로비"
    const want = /^로비/.test(bare) ? '🎲TRPG Archive · ' + bare : roomFileName(ruleKey(), bare);
    if (want !== cur) { ss.rename(want); Logger.log('방 이름을 바꿨어요: ' + cur + ' → ' + want); }
  } catch (e) { Logger.log('방 이름 바꾸기 실패: ' + e); }
}
function rl(t) { const pc = R().pc; return pc === '탐사자' ? t : String(t).replace(/탐사자/g, pc); }     // 프롬프트의 "탐사자"를 룰에 맞는 말로 (대화 원문에는 쓰지 않는다)

const MODEL = 'claude-sonnet-5-5';
// NPC·장소·단서 자동 정리와 "AI에게 다시 맡기기"에 쓰는 싼 모델. 정리 품질이 아쉬우면 이 줄을 MODEL 과 같게 바꾸면 된다.
const MODEL_LIGHT = 'claude-haiku-5-5';
// AI가 답하기 전에 속으로 생각하는 양. 생각한 글자도 출력 토큰으로 값을 낸다. 요약·정리·정정 같은 공개 기록 작업은 'medium'으로 둔다 (low는 요약 품질이 떨어져서 쓰지 않음. 마스터 도구는 적용 안 함).
// 더 아끼려면 'low', 예전처럼 하려면 '' (빈칸이면 보내지 않는다)
const AI_EFFORT = 'medium';
// 자동 요약을 건너뛰는 기준: 새 대화가 이 글자 수보다 적거나 마스터 발언이 없으면 이번 5분은 쉬고, 그래도 SUM_MAX_WAIT가 지나면 요약한다
const SUM_MIN_CHARS = 1500;
const SUM_MAX_WAIT = 9 * 60 * 1000;
const CODE_VER = '2026-12-09.49';          // 이 파일의 판. 화면(index.html)의 APP_VER와 같아야 한다 (다르면 마스터 탭에 알림이 뜬다)
const TZ = 'Asia/Seoul';

const SH = {
  CONF: '설정', LINES: '대화', SUM: '요약', NOTES: '정리', CHAR: '캐릭터', IMG: '이미지', STAGE: '요약대기', CSNAP: '캐릭터기록',
  // 아래 넷은 마스터 전용: 플레이어에게 가는 응답과 공개 기록용 AI(요약·정정·이미지 분석)는 절대 읽지 않는다
  KB: '키퍼자료', KSRC: '키퍼원문', KLOG: '키퍼기록', ROLLS: '판정기록',
  TOK: '토큰기록'
};
const SECTIONS = ['places', 'npcs', 'pcs', 'clues', 'handouts'];

const JOB_TTL = 7 * 60 * 1000;   // AI 작업 표시가 남아 있어도 이 시간이 지나면 끝난 것으로 본다 (스크립트 최대 실행 6분)
const WINDOW_LINES = 120;        // 요약 한 번에 보내는 최대 줄 수 (넘으면 이어서 다음 구간). AI 답이 길어지면 늦거나 잘리므로 작게 잡는다
const WINDOW_CHARS = 12000;       // 한 구간의 글자 수 상한 (묘사가 길면 줄 수가 적어도 여기서 끊어 나눠 처리한다)
const NOTES_Q_MAX = 150;         // 정리(NPC·장소·단서) 대기 최대 건수
const STORY_MAX = 3000;
const STORY_REF = 900;           // 요약 AI에 참고로 주는 누적 줄거리는 끝부분만 (길이와 호출 무게를 줄이려고)          // 누적 줄거리가 이보다 길어지면 AI가 한 번 줄여 쓴다
const KTOKEN_TTL = 12 * 3600 * 1000;   // 마스터 로그인 유지 시간
const K_FAIL_MAX = 20;                 // 10분 안에 비밀번호를 이만큼 틀리면
const K_LOCK_MS = 10 * 60 * 1000;      // 이 시간 동안 비밀번호 로그인을 잠근다 (이미 로그인한 마스터는 영향 없음)
const NOTE_CHUNK = 45000;        // 정리 JSON을 셀 하나(5만 자 제한)에 다 못 넣으면 아래 칸으로 나눠 저장

/* ───────────── 시트 머리글 ───────────── */
const HEADERS = {
  '오류기록': ['시각', '이름', '판', '오류'],
  '캐릭터기록': ['시각', '세션', '탭', '플레이어', '이름', '체력', '이성', '마력', '행운'],
  '키퍼자료': ['마스터 정리본 JSON (칸 A) · 마스터 전용', '마스터 정리본 JSON (칸 B) · 마스터 전용'],
  '키퍼원문': ['조각ID', '출처', '순번', '글자수', '본문', '추가 시각', '나눈 원래 조각'],
  '키퍼기록': ['ID', '시각', '초기화번호', '세션', '종류', '제목', '입력', '결과', '자료번호'],
  '판정기록': ['순번', '세션', '이름', '기술', '목표', '값', '결과', '원문'],
  '세션기록': ['세션', '입력 지문', '만든 때', '기록 JSON']
};
// 없으면 만들어서 돌려준다 (코드만 바꾸고 setup을 아직 안 돌린 경우에도 동작하게).
// 예전 버전이 만든 시트라 새로 생긴 칸의 머리글이 비어 있으면 채운다 (기존 내용은 건드리지 않는다).
const _ensured = {};
function ensureSheet(name) {
  const ss = SS();
  let s = ss.getSheetByName(name);
  const h = HEADERS[name];
  if (!s) {
    s = ss.insertSheet(name);
    s.getRange(1, 1, s.getMaxRows(), h.length).setNumberFormat('@');
    s.getRange(1, 1, 1, h.length).setValues([h]);
    _ensured[name] = true;
  } else if (!_ensured[name]) {
    _ensured[name] = true;
    const cur = s.getRange(1, 1, 1, h.length).getValues()[0];
    h.forEach((t, i) => { if (!String(cur[i] || '')) { s.getRange(1, i + 1, s.getMaxRows(), 1).setNumberFormat('@'); s.getRange(1, i + 1).setValue(t); } });
  }
  return s;
}
/* 시트에 글자를 쓸 때 수식으로 바뀌지 않게 한다 (이름·대사·탭 이름·로그·AI 답처럼 바깥에서 온 글자에 모두 적용).
 * =, +, -, @, ' 로 시작하는 글은 앞에 § 를 붙여 쓰고(enc), 읽을 때 그 § 를 뗀다(dec).
 *  - ' (작은따옴표)는 시트가 "글자로 넣으라"는 표시로 보고 떼어 버릴 수 있어서 함께 막는다.
 *  - 앞 글자를 지우지 않으니 "=철수"와 "철수"가 같은 이름이 되지 않고, 읽은 값은 언제나 쓴 값 그대로다.
 *  - "- 요약 줄"처럼 줄표로 시작하는 글도 붙인다. 시트에서 "- IMPORTDATA(...)"는 수식으로 읽힐 수 있어서 예외를 두지 않는다.
 *    (그래서 구글 시트를 직접 열면 그런 칸 앞에 § 가 보인다. 앱 화면에는 보이지 않는다)
 *  - 숫자·날짜처럼 보이는 글("0012", "1/2")이 바뀌지 않게 하는 것은 칸 형식(글자 '@')이 맡는다. 그래서 쓰기 전에 형식도 함께 지정한다.
 * 이게 없으면 방 비밀번호를 아는 사람이 이름 칸에 =IMPORTDATA(...) 같은 수식을 넣어 마스터 전용 시트를 밖으로 빼낼 수 있다.
 * 실제 구글 시트에서 이 규칙이 통하는지는 맨 아래 selfTest()를 한 번 실행해서 확인한다. */
const SAFE_MARK = '§';
// 방 비밀번호: 로비에서 개설한 방은 설정 탭의 roomPw, 아니면 Code.gs 맨 위 ROOM_PW
function roomPw() { try { const v = getConf('roomPw'); return v ? String(v) : ROOM_PW; } catch (e) { return ROOM_PW; } }
/* 마스터 비밀번호: 로비 ⚙ 설정에서 바꿨으면 설정 탭의 keeperPwH(소금+해시, 비밀번호 자체는 남기지 않는다)가 우선, 아니면 Code.gs 맨 위 KEEPER_PW */
function keeperHash() { try { const v = getConf('keeperPwH'); return v ? String(v) : ''; } catch (e) { return ''; } }
function keeperPwOk(p) {
  p = String(p == null ? '' : p);
  if (!p) return false;
  const h = keeperHash();
  if (!h) return p === KEEPER_PW;
  const i = h.indexOf(':');
  return i > 0 && sha(h.slice(0, i) + p) === h.slice(i + 1);
}
function keeperWeak() { return keeperHash() ? getConf('keeperWeak') === '1' : KEEPER_PW.length < 10; }
function enc(v) { return (typeof v === 'string' && /^[=+\-@§'\t\r\n]/.test(v)) ? SAFE_MARK + v : v; }
function dec(v) { return (typeof v === 'string' && v.charAt(0) === SAFE_MARK) ? v.slice(1) : v; }
function decS(v) { return dec(v == null ? '' : String(v)); }

/* ───────────── 설치 ───────────── */
// 자동 정리 트리거(5분마다)만 다시 건다. 다른 설정은 건드리지 않는다. 트리거만 바꾸고 싶을 때 이것만 실행해도 된다.
function fixTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => { const h = t.getHandlerFunction(); if (h === 'tick' || h === 'tickMore') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(5).create();
  Logger.log('자동 정리 트리거를 5분마다로 설정했어요');
}
// roomPwFirst: (라이브러리로 쓸 때) 방 시트의 연결 코드가 넘겨주는 이 방 비밀번호. 비어 있으면 건드리지 않는다
function setup(roomPwFirst) {
  const ss = SS();
  if (!ss) { Logger.log('여기는 시트가 없는 엔진 프로젝트예요. setup은 엔진에서 실행하지 말고, 각 방 시트의 Apps Script(Room.gs)에서 실행해 주세요. 엔진은 저장만 하면 돼요.'); return; }
  const make = (name, header) => {
    let s = ss.getSheetByName(name);
    if (!s) s = ss.insertSheet(name);
    if (s.getLastRow() === 0) s.appendRow(header);
    else header.forEach((h, i) => { if (!s.getRange(1, i + 1).getValue()) s.getRange(1, i + 1).setValue(h); });
    return s;
  };
  make(SH.CONF, ['키', '값']);
  fixRoomName();                                   // 방 이름을 "🎲TRPG Archive · 룰약자 방이름"으로 맞춘다
  const L = make(SH.LINES, ['번호', '시각', '세션', '이름', '말', '발언ID']);
  const M = make(SH.SUM, ['세션', '시작', '끝', '요약', '만든 시각', '구간키']);
  make(SH.NOTES, ['정리 JSON (자동, 칸 A)', '정리 JSON (자동, 칸 B)']);
  make(SH.STAGE, STAGE_HEADER);
  Object.keys(HEADERS).forEach(n => { const s = make(n, HEADERS[n]); s.getRange(1, 1, s.getMaxRows(), HEADERS[n].length).setNumberFormat('@'); });
  make(SH.CHAR, ['탭', '플레이어', '카드 JSON', '해시', '갱신', '초상화 주소', '초상화 원본']);
  make(SH.IMG, ['시각', '세션', '파일ID', '주소', '분석 JSON']);
  // 시각·세션·ID가 날짜/숫자로 자동 변환되지 않게 글자 형식으로 고정
  L.getRange('B:F').setNumberFormat('@');
  M.getRange('A:F').setNumberFormat('@');
  ss.getSheetByName(SH.IMG).getRange('A:B').setNumberFormat('@');
  ss.getSheetByName(SH.CONF).getRange('B:B').setNumberFormat('@');

  const defaults = {
    session: '1', processedId: '0', story: '', notesVer: '1', charVer: '1', imgVer: '1', sumVer: '1',
    glossary: (RULES[RULE] || RULES.coc).gloss, rule: RULE,
    charUrl: '', charMap: '[]', lastCharCheck: '0', keeperName: '', resetVer: '1', colors: '{}', corrections: '[]',
    colorVer: '1', job: '', pending: '', procStatus: '', notesSlot: 'A',
    notesQ: '', kbSlot: 'A', kbGen: '1', kVer: '1', ktokens: '[]', recap: '', awards: '', charLast: '{}', sessionAt: '0'
  };
  confLoad(true);
  Object.keys(defaults).forEach(k => { if (getConf(k) === null) setConf(k, defaults[k]); });
  const rp = typeof roomPwFirst === 'string' ? roomPwFirst.trim() : '';
  if (rp) { if (keeperPwOk(rp)) Logger.log('⚠ 방 비밀번호가 마스터 비밀번호와 같아서 넣지 않았어요'); else { setConf('roomPw', rp); Logger.log('방 비밀번호를 설정 탭에 넣었어요'); } }
  if (!readNotes()) writeNotes(emptyNotes());

  // 예전 대화 줄에 발언ID 채우기 (근거 원문 찾기용)
  const last = L.getLastRow();
  if (last >= 2) {
    const rv = getConf('resetVer') || '0';
    const v = L.getRange(2, 1, last - 1, 6).getValues();
    const f = v.map(r => [r[5] ? enc(decS(r[5])) : 'old' + rv + '-' + r[0]]);
    L.getRange(2, 6, last - 1, 1).setNumberFormat('@').setValues(f);
  }

  if (!_hosted) fixTrigger();                       // 엔진 방식이면 엔진의 tickAll이 돈다

  // 외부 요청·캐시 권한을 미리 받아 두기 위한 호출
  UrlFetchApp.fetch('https://api.anthropic.com', { muteHttpExceptions: true });
  roomCache().put('setup', '1', 60);
  SpreadsheetApp.flush();
  pwWarnings().forEach(w => Logger.log('⚠ ' + w));
  // 예전 버전에서 이 문서의 내부 탭을 캐릭터로 연결해 둔 것이 있으면 바로 끊는다
  try { const fixed = charLinkFix(); if (fixed.length) Logger.log('⚠ 앱 내부 탭이 캐릭터로 연결돼 있어서 끊고, 그 탭으로 만든 캐릭터 카드를 지웠어요: ' + fixed.join(', ')); }
  catch (e) { Logger.log('캐릭터 연결 점검을 건너뛰었어요: ' + String(e && e.message || e)); }
  Logger.log('설치 완료. 이제 웹 앱으로 배포(또는 새 버전으로 다시 배포)하세요.');
}

// 비밀번호 설정 점검 (값 자체는 어디에도 찍지 않는다)
function pwWarnings() {
  const w = [];
  if (keeperPwOk(roomPw())) w.push('방 비밀번호와 마스터 비밀번호가 같아요. 서로 다르게 바꾸지 않으면 마스터 기능을 쓸 수 없어요.');
  if ((!keeperHash() && KEEPER_PW === '키퍼비밀번호') || roomPw() === '방비밀번호') w.push('비밀번호가 처음 예시 그대로예요. Code.gs 맨 위에서 바꿔 주세요.');
  if (keeperWeak()) w.push('마스터 비밀번호가 10자보다 짧아요. 짧아도 동작은 하지만, 방 비밀번호를 아는 사람이 찍어 맞히기 쉬워지니 10자 이상을 권해요.');
  return w;
}

/* ───────────── 설정 저장소 (한 번 읽어서 실행 내내 씀) ───────────── */
let _conf = null;
function confSheet() { return SS().getSheetByName(SH.CONF); }
function confLoad(force) {
  if (_conf && !force) return _conf;
  const v = confSheet().getDataRange().getValues();
  _conf = {};
  for (let i = 1; i < v.length; i++) {
    const k = String(v[i][0]); if (!k || _conf[k]) continue;
    _conf[k] = { row: i + 1, val: decS(v[i][1]) };
  }
  return _conf;
}
function getConf(key) { const c = confLoad()[key]; return c ? c.val : null; }
function setConf(key, val) {
  val = val == null ? '' : String(val);
  pollStale();
  let c = confLoad()[key];
  if (!c) { confLoad(true); c = _conf[key]; }
  const s = confSheet();
  if (c) { s.getRange(c.row, 2).setValue(enc(val)); c.val = val; return; }
  const row = s.getLastRow() + 1;
  s.getRange(row, 1, 1, 2).setNumberFormat('@').setValues([[key, enc(val)]]);
  _conf[key] = { row, val };
}
/* 긴 글 (11-28 .38): 시트 칸 하나에는 5만 자까지만 들어가므로, 긴 글은 key, key#2, key#3 … 여러 칸에 나눠 담는다.
 * 대장 "앞부분이 잘려나가는 방지로 그리고 상한은 일단 없애" → 누적 줄거리는 길이 상한 없이 글자 그대로 남긴다. */
const CONF_PART = 40000;
function getConfLong(key) {
  let v = getConf(key) || '';
  for (let i = 2; i < 1000; i++) { const p = getConf(key + '#' + i); if (!p) break; v += p; }
  return v;
}
function setConfLong(key, val) {
  val = val == null ? '' : String(val);
  const parts = []; for (let i = 0; i < val.length; i += CONF_PART) parts.push(val.slice(i, i + CONF_PART));
  for (let i = parts.length; i >= 2; i--) setConf(key + '#' + i, parts[i - 1]);      // 뒤 칸부터 쓰고 첫 칸을 마지막에 (중간에 멈춰도 첫 칸은 예전 글 그대로)
  setConf(key, parts[0] || '');
  for (let i = Math.max(2, parts.length + 1); i < 1000; i++) { if (!getConf(key + '#' + i)) break; setConf(key + '#' + i, ''); }   // 예전에 더 길었으면 남은 칸을 비운다
}
function bump(key) { setConf(key, String(Number(getConf(key) || 0) + 1)); }
function confJson(key, fallback) { try { const v = getConf(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } }
function setJson(key, obj) { setConf(key, obj == null ? '' : JSON.stringify(obj)); }
function now() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }
function sheet(name) { return SS().getSheetByName(name); }

/* ───────────── 라이브러리로 써도 방끼리 섞이지 않게 ─────────────
 * 이 코드는 방 시트에 통째로 붙여도 되고, "엔진" 프로젝트 하나에 두고 방 시트에서 라이브러리(TRPG)로 불러도 된다.
 * 라이브러리로 쓰면 캐시와 스크립트 잠금은 모든 방이 같이 쓰므로, 캐시 이름 앞에 시트 ID를 붙인다. */
let _ssId = null;
