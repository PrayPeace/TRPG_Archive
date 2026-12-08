// 캐릭터 시트에서 초상화 고르기 (.47): 넓게 찾고, 조건부 IMAGE 장식은 빼고, 가장 크게 보이는 그림
const { makeStore, exec, room, run, ok, done } = require('./lib.js');
const st = makeStore(); const A = '1AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'; room(st, A, 'pwA');
const mk = `
function mockSheet(cells, imgs, merges){
  const R=60,C=45;
  const rng=(r,c,nr,nc)=>({
    getFormulas:()=>Array.from({length:nr},(_,i)=>Array.from({length:nc},(_,j)=>{const x=cells[(r+i)+','+(c+j)];return x&&x.f||'';})),
    getValues:()=>Array.from({length:nr},(_,i)=>Array.from({length:nc},(_,j)=>{const x=cells[(r+i)+','+(c+j)];return x&&x.img?{getContentUrl:()=>x.img}:'';})),
    getMergedRanges:()=>{const m=merges[r+','+c];return m?[{getRow:()=>r,getColumn:()=>c,getNumRows:()=>m[0],getNumColumns:()=>m[1]}]:[];},
    getRow:()=>r,getColumn:()=>c,getNumRows:()=>nr||1,getNumColumns:()=>nc||1});
  return {getLastRow:()=>R,getLastColumn:()=>C,getRange:(r,c,nr,nc)=>rng(r,c,nr||1,nc||1),getColumnWidth:()=>20,getRowHeight:()=>20,getImages:()=>imgs};
}`;
const t = (cells, imgs, merges) => JSON.parse(run(exec(st, A), mk + `;JSON.stringify(findPortraitSrc(mockSheet(${JSON.stringify(cells)}, ${imgs}, ${JSON.stringify(merges)})))`));
// 관찰 책상: 그림이 AM8(39열)에 셀 안 이미지
let r = t({ '8,39': { img: 'https://lh7-rt.googleusercontent.com/p' } }, '[]', {});
ok('31열 넘어 있는 셀 그림도 찾음', r && r.key === 'cell:R8C39' && /lh7-rt/.test(r.url), JSON.stringify(r));
// TA: 장식 IMAGE(IF 안) + 작은 셀 그림 아이콘 + 큰 병합 칸의 초상화
r = t({ '25,29': { f: '=IF($R$26<>0, IMAGE("https://drive.google.com/uc?id=deco"), IMAGE("https://x/y"))' }, '2,18': { img: 'https://lh3.googleusercontent.com/logo' }, '2,7': { img: 'https://lh3.googleusercontent.com/face' }, '56,2': { f: '=image("https://drive.google.com/uc?id=banner",2)' } }, '[]', { '2,7': [15, 9], '2,18': [2, 2], '56,2': [3, 20] });
ok('조건부 IMAGE 장식은 빼고 가장 큰 칸의 그림을 고름', r && r.key === 'cell:R2C7' && /face/.test(r.url), JSON.stringify(r));
r = t({}, '[{getUrl:()=>"",getWidth:()=>500,getHeight:()=>500},{getUrl:()=>"https://drive.google.com/x",getWidth:()=>100,getHeight:()=>100}]', {});
ok('띄운 이미지는 주소 있는 것만', r && r.key === 'https://drive.google.com/x', JSON.stringify(r));
ok('그림이 없으면 null', t({}, '[]', {}) === null);
ok('구글 그림 주소에만 토큰', run(exec(st, A), "[googleHost('https://lh7-rt.googleusercontent.com/a'), googleHost('https://lh3.googleusercontent.com/a'), googleHost('https://evil.com/lh3.googleusercontent.com'), googleHost('https://lh3.googleusercontent.com.evil.com/a')].join()") === 'true,true,false,false');
done();
