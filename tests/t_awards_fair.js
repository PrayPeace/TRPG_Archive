// 시상식을 골고루 (.48): 플레이어마다 한 바퀴씩, 한 사람 최대 2개, 못 받은 사람 알림
const { makeStore, exec, room, run, ok, done } = require('./lib.js');
const st = makeStore(); const A = '1AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'; room(st, A, 'pwA');
const H = (p, t) => ({ player: p, title: t });
const list = [H('철수', 'a1'), H('철수', 'a2'), H('철수', 'a3'), H('철수', 'a4'), H('영희', 'b1'), H('민수 (토머스)', 'c1')];
const r = JSON.parse(run(exec(st, A), 'JSON.stringify(awardsBalance(' + JSON.stringify(list) + ', ["철수","영희","민수","지현"], 2, 10))'));
ok('한 바퀴씩 돌아가며 늘어놓음', r.list.map(h => h.title).join() === 'a1,b1,c1,a2', JSON.stringify(r.list.map(h => h.title)));
ok('한 사람 최대 2개', r.list.filter(h => h.player === '철수').length === 2);
ok('장면을 못 찾은 플레이어를 알려 줌', r.missing.join() === '지현', JSON.stringify(r.missing));
const r2 = JSON.parse(run(exec(st, A), 'JSON.stringify(awardsBalance(' + JSON.stringify(list) + ', [], 2, 3))'));
ok('플레이어 목록이 없어도 이름별로 고르게, 전체 개수 제한', r2.list.length === 3 && new Set(r2.list.map(h => h.player)).size === 3);
done();
