// 재고조사 앱 시험 — 가짜 Firebase(규칙 포함)로 실제 index.html · app.js · admin.js · style.css 를 휴대폰 여러 대로 돌려 봄
// 실행: NODE_PATH=/opt/node22/lib/node_modules PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node test/test.js [EXCELJS 경로]
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const { makeDb, PW } = require('./fakedb.js');
const ROOT = path.join(__dirname, '..'), OUT = process.env.OUT || '/tmp/invtest';
const EXCELJS = process.argv[2] || '/home/claude/emu/node_modules/exceljs/dist/exceljs.min.js';
fs.mkdirSync(OUT, { recursive: true });
const db = makeDb();
let fails = 0, passes = 0;
const ok = (c, m) => { if (c) { passes++; console.log('  ✓ ' + m); } else { fails++; console.log('  ✗ ' + m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };

async function phone(browser, name, vp, touch) {
  const ctx = await browser.newContext({ viewport: vp || { width: 360, height: 740 }, acceptDownloads: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul', hasTouch: !!touch, isMobile: !!touch });
  await ctx.exposeBinding('__fdb', (src, op, a) => db.call(op, a));
  await ctx.addInitScript(n => { window.__phone = n; }, name);
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.host === 'inv.test') {
      let p = u.pathname.replace(/^\/+/, '') || 'index.html';
      if (p === 'store.js') p = 'test/fake_store.js';
      if (p === 'hub/subul/att/sso.json') p = 'test/fixtures/sso.json';   // 수불서 사우나 소모품 양식 (허브 저장소 복사본)
      const f = path.join(ROOT, p);
      if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
      return route.fulfill({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    }
    if (u.host === 'cdn.jsdelivr.net' && u.pathname.includes('exceljs')) return route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(EXCELJS) });
    return route.abort();
  });
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', e => page.errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED/.test(m.text())) page.errs.push(m.text()); });
  await page.goto('https://inv.test/');
  page.ctx = ctx;
  return page;
}
const shot = (p, n, full) => p.screenshot({ path: path.join(OUT, n + '.png'), fullPage: !!full });
async function waitFor(p, fn, arg, ms) { try { await p.waitForFunction(fn, arg, { timeout: ms || 5000 }); return true; } catch (e) { return false; } }
const text = p => p.evaluate(() => document.body.innerText);

(async () => {
  const browser = await chromium.launch();

  console.log('1. 관리자 로그인 · 품목 넣기 · 회차 열기');
  const adm = await phone(browser, 'admin', { width: 1280, height: 900 });
  ok(await waitFor(adm, () => /진행 중인 재고조사가 없어요/.test(document.body.innerText)), '처음: 진행 중 회차 없음 안내');
  await adm.click('[data-admin-in]');
  await adm.fill('#pw', 'wrong'); await adm.click('[data-login]');
  ok(await waitFor(adm, () => /비밀번호가 맞지 않아요/.test(document.body.innerText)), '틀린 비밀번호 → 안내');
  await adm.fill('#pw', PW); await adm.click('[data-login]');
  ok(await waitFor(adm, () => /재고조사 · 관리자/.test(document.body.innerText)), '부소장 로그인 → 관리자 화면');
  await adm.click('[data-tab=items]'); await adm.click('[data-seed]');
  ok(await waitFor(adm, () => document.querySelectorAll('input[data-k=iname]').length === 110, null, 8000), '기본 품목 110개 (객실 76 · 사우나 34)');
  await adm.click('[data-tab=rounds]');
  await adm.selectOption('[data-k=ny]', '2026'); await adm.selectOption('[data-k=nm]', '11');
  await adm.click('[data-open-round]');
  ok(await waitFor(adm, () => /2026년 11월 월말 재고조사 · 진행/.test(document.body.innerText)), '2026-11 회차 열림');
  await adm.click('[data-tab=prog]'); await sleep(400);
  await shot(adm, 'a1_progress_empty');

  console.log('2. 하우스맨 휴대폰 (360px) — 객실');
  const hm = await phone(browser, 'hm');
  ok(await waitFor(hm, () => !!document.querySelector('[data-part="객실"]')), '근무자 첫 화면');
  await shot(hm, 'w1_home');
  await hm.click('[data-part="객실"]');
  ok(await waitFor(hm, () => /이름을 먼저/.test(document.getElementById('toast').textContent)), '이름 없으면 막힘');
  await hm.fill('#nm', '홍길순'); await hm.click('[data-part="객실"]');
  // 1/2: 객실 = 예전 '저장품 재고조사' 양식 화면이 먼저 (품목 칸 색 = 창고, 양식에 바로 적기)
  ok(await waitFor(hm, () => document.querySelectorAll('.form3 tr.fi').length > 50), '📋 객실 첫 화면 = 저장품 재고조사 양식 (' + await hm.evaluate(() => document.querySelectorAll('.form3 tr.fi').length) + '줄)');
  { const one = () => hm.evaluate(() => { const b = [...document.querySelectorAll('.ft')].filter(s => s.scrollWidth > s.parentElement.clientWidth || s.getClientRects().length > 1).map(s => s.textContent); return { bad: b, min: Math.min(...[...document.querySelectorAll('.ft')].map(s => parseFloat(getComputedStyle(s).fontSize))), cols: [...document.querySelectorAll('.ftab')].map(t => t.getBoundingClientRect().left).sort((a, b) => a - b).filter((x, i, L) => !i || x - L[i - 1] > 40).length, heads: [...document.querySelectorAll('.fbx')].map(t => t.querySelector('.fg b').textContent + ' ' + t.querySelectorAll('.ftab').length + '칸'), over: document.documentElement.scrollWidth - innerWidth }; });
    const vp0 = hm.viewportSize(); for (const [w, c] of [[1700, 4], [1280, 3], [820, 2], [vp0.width, 1]]) { await hm.evaluate(() => { const L = document.querySelectorAll('.ft'); L[3].innerHTML = '新 어메니티 펌프 WHITE(그로운)'; L[L.length - 1].innerHTML = '新 비닐봉투(110L/백색)'; }); await hm.setViewportSize({ width: w, height: vp0.height }); await sleep(350); const o = await one(); ok(!o.bad.length && o.cols === c && o.over <= 0, '📋 폭 ' + w + ': ' + c + '칸 · 이름 모두 한 줄 (가장 작은 글자 ' + o.min + 'px) ' + o.heads.join(' | ') + ' ' + o.bad.slice(0, 2)); await hm.screenshot({ path: path.join(OUT, 'form_' + w + '.png'), fullPage: true }); } }
  ok(await hm.evaluate(() => [...document.querySelectorAll('.fi')].every(r => { const q = r.querySelector('.fq').getBoundingClientRect(), u = r.querySelector('.fu'), b = u.getBoundingClientRect(); return u.textContent && b.left >= q.right && Math.abs((b.top + b.bottom) / 2 - (q.top + q.bottom) / 2) < 3 && u.scrollWidth <= u.clientWidth + 1; })), '📋 단위가 수량 바로 옆에 다 보임 ' + await hm.evaluate(() => [...new Set([...document.querySelectorAll('.fu')].map(u => u.textContent))].join(' · ')));
  ok(await hm.evaluate(() => { const c = [...document.querySelectorAll('.form3 .fg i')].map(td => getComputedStyle(td).backgroundColor); return c.length === 4 && new Set(c).size === 4; }), '📋 창고 네 곳 색이 모두 다름');
  { const fid = await hm.evaluate(() => document.querySelector('.form3 tr.fi').id.slice(3));
    await hm.fill('#it-' + fid + ' input.fq', '7'); await hm.press('#it-' + fid + ' input.fq', 'Enter');
    ok(await waitFor(hm, id => { const c = [...(window.__DB ? [] : [])]; return document.querySelector('#it-' + id).classList.contains('has'); }, fid, 4000), '📋 양식 재고량 칸에 바로 적기 → 칸이 초록'); 
    await hm.fill('#it-' + fid + ' input.fq', ''); await hm.press('#it-' + fid + ' input.fq', 'Tab'); await hm.waitForTimeout(1200); }
  { const d = db.docs.get('inv_items/r003'); hm.__old = d.name; await adm.evaluate(() => window.__fdb('write', { uid: 'Fz4T5ZzIxShOdVkNpF9gzMmOLED2', path: 'inv_items/r003', data: { name: '新 어메니티 펌프 WHITE(그로운)' }, merge: true })); await sleep(900); }
  await hm.evaluate(() => { window.print = () => {}; }); await hm.click('[data-pform]'); await sleep(200);
  await hm.setViewportSize({ width: 733, height: 1000 }); await hm.emulateMedia({ media: 'print' });   // A4 안쪽 194mm
  const pr = await hm.evaluate(() => ({ n: document.querySelectorAll('#print tr:not(.g)').length === document.querySelectorAll('.fi').length, g: document.querySelectorAll('#print tr.g').length, long: (x => ({ t: x.textContent, s: parseFloat(getComputedStyle(x).fontSize), w: x.scrollWidth, c: x.clientWidth }))(document.querySelectorAll('#print td.m')[2]), cut: [...document.querySelectorAll('#print td.m')].filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.textContent) }));
  const pdf = await hm.pdf({ path: path.join(OUT, '객실_재고조사_인쇄.pdf'), preferCSSPageSize: true, printBackground: true }); const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  ok(pages === 1 && pr.n && pr.g === 4, '🖨 근무자 인쇄: A4 ' + pages + '장 · 품목 모두 · 창고 4곳');
  ok(!pr.cut.length, '🖨 인쇄 이름 안 잘림 (긴 이름 포함) ' + pr.cut); ok(/WHITE\(그로운\)/.test(pr.long.t) && pr.long.s >= 8.5, '🖨 긴 이름 글자 ' + JSON.stringify(pr.long)); await adm.evaluate(o => window.__fdb('write', { uid: 'Fz4T5ZzIxShOdVkNpF9gzMmOLED2', path: 'inv_items/r003', data: { name: o }, merge: true }), hm.__old); await hm.emulateMedia({ media: 'screen' }); await hm.setViewportSize({ width: 360, height: 740 }); await hm.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await hm.click('.wlegs [data-jump=f7]'); await sleep(900); ok(await hm.evaluate(() => { const a = document.getElementById('wh-f7').getBoundingClientRect().top, b = document.querySelector('.stick').getBoundingClientRect().bottom; return a >= b - 1 && a < innerHeight; }), '📋 위 창고 이름 누르면 그 창고로'); await hm.evaluate(() => scrollTo(0, 0));
  await shot(hm, 'w1b_form');
  await hm.click('[data-go="wh"]');
  ok(await waitFor(hm, () => document.querySelectorAll('[data-wh]').length === 4), '창고 4곳 (기타 없음)');
  const t1 = await text(hm);
  ok(!/생수/.test(t1), '생수 없음');
  await shot(hm, 'w2_warehouses');
  await hm.click('[data-wh=b4]');
  ok(await waitFor(hm, () => /핸드타올\(미화\)/.test(document.body.innerText)), '핸드타올(미화) → 지하4층 소모품 창고');
  const sheets = await hm.evaluate(() => [...document.querySelectorAll('.item .nm')].filter(e => /^시트/.test(e.textContent)).length);
  ok(sheets === 1, '시트 하나로 통일');
  // ＋ 3번 → 3, 입력칸에 12
  const first = await hm.evaluate(() => document.querySelector('.item').id.slice(3));
  for (let i = 0; i < 3; i++) await hm.click('#it-' + first + ' [data-d="1"]');
  ok(await waitFor(hm, id => document.querySelector('#it-' + id + ' .qty').value === '3', first), '＋ 세 번 → 3');
  ok(await waitFor(hm, id => /저장됨/.test(document.querySelector('#it-' + id + ' .state').textContent), first, 6000), '서버 저장 확인 뒤 ✓ 저장됨');
  const ins = await hm.$$('input.qty');
  await ins[1].fill('12'); await ins[1].press('Enter');
  ok(await waitFor(hm, () => document.activeElement && document.activeElement.classList.contains('qty') && [...document.querySelectorAll('input.qty')].indexOf(document.activeElement) === 2), 'Enter → 다음 칸으로');
  await hm.keyboard.type('7'); await hm.keyboard.press('Tab');
  ok(await waitFor(hm, () => document.querySelectorAll('.item.has').length >= 3, null, 6000), '세 품목 입력됨');
  // 11/7 수정: ＋ 했다가 − 로 내리면 '안 셈'으로 돌아가야 함
  const hd = () => hm.evaluate(() => document.getElementById('head').textContent.replace(/\s+/g, ' '));
  const h0 = await hd();
  const six = await hm.evaluate(() => document.querySelectorAll('.item')[6].id.slice(3));
  await hm.click('#it-' + six + ' [data-d="1"]'); await hm.click('#it-' + six + ' [data-d="-1"]');
  ok(await waitFor(hm, id => document.querySelector('#it-' + id + ' .qty').value === '0', six), '＋ → − : 0 (재고 0개로 센 것)');
  await hm.click('#it-' + six + ' [data-d="-1"]');
  ok(await waitFor(hm, id => document.querySelector('#it-' + id + ' .qty').value === '' && !document.querySelector('#it-' + id).classList.contains('has'), six), '0 에서 − 한 번 더 → 빈 칸 (안 셈)');
  await sleep(1500);
  ok((await hd()) === h0, '진행률이 원래대로 (' + h0.trim() + ')');
  // 저장된 품목을 지우기: 칸 비우기
  const seven = await hm.evaluate(() => document.querySelectorAll('.item')[7].id.slice(3));
  await hm.locator('#it-' + seven + ' .qty').fill('5'); await hm.locator('#it-' + seven + ' .qty').press('Tab');
  ok(await waitFor(hm, id => /저장됨/.test(document.querySelector('#it-' + id + ' .state').textContent), seven, 6000), '5 저장됨');
  await hm.locator('#it-' + seven + ' .qty').fill(''); await hm.locator('#it-' + seven + ' .qty').press('Tab');
  ok(await waitFor(hm, id => /안 셈으로 되돌림/.test(document.querySelector('#it-' + id + ' .state').textContent), seven, 6000), '칸을 비우면 → 안 셈으로 되돌림 (서버 저장 확인)');
  const recs = [...db.docs.entries()].filter(([k, d]) => k.startsWith('inv_counts/') && d.item === seven).map(([k, d]) => d).sort((a, b) => a.clientAt.__ts - b.clientAt.__ts);
  ok(recs.length === 2 && recs[0].qty === 5 && recs[1].qty === null, '기록은 쌓기: 5 → 지움(null) 두 줄');
  await shot(hm, 'w3_count_b4');
  // 관리자 화면에 실시간 반영
  ok(await waitFor(adm, () => /입력한 사람: 홍길순/.test(document.body.innerText), null, 6000), '관리자 화면에 실시간 반영 (입력한 사람)');

  console.log('3. 오프라인 입력 → 다시 열기 → 자동 전송');
  ok(await waitFor(hm, () => { const st = window.__inv.state(); return !Object.keys(st.drafts).length && Object.values(st.cnt).every(c => !c.pending); }, null, 6000), '끊기 전: 모두 서버 저장됨');
  await hm.evaluate(() => { window.__offline = true; });
  const ins2 = await hm.$$('input.qty');
  await ins2[3].fill('44'); await ins2[3].press('Tab'); await sleep(1200);
  ok(await waitFor(hm, () => /휴대폰에 보관됨/.test(document.body.innerText)), '끊김: "휴대폰에 보관됨 · 보내는 중" 표시');
  const before = [...db.docs.keys()].filter(k => k.startsWith('inv_counts/')).length;
  await hm.reload(); await sleep(300);
  await hm.evaluate(() => { window.__offline = false; });
  ok(await waitFor(hm, () => !!document.querySelector('.item')), '다시 열기 → 보던 창고 목록으로 바로 돌아옴');
  await sleep(1500);
  const after = [...db.docs.keys()].filter(k => k.startsWith('inv_counts/')).length;
  ok(after === before + 1, '다시 열고 연결되자 대기 기록 자동 전송 (' + before + ' → ' + after + ')');
  const has44 = [...db.docs.values()].some(d => d.qty === 44);
  ok(has44, '보관했던 44 가 서버에 들어감');

  console.log('4. 사우나 — 근무자 \'사우나 재고조사\' 버튼 (12/11 다시 살림) + 결산 표 \'당월재고 (입력)\' 칸 34개');
  const sn = await phone(browser, 'sauna');
  await waitFor(sn, () => !!document.querySelector('[data-part]'));
  ok(await sn.locator('[data-part="사우나"]').count() === 1, '근무자 첫 화면에 \'사우나 재고조사\' 버튼 다시 있음');
  await sn.fill('#nm', '이나'); await sn.press('#nm', 'Tab'); await sn.click('[data-part="사우나"]');
  ok(await waitFor(sn, () => document.querySelectorAll('.item').length === 34), '사우나 재고조사: 34개 품목');
  ok(/락카키밴드/.test(await text(sn)), '추가 품목도 (락카키밴드)');
  await sn.click('[data-go=home]'); await sleep(300);
  await sn.fill('#nm', '이나'); await sn.press('#nm', 'Tab');
  ok(await sn.locator('[data-sv]').count() === 0, '12/14: 첫 화면에 사우나 결산 · 구매신청서 버튼 없음 (허브 미화/사우나로 옮김)');
  await sn.goto('https://inv.test/?go=settle&from=cs');
  ok(await waitFor(sn, () => document.querySelectorAll('input[data-k=sq]').length === 34, null, 8000), '사우나 결산: 당월재고 입력 칸 34개');
  ok(/락카키밴드/.test(await text(sn)), '추가 품목도 결산 표에 (락카키밴드)');
  // 11월 결산 엑셀의 당월재고 (예시)
  const SAMPLE = [43, 63, 0, 0, 29, 43, 18, 35, 44, 13, 15, 14, 3, 0, 52, 8, 18, 2, 300, 320, 2, 0, 14, 13, 9, 8, 8, 17, 0, 10, 0, 0, 0, 0];
  for (let i = 0; i < 34; i++) { const c = sn.locator('input[data-k=sq]').nth(i); await c.fill(String(SAMPLE[i])); await c.press('Tab'); }
  await sn.evaluate(() => document.activeElement.blur()); await sleep(1500);
  await shot(sn, 'w4_sauna');
  const sRows = [...db.docs.entries()].filter(([k, d]) => k.startsWith('inv_counts/') && d.part === '사우나');
  ok(sRows.length === 34, '서버에 사우나 34줄 (' + sRows.length + ')');
  ok(sRows.every(([, d]) => d.by === '이나'), '입력한 사람 = 근무자 이름 (이나)');
  ok(await waitFor(sn, () => [...document.querySelectorAll('input[data-k=sq]')].map(i => i.value).join(',') === '43,63,0,0,29,43,18,35,44,13,15,14,3,0,52,8,18,2,300,320,2,0,14,13,9,8,8,17,0,10,0,0,0,0', null, 5000), '입력한 재고가 표에 그대로');
  ok(await sn.locator('[data-go=exit]').count() === 1, '?go= 로 열면 ‹ 뒤로 = 허브 · 근무자 앱으로');
  await sn.goto('https://inv.test/');

  console.log('5. 권한 (보안 규칙)');
  const deny1 = await sn.evaluate(() => window.__fdb('write', { uid: 'anon-sauna', path: 'inv_items/hack', data: { name: 'x' } }));
  ok(deny1 && deny1.denied, '근무자 → 품목 쓰기 거절');
  const deny2 = await sn.evaluate(() => window.__fdb('query', { uid: 'anon-sauna', c: 'inv_buy' }));
  ok(deny2 && !deny2.denied, '근무자 → 구매신청서 읽기 됨 (v46, 사우나 근무자가 보고 고침)');
  const deny2b = await sn.evaluate(() => window.__fdb('write', { uid: 'anon-sauna', path: 'inv_rounds/2026-11', data: { status: '마감' }, merge: true }));
  ok(deny2b && deny2b.denied, '근무자 → 회차 마감 · 상태 바꾸기 거절');
  const deny2c = await sn.evaluate(() => window.__fdb('write', { uid: 'anon-sauna', path: 'inv_buy/2026-11', data: { hack: 1 }, merge: true }));
  ok(deny2c && deny2c.denied, '근무자 → 구매신청서에 다른 칸 쓰기 거절');
  const deny3 = await sn.evaluate(() => window.__fdb('write', { uid: 'anon-sauna', path: 'inv_counts/x1', data: { round: '2026-11', part: '사우나', item: 's01', qty: -3, by: '이나', at: { __server: 1 }, clientAt: { __ts: 1 }, uid: 'anon-sauna' } }));
  ok(deny3 && deny3.denied, '음수 수량 거절');
  const deny4 = await sn.evaluate(() => window.__fdb('write', { uid: 'anon-sauna', path: 'inv_counts/x2', data: { round: '2026-11', part: '사우나', item: 's01', qty: 3, by: '이나', at: { __server: 1 }, clientAt: { __ts: 1 }, uid: 'someone-else' } }));
  ok(deny4 && deny4.denied, '남의 uid 로 쓰기 거절');
  const deny5 = await sn.evaluate(() => window.__fdb('write', { uid: 'anon-sauna', path: 'days/2026-11-07', data: { x: 1 } }));
  ok(deny5 && deny5.denied, '다른 앱 경로(days) 쓰기 거절');
  const anyCount = [...db.docs.keys()].find(k => k.startsWith('inv_counts/'));
  const deny6 = await sn.evaluate(p => window.__fdb('write', { uid: 'anon-sauna', path: p, data: { qty: 1 }, merge: true }), anyCount);
  ok(deny6 && deny6.denied, '근무자 → 기록 고치기 거절 (쌓기만)');

  console.log('6. 관리자 — 사우나 결산 · 구매신청서 · 객실 조사표');
  await adm.click('[data-tab=prog]');
  ok(await waitFor(adm, () => /객실 재고조사/.test(document.body.innerText)), '진행 현황 열림');
  ok(/사우나 재고조사/.test(await text(adm)) && /34 \/ 34/.test((await text(adm)).replace(/\s+/g, ' ')), '진행 현황에 \'사우나 재고조사\' 카드 다시 · 34/34');
  await shot(adm, 'a2_progress', true);
  await adm.evaluate(() => window.__invAdm._test.tab('settle'));
  ok(await waitFor(adm, () => /첫 달이라/.test(document.body.innerText)), '첫 달: 전월이월 직접 입력 안내');
  // 11월 결산 엑셀의 전월이월 · 당월입고 (탕의자 20/0, 드라이기 3/10)
  const CARRY = [30, 40, 0, 0, 32, 27, 33, 32, 28, 32, 41, 14, 1, 0, 69, 3, 23, 2, 100, 400, 2, 0, 16, 20, 9, 8, 9, 17, 0, 3];
  const INB = [42, 42, 0, 0, 20, 30, 10, 16, 32, 0, 0, 30, 5, 0, 20, 5, 0, 5, 390, 100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10];
  for (let i = 0; i < 30; i++) {
    if (CARRY[i]) { const c = adm.locator('input[data-k=carry]').nth(i); await c.fill(String(CARRY[i])); await c.press('Tab'); }
    if (INB[i]) { const c = adm.locator('input[data-k=inb]').nth(i); await c.fill(String(INB[i])); await c.press('Tab'); }
  }
  await adm.evaluate(() => document.activeElement.blur()); await sleep(1500);
  const outs = await adm.evaluate(() => [...document.querySelectorAll('table.t tbody tr')].map(tr => { const i = tr.children[5].querySelector('input'); return i ? i.value : tr.children[5].textContent.trim(); }));
  ok(outs[0] === '29' && outs[1] === '19', '출고 자동: 엠케어 스킨 29 · 로션 19 (엑셀과 같음)');
  ok(outs[23] === '7', '사우나탕의자 출고 7 (엑셀에서 빠졌던 출고)');
  ok(outs[29] === '3', '헤어드라이기 출고 3 (엑셀에서 빠졌던 출고)');
  { const c = adm.locator('input[data-k=sq]').nth(31); await c.fill('6'); await c.press('Tab'); await sleep(800); }
  const lastS = [...db.docs.values()].filter(d => d.part === '사우나' && d.item === 's32').pop();   // 마지막에 쌓인 줄
  ok(lastS && lastS.qty === 6 && /소장/.test(lastS.by), '관리자도 결산 표에서 재고 입력 (by ' + (lastS && lastS.by) + ')');
  { const c = adm.locator('input[data-k=sq]').nth(31); await c.fill(''); await c.press('Tab'); await sleep(800); }
  ok(await adm.evaluate(() => window.__invAdm._test.settleRows(window.__invAdm._test.round())[31].q === undefined), '칸 비우면 \'안 셈\'으로 돌아감');
  ok(outs[18] === '190' && outs[19] === '180', '거품타올 남 190 · 여 180');
  { const c = adm.locator('input[data-k=sout]').nth(23); await c.fill('5'); await c.press('Tab'); await sleep(800);
    const r = await adm.evaluate(() => { const o = window.__invAdm._test.settleRows(window.__invAdm._test.round())[23]; return [o.out, o.q, o.c.v + o.b.v]; });
    ok(r[0] === 5 && r[1] === r[2] - 5, '당월출고 직접 고치기 → 재고 = 이월 + 입고 − 출고 (' + r.join('/') + ')'); }
  await shot(adm, 'a3_settle');
  let dl = adm.waitForEvent('download'); await adm.click('[data-xls=settle]'); dl = await dl;
  const f1 = path.join(OUT, dl.suggestedFilename()); await dl.saveAs(f1);
  ok(fs.existsSync(f1), '결산 엑셀 내려받기: ' + dl.suggestedFilename());

  await adm.evaluate(() => window.__invAdm._test.tab('buy'));
  await waitFor(adm, () => document.querySelectorAll('input[data-k=bq]').length === 34);
  const BUY = { 0: 20, 1: 20, 6: 10, 7: 16, 18: 200, 19: 100 };
  for (const k of Object.keys(BUY)) { const c = adm.locator('input[data-k=bq]').nth(+k); await c.fill(String(BUY[k])); await c.press('Tab'); }
  await adm.evaluate(() => document.activeElement.blur()); await sleep(800);
  await adm.click('[data-bs=g][data-id=s19]');
  ok(await waitFor(adm, () => document.querySelectorAll('.pf tr.g').length === 1, null, 5000), '긴급 표시 → 신청서 초록 줄');
  ok(await waitFor(adm, () => document.querySelectorAll('.pf tbody tr.gray').length === 25 && document.querySelectorAll('.pf tbody tr').length === 34), '발주수량 0 = 회색 25줄 (1/2 PDF 양식)');
  ok(/6개 품목 신청/.test(await text(adm)), '6개 품목 신청');
  await shot(adm, 'a4_buy');
  dl = adm.waitForEvent('download'); await adm.click('[data-xls=buy]'); dl = await dl;
  const f2 = path.join(OUT, dl.suggestedFilename()); await dl.saveAs(f2);
  ok(fs.existsSync(f2), '구매신청서 엑셀: ' + dl.suggestedFilename());
  // 인쇄 → PDF (인쇄 창 대신 같은 화면을 PDF 로)
  await adm.evaluate(() => { window.print = () => { window.__printed = document.getElementById('print').innerHTML.length; }; });
  await adm.click('[data-print=buy]'); await sleep(200);
  ok(await adm.evaluate(() => window.__printed > 1000), '인쇄 버튼 → 인쇄용 신청서 준비');
  await adm.evaluate(() => { const p = document.getElementById('print'); p.innerHTML = document.querySelector('.pscale').innerHTML; document.body.classList.add('printing'); });
  await adm.emulateMedia({ media: 'print' });
  await adm.pdf({ path: path.join(OUT, '사우나_구매신청서_시험.pdf'), format: 'A4', printBackground: true, margin: { top: '8mm', bottom: '8mm', left: '8mm', right: '8mm' } });
  await adm.emulateMedia({ media: 'screen' }); await adm.evaluate(() => { document.body.classList.remove('printing'); document.getElementById('print').innerHTML = ''; });
  ok(fs.existsSync(path.join(OUT, '사우나_구매신청서_시험.pdf')), 'A4 PDF 만들어짐');

  // 수불서 앱(허브)에 끼우는 화면 ?embed=buy|settle — 탭 머리 없이 그 화면만 + 높이 알림
  ok(!(await adm.locator('nav.tabs [data-tab=settle], nav.tabs [data-tab=buy]').count()), '관리자 탭에서 사우나 결산 · 구매신청서 빠짐 (수불서 앱으로 옮김)');
  await adm.click('[data-tab=prog]'); await sleep(300);
  ok(await adm.locator('a[href="../hub/subul/#inv-settle"]').count() > 0, '진행 현황에 수불서 앱 결산 바로가기');
  const emb = await adm.ctx.newPage(); emb.errs = []; emb.on('pageerror', e => emb.errs.push(e.message));
  await emb.goto('https://inv.test/?embed=buy');
  ok(await waitFor(emb, () => document.querySelectorAll('input[data-k=bq]').length === 34, null, 8000), '끼운 구매신청서: 34줄 · 구매수량 그대로 (' + (await emb.evaluate(() => document.body.innerText.slice(0, 120))) + ')');
  ok(await emb.locator('nav.tabs').count() === 0 && await emb.locator('body.embed').count() === 1, '끼운 화면: 탭 · 머리 없음');
  await emb.goto('https://inv.test/?embed=settle');
  ok(await waitFor(emb, () => document.querySelectorAll('input[data-k=carry]').length === 34, null, 8000), '끼운 사우나 결산: 34줄');
  ok(!emb.errs.length, '끼운 화면 오류 0건 ' + emb.errs.join(' | '));
  await emb.close();

  // 사우나 근무자 (12/10): 첫 화면 '사우나 결산' · '사우나 구매신청서' → 관리자와 같은 표에서 보고 고침
  const sw = await phone(browser, 'sauna-w');
  await sw.goto('https://inv.test/?go=settle&from=cs');
  ok(await waitFor(sw, () => document.querySelectorAll('input[data-k=carry]').length === 34, null, 8000), '근무자: 사우나 결산 34줄 (관리자 화면과 같은 표)');
  { const c = sw.locator('input[data-k=carry]').nth(2); await c.fill('5'); await c.press('Tab'); await sleep(600); }
  ok(await waitFor(adm, () => window.__invAdm._test.settleRows(window.__invAdm._test.round())[2].c.v === 5, null, 5000), '근무자가 고친 전월이월 5 → 관리자에도 보임');
  await sw.goto('https://inv.test/?go=buy&from=cs');
  ok(await waitFor(sw, () => document.querySelectorAll('input[data-k=bq]').length === 34, null, 8000), '근무자: 사우나 구매신청서 34줄');
  { const c = sw.locator('input[data-k=bq]').nth(2); await c.fill('7'); await c.press('Tab'); await sleep(600); }
  await sw.click('[data-bs=y][data-id=s05]'); await sleep(600);
  ok(await waitFor(sw, () => document.querySelectorAll('.pf tr.y').length === 1 && /7개 품목 신청/.test(document.body.innerText), null, 5000), '근무자: 구매수량 · 입고 완료 표시 저장');
  const sb = await sw.evaluate(() => [...document.querySelectorAll('table.t.sv thead th')].slice(0, 3).map(t => t.textContent).join('|'));
  ok(sb === '번호|품목|단위', '구매신청서 · 결산 앞 칸이 같음 (번호 · 품목 · 단위)');
  ok(!sw.errs.length, '근무자 결산 화면 오류 0건 ' + sw.errs.join(' | '));
  await sw.close();

  await adm.click('[data-tab=room]'); await sleep(400);
  ok(/이름 : 홍길순/.test(await text(adm)), '객실 조사표 이름 칸 자동 (홍길순)');
  await shot(adm, 'a5_room');
  dl = adm.waitForEvent('download'); await adm.click('[data-xls=room]'); dl = await dl;
  const f3 = path.join(OUT, dl.suggestedFilename()); await dl.saveAs(f3);
  ok(fs.existsSync(f3), '객실 조사표 엑셀: ' + dl.suggestedFilename());
  await adm.evaluate(() => { const p = document.getElementById('print'); p.innerHTML = document.querySelector('.pscale').innerHTML; document.body.classList.add('printing'); });
  await adm.emulateMedia({ media: 'print' });
  await adm.pdf({ path: path.join(OUT, '객실_저장품재고조사_시험.pdf'), format: 'A4', printBackground: true, margin: { top: '8mm', bottom: '8mm', left: '8mm', right: '8mm' } });
  await adm.emulateMedia({ media: 'screen' }); await adm.evaluate(() => { document.body.classList.remove('printing'); document.getElementById('print').innerHTML = ''; });

  console.log('7. 품목 · 창고 고치기 → 근무자 휴대폰 실시간');
  await adm.click('[data-tab=items]'); await sleep(300);
  await adm.selectOption('select[data-k=iwh][data-id=r001]', 'f16');
  await hm.click('[data-go=wh]').catch(() => {});
  ok(await waitFor(hm, () => [...document.querySelectorAll('[data-wh=f16]')].some(b => /16층/.test(b.textContent)), null, 5000), '창고 목록 그대로');
  await hm.click('[data-wh=f16]');
  ok(await waitFor(hm, () => /전기포트/.test(document.body.innerText), null, 5000), '관리자가 전기포트를 16층으로 옮기자 하우스맨 휴대폰 16층 목록에 바로 나옴');
  await adm.selectOption('select[data-k=iwh][data-id=r001]', 'w14');
  await shot(adm, 'a6_items');

  console.log('7-2. (11/9) 사무실 재고조사 신설 + 휴대폰 칸에 바로 입력');
  await adm.click('[data-tab=office]'); await sleep(200);
  ok(/사무실 품목이 아직 없어요/.test(await text(adm)), '사무실 품목 없음 안내');
  await adm.click('[data-tab=items]'); await sleep(200);
  for (const nm of ['복사용지 A4', '볼펜', '테이프']) { await adm.fill('#new-사무실', nm); await adm.click('[data-add="사무실"]'); await sleep(500); }
  ok(await waitFor(adm, () => document.querySelectorAll('input[data-k=iname]').length === 113, null, 5000), '사무실 품목 3개 추가 (총 113)');
  const off = await phone(browser, 'off', { width: 360, height: 740 }, true);
  ok(await waitFor(off, () => !!document.querySelector('[data-part="사무실"]')), '근무자 첫 화면에 \'사무실 재고조사\' 버튼');
  await shot(off, 'w6_home_office');
  await off.fill('#nm', '김가'); await off.tap('[data-part="사무실"]');
  ok(await waitFor(off, () => document.querySelectorAll('.item').length === 3 && document.querySelectorAll('input.qty').length === 3), '사무실 3개 · 휴대폰도 칸에 바로 입력');
  await off.tap('input.qty >> nth=0'); await off.keyboard.type('12'); await sleep(200);
  ok(!(await off.locator('#sheet.on').count()), '숫자판 창 안 뜸');
  ok(await waitFor(off, () => /저장됨/.test(document.querySelector('.item .state').textContent) && document.activeElement.matches('input.qty'), null, 6000), '적고 가만히 있어도 저장 (칸 그대로)');
  await off.keyboard.press('Enter'); ok(await off.evaluate(() => [...document.querySelectorAll('input.qty')].indexOf(document.activeElement)) === 1, '다음(Enter) → 아래 품목');
  await off.keyboard.type('0'); await off.keyboard.press('Enter');
  ok(await waitFor(off, () => [...document.querySelectorAll('input.qty')].map(b => b.value).join(',') === '12,0,'), '화면: 12 · 0 · 빈칸 (볼펜 0 = 0개로 셈)');
  ok(await waitFor(off, () => document.querySelectorAll('.stt.ok').length === 2, null, 6000), '서버 저장 확인 2건');
  const offRecs = [...db.docs.entries()].filter(([k, d]) => k.startsWith('inv_counts/') && d.part === '사무실').map(([k, d]) => d.qty).sort();
  ok(JSON.stringify(offRecs) === '[0,12]', '서버: 사무실 12 · 0');
  // 칸 비우기 → 안 셈, 다시 누르면 있던 숫자를 덮어씀
  await off.fill('input.qty >> nth=0', ''); await off.locator('input.qty').nth(0).blur();
  ok(await waitFor(off, () => /안 셈으로 되돌림/.test(document.querySelector('.item .state').textContent), null, 6000), '칸 비움 → 안 셈으로 되돌림');
  await off.fill('input.qty >> nth=0', '5'); await off.locator('input.qty').nth(0).blur(); await sleep(300); await off.tap('input.qty >> nth=0'); await sleep(100); await off.keyboard.type('7'); await off.locator('input.qty').nth(0).blur();
  ok(await off.inputValue('input.qty >> nth=0') === '7', '있던 5 위에 7 → 57 이 아니라 7');
  await sleep(1200);
  await shot(off, 'w8_office_count');
  const deny7 = await off.evaluate(() => window.__fdb('write', { uid: 'anon-off', path: 'inv_counts/x7', data: { round: '2026-11', part: '창고', item: 'o1', qty: 3, by: '김가', at: { __server: 1 }, clientAt: { __ts: 1 }, uid: 'anon-off' } }));
  ok(deny7 && deny7.denied, '없는 구분(창고) 거절');
  await adm.click('[data-tab=prog]');
  ok(await waitFor(adm, () => /사무실 재고조사/.test(document.body.innerText) && /입력한 사람: .*김가/.test(document.body.innerText), null, 5000), '관리자 진행 현황에 사무실 카드');
  await adm.click('[data-tab=office]'); await sleep(300);
  ok(/사무실 재고조사/.test(await text(adm)) && /이름 : 김가/.test(await text(adm)) && /부서 : 객실팀 사무실/.test(await text(adm)), '사무실 조사표: 제목 · 이름 · 부서');
  await shot(adm, 'a7_office');
  dl = adm.waitForEvent('download'); await adm.click('[data-xls=office]'); dl = await dl;
  const f4 = path.join(OUT, dl.suggestedFilename()); await dl.saveAs(f4);
  ok(/사무실 재고조사\.xlsx$/.test(dl.suggestedFilename()), '사무실 조사표 엑셀: ' + dl.suggestedFilename());
  await adm.evaluate(() => { const p = document.getElementById('print'); p.innerHTML = document.querySelector('.pscale').innerHTML; document.body.classList.add('printing'); });
  await adm.emulateMedia({ media: 'print' });
  await adm.pdf({ path: path.join(OUT, '사무실_재고조사_시험.pdf'), format: 'A4', printBackground: true, margin: { top: '8mm', bottom: '8mm', left: '8mm', right: '8mm' } });
  await adm.emulateMedia({ media: 'screen' }); await adm.evaluate(() => { document.body.classList.remove('printing'); document.getElementById('print').innerHTML = ''; });

  console.log('7-3. (11/9) 창고 \'미조사\' → 회색 · 품목 삭제');
  await adm.click('[data-tab=items]'); await sleep(300);
  await adm.selectOption('select[data-k=iwh][data-id=r001]', 'skip');
  ok(await waitFor(adm, () => document.querySelector('select[data-k=iwh][data-id=r001]').closest('tr').classList.contains('skip'), null, 5000), '관리자 품목 표: 미조사 줄 회색');
  ok(/75개 조사 · 미조사 1개/.test(await text(adm)), '객실 품목: 75개 조사 · 미조사 1개');
  await hm.click('[data-go=wh]').catch(() => {}); await sleep(300);
  ok(await waitFor(hm, () => /1 \/ 44|\/ 44/.test(document.body.innerText.replace(/\s+/g, ' ')), null, 5000), '하우스맨 14층 창고 45 → 44개 (미조사 빠짐)');
  await hm.click('[data-wh=w14]');
  ok(await waitFor(hm, () => document.querySelectorAll('.item').length === 44 && !/전기포트/.test(document.body.innerText), null, 5000), '근무자 목록에 전기포트 없음');
  await adm.click('[data-tab=room]'); await sleep(300);
  ok(await adm.evaluate(() => [...document.querySelectorAll('.pr td.skip')].some(td => /전기포트/.test(td.textContent))), '객실 조사표: 전기포트 줄 회색 · 미조사');
  await shot(adm, 'a8_room_skip');
  dl = adm.waitForEvent('download'); await adm.click('[data-xls=room]'); dl = await dl;
  const f5 = path.join(OUT, 'skip_' + dl.suggestedFilename()); await dl.saveAs(f5);
  { const ExcelJS = require(path.join(path.dirname(EXCELJS), '..'));
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f5); const ws = wb.worksheets[0];
    ok(ws.getCell('B4').value === '전기포트' && ws.getCell('C4').value === '미조사' && ws.getCell('B4').fill.fgColor.argb === 'FFD9D9D9', '엑셀: 전기포트 미조사 · 회색'); }
  await adm.click('[data-tab=items]'); await sleep(300);
  const delBtn = adm.locator('tr', { has: adm.locator('input[value="테이프"]') }).locator('[data-del]');
  await delBtn.click();
  ok(/정말 삭제/.test(await delBtn.textContent()), '삭제 한 번 → "정말 삭제?"');
  await delBtn.click();
  ok(await waitFor(adm, () => document.querySelectorAll('input[data-k=iname]').length === 112, null, 5000), '두 번 누르면 삭제 (113 → 112)');
  ok(await waitFor(off, () => document.querySelectorAll('.item').length === 2 && !/테이프/.test(document.body.innerText), null, 5000), '사무실 휴대폰에서도 테이프 사라짐');
  await shot(adm, 'a9_items');
  await adm.selectOption('select[data-k=iwh][data-id=r001]', 'w14'); await sleep(500);

  console.log('7-4. (11/9) 가구 보수 — 기존 이력 125건 · 휴대폰 접수 · 완료 처리 · 인쇄');
  // 규칙 게시 전(읽기 거절) → '불러오는 중'에 멈추지 않고 빨간 안내 → 규칙이 풀리면 15초 안에 저절로 다시 읽음
  db.flags.denyRepairs = true;
  const rp = await phone(browser, 'rp', null, true);
  await waitFor(rp, () => !!document.querySelector('[data-repair]')); await rp.fill('#nm', '이나'); await rp.tap('[data-repair]');
  ok(await waitFor(rp, () => /가구 보수 기록을 읽지 못했어요/.test(document.body.innerText) && /권한이 막혀/.test(document.body.innerText), null, 5000), '읽기 거절 → "읽지 못했어요 · 권한" 빨간 안내 (멈춤 없음)');
  db.flags.denyRepairs = false;
  ok(await waitFor(rp, () => /아직 접수된 게 없어요/.test(document.body.innerText), null, 20000), '규칙이 풀리면 저절로 다시 읽음');
  // 4자리 호실: 한 글자씩 · 붙여넣기 · 5자리 넘게
  await rp.tap('#rroom'); await rp.keyboard.type('1713', { delay: 80 }); await rp.locator('#rroom').blur();
  ok(await waitFor(rp, () => document.querySelector('#rroom').value === '1713', null, 3000), '호실 4자리 1713 그대로');
  await rp.fill('#rroom', '17135'); await rp.locator('#rroom').blur(); await rp.tap('[data-rf=item][data-v="라운드의자"]');
  ok(await waitFor(rp, () => document.querySelector('#rroom').value === '1713', null, 3000), '5자리 넣으면 앞 4자리만');
  await rp.ctx.close();
  await adm.click('[data-tab=repair]');
  ok(await waitFor(adm, () => /기존 이력 125건 넣기/.test(document.body.innerText), null, 5000), '관리자: 기존 이력 125건 넣기 버튼');
  await adm.click('[data-rseed]');
  ok(await waitFor(adm, () => document.querySelectorAll('table.t tbody tr').length >= 125 && /미완료/.test(document.body.innerText), null, 8000), '125건 들어감');
  for (let i = 0; i < 40 && [...db.docs.keys()].filter(k => k.startsWith('inv_repairs/')).length < 125; i++) await sleep(250);
  ok([...db.docs.keys()].filter(k => k.startsWith('inv_repairs/')).length === 125, '서버 inv_repairs 125건');
  await shot(adm, 'a10_repair_seeded');
  await off.tap('[data-go=home]'); await sleep(300);
  ok(await waitFor(off, () => !!document.querySelector('[data-repair]')), '근무자 첫 화면에 \'가구 보수 접수\' 버튼');
  await off.tap('[data-repair]');
  ok(await waitFor(off, () => /가구 보수 접수/.test(document.querySelector('#top').textContent) && !!document.querySelector('#rroom')), '접수 화면');
  await off.fill('#rroom', '1713'); await off.locator('#rroom').blur();
  ok(await waitFor(off, () => /이 호실 이전 보수 3건/.test(document.body.innerText), null, 4000), '1713 입력 → "이전 보수 3건" 안내');
  await off.tap('[data-rf=item][data-v="소파쿠션"]');
  await off.tap('[data-rf=cush][data-v="1"]'); await off.tap('[data-rf=cush][data-v="3"]');
  ok((await off.textContent('.rqn')).trim() === '2', '쿠션 1·3번 → 수량 2');
  await off.tap('[data-rf=by][data-v="CRO"]');
  await shot(off, 'w9_repair_form');
  await off.tap('[data-rsave]');
  ok(await waitFor(off, () => /1713호/.test(document.body.innerText) && document.querySelector('#rroom').value === '', null, 6000), '접수 → 칸 비워지고 최근 접수에 1713호');
  await sleep(1200);
  const rec = [...db.docs.values()].find(d => d.who === '김가' && d.room === '1713');
  ok(rec && rec.item === '소파쿠션' && rec.qty === 2 && rec.memo === '1.3번' && rec.by === 'CRO' && rec.status === '접수', '서버: 1713 소파쿠션 2개 · 1.3번 · CRO · 접수');
  await shot(off, 'w10_repair_done', true);
  const repId = [...db.docs.entries()].find(([k, d]) => d === rec)[0];
  const deny8 = await off.evaluate(p => window.__fdb('write', { uid: 'anon-off', path: p, data: { status: '완료' }, merge: true }), repId);
  ok(deny8 && deny8.denied, '근무자 → 완료 처리(고치기) 거절');
  const deny9 = await off.evaluate(() => window.__fdb('write', { uid: 'anon-off', path: 'inv_repairs/x9', data: { date: '2026-11-09', room: '1713', item: '소파쿠션', qty: 1, by: 'CRO', memo: '', who: '김가', status: '완료', at: { __server: 1 }, clientAt: { __ts: 1 }, uid: 'anon-off' } }));
  ok(deny9 && deny9.denied, '근무자 → 처음부터 완료로 쓰기 거절');
  // (11/9) 본인 접수 수정 · 삭제
  ok(await waitFor(off, id => !!document.querySelector('[data-redit="' + id + '"]'), repId.split('/')[1], 4000), '내 접수에 수정 · 삭제 버튼');
  await off.tap('[data-redit="' + repId.split('/')[1] + '"]');
  ok(await waitFor(off, () => document.querySelector('#rroom').value === '1713' && /수정 저장/.test(document.body.innerText) && document.querySelectorAll('[data-rf=cush].on').length === 2), '수정 → 칸에 그대로 채워짐 (1713 · 쿠션 1·3번)');
  await off.tap('[data-rf=cush][data-v="2"]'); await off.tap('[data-rsave]');
  await sleep(1200);
  ok(db.docs.get(repId) && db.docs.get(repId).qty === 3 && db.docs.get(repId).memo === '1.2.3번' && db.docs.get(repId).status === '접수', '수정 저장 → 서버: 3개 · 1.2.3번 (같은 건)');
  await off.fill('#rroom', '905'); await off.tap('[data-rf=item][data-v="라운드의자"]'); await off.tap('[data-rsave]');
  await sleep(1200);
  const r905 = [...db.docs.entries()].find(([k, d]) => k.startsWith('inv_repairs/') && d.room === '905');
  ok(!!r905, '두 번째 접수 905호');
  await off.tap('[data-rdelw="' + r905[0].split('/')[1] + '"]');
  ok(/정말 삭제/.test(await off.textContent('[data-rdelw="' + r905[0].split('/')[1] + '"]')), '삭제 한 번 → "정말 삭제?"');
  await off.tap('[data-rdelw="' + r905[0].split('/')[1] + '"]'); await sleep(1000);
  ok(!db.docs.has(r905[0]), '두 번 누르면 905호 접수 삭제');
  const old = [...db.docs.keys()].find(k => k.startsWith('inv_repairs/h'));
  const dz4 = await off.evaluate(p => window.__fdb('del', { uid: 'anon-off', path: p }), old);
  ok(dz4 && dz4.denied, '남의(이전 기록) 접수 삭제 거절');
  const dz5 = await sn.evaluate(p => window.__fdb('del', { uid: 'anon-sauna', path: p }), repId);
  ok(dz5 && dz5.denied, '다른 휴대폰이 내 접수 삭제 거절');
  ok(await waitFor(adm, () => /아직 보수 안 된 접수 1건/.test(document.body.innerText), null, 5000), '관리자: 미완료 1건 빨간 띠');
  await adm.click('[data-rdone]');
  ok(await waitFor(adm, () => !/아직 보수 안 된 접수/.test(document.body.innerText), null, 5000), '완료 처리 → 띠 사라짐');
  ok(db.docs.get(repId).status === '완료' && /^\d{4}-\d{2}-\d{2}$/.test(db.docs.get(repId).done), '서버: 완료 + 완료일');
  ok(await waitFor(off, id => !document.querySelector('[data-redit="' + id + '"]'), repId.split('/')[1], 5000), '완료 처리 뒤 → 근무자 수정 · 삭제 버튼 사라짐');
  const dz6 = await off.evaluate(p => window.__fdb('del', { uid: 'anon-off', path: p }), repId);
  ok(dz6 && dz6.denied, '완료된 내 접수 삭제 거절');
  await adm.click('[data-rq-room="1713"]');
  ok(await waitFor(adm, () => document.querySelectorAll('table.t tbody tr td b').length && document.querySelector('.scroll table.t').querySelectorAll('tbody tr').length === 4, null, 4000), '반복 호실 1713 누르면 4건');
  await adm.evaluate(() => { window.print = () => { window.__pages = document.querySelectorAll('#print .paper').length; }; });
  await adm.click('[data-rprint]'); await sleep(200);
  ok(await adm.evaluate(() => window.__pages === 1), '1713 만 인쇄 → 1장');
  await adm.click('[data-rflt-clear]'); await sleep(200);
  await adm.click('[data-rprint]'); await sleep(200);
  ok(await adm.evaluate(() => window.__pages === 5), '전체 126건 인쇄 → 30줄씩 5장');
  await adm.evaluate(() => { const p = document.getElementById('print'); p.innerHTML = window.__lastPapers || p.innerHTML; });
  await adm.evaluate(() => { document.body.classList.add('printing'); });
  await adm.emulateMedia({ media: 'print' });
  await adm.pdf({ path: path.join(OUT, '가구보수_이력현황_시험.pdf'), format: 'A4', printBackground: true, margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' } }).catch(() => {});
  await adm.emulateMedia({ media: 'screen' }); await adm.evaluate(() => { document.body.classList.remove('printing'); document.getElementById('print').innerHTML = ''; });
  dl = adm.waitForEvent('download'); await adm.click('[data-rxls]'); dl = await dl;
  const f6 = path.join(OUT, dl.suggestedFilename()); await dl.saveAs(f6);
  { const ExcelJS = require(path.join(path.dirname(EXCELJS), '..'));
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f6); const ws = wb.worksheets[0];
    ok(ws.getCell('A1').value === '가구 보수 이력 현황' && ws.getCell('B4').value === '2025-11-26' && ws.getCell('C129').value === '1713', '엑셀: 126줄 (첫 줄 2025-11-26, 마지막 1713)'); }
  await shot(adm, 'a11_repair');

  console.log('7-5. (11/9) 근무자 휴대폰 \'＋ 항목 추가\'');
  await off.tap('[data-go=home]'); await sleep(300); await off.tap('[data-part="사무실"]');
  ok(await waitFor(off, () => !!document.querySelector('[data-add-item]') && document.querySelectorAll('.item').length === 2, null, 5000), '사무실 조사 화면 위에 \'＋ 항목 추가\' 버튼');
  await off.tap('[data-add-item]');
  ok(await waitFor(off, () => !!document.querySelector('#ai-name')), '항목 추가 창');
  await off.fill('#ai-name', '볼펜'); await off.tap('[data-ai-save]');
  ok(await waitFor(off, () => /이미 있는 품목/.test(document.body.innerText)), '같은 이름(볼펜) → "이미 있는 품목"');
  await off.fill('#ai-name', '테이프'); await off.tap('[data-ai-unit="박스"]');
  ok((await off.inputValue('#ai-name')) === '테이프', '단위 눌러도 적던 이름 그대로');
  await shot(off, 'w11_add_item');
  await off.tap('[data-ai-save]');
  ok(await waitFor(off, () => !document.querySelector('#ai-name') && document.querySelectorAll('.item').length === 3 && /테이프/.test(document.body.innerText), null, 5000), '추가 → 목록 맨 아래 테이프 (3개)');
  await sleep(1000);
  const nw = [...db.docs.entries()].find(([k, d]) => k.startsWith('inv_items/') && d.name === '테이프');
  ok(nw && nw[1].part === '사무실' && nw[1].unit === '박스' && nw[1].addBy === '김가' && /^inv_items\/ow/.test(nw[0]), '서버: 사무실 · 박스 · 근무자 김가 · ID ow…');
  await off.tap('#it-' + nw[0].split('/')[1] + ' input.qty'); await off.keyboard.type('4'); await off.keyboard.press('Enter');
  ok(await waitFor(off, id => /저장됨/.test(document.querySelector('#it-' + id + ' .state').textContent), nw[0].split('/')[1], 6000), '추가한 품목에 바로 숫자 4 저장');
  await adm.click('[data-tab=items]'); await sleep(400);
  ok(/근무자 추가 · 김가/.test(await text(adm)), '관리자 품목 표: "근무자 추가 · 김가"');
  // 객실: 지금 창고에 추가
  await hm.click('[data-go=wh]').catch(() => {}); await sleep(300); await hm.click('[data-wh=b4]'); await sleep(300);
  const nB4 = await hm.evaluate(() => document.querySelectorAll('.item').length);
  await hm.click('[data-add-item]'); await hm.fill('#ai-name', '세탁망'); await hm.press('#ai-name', 'Enter');
  ok(await waitFor(hm, n => document.querySelectorAll('.item').length === n + 1 && /세탁망/.test(document.body.innerText), nB4, 5000), '객실 지하4층 창고에서 Enter → 그 창고에 세탁망 추가');
  await sleep(800);
  ok([...db.docs.values()].some(d => d.name === '세탁망' && d.part === '객실' && d.wh === 'b4' && d.unit === '개'), '서버: 객실 · b4 · 개');
  // 권한
  const dz1 = await off.evaluate(p => window.__fdb('write', { uid: 'anon-off', path: p, data: { name: '바꿈' }, merge: true }), nw[0]);
  ok(dz1 && dz1.denied, '근무자 → 품목 이름 고치기 거절');
  const dz2 = await off.evaluate(() => window.__fdb('write', { uid: 'anon-off', path: 'inv_items/r001x', data: { part: '객실', order: 1, name: 'x', unit: '개', wh: '', code: '', memo: '', use: true, addBy: '김가', addAt: { __server: 1 }, addUid: 'anon-off' } }));
  ok(dz2 && dz2.denied, '근무자 → 근무자용 ID(…w…) 아니면 거절');
  const dz3 = await off.evaluate(() => window.__fdb('write', { uid: 'anon-off', path: 'inv_items/owabcd12', data: { part: '객실', order: 1, name: 'x', unit: '개', wh: '', code: '', memo: '', use: false, addBy: '김가', addAt: { __server: 1 }, addUid: 'anon-off' } }));
  ok(dz3 && dz3.denied, '근무자 → 숨김(use:false) 품목 만들기 거절');
  await shot(adm, 'a12_items_worker_added');

  console.log('8. 마감 → 근무자 저장 막힘(빨간 띠) → 다음 달 전월이월');
  { const emb = await adm.ctx.newPage(); await emb.goto('https://inv.test/?embed=settle'); await waitFor(emb, () => document.querySelector('[data-close-round]:not([disabled])'), null, 8000); // 1/2 끼운 화면에서 마감 · 풀기
    const b = emb.locator('[data-close-round]'); ok(/^\d+월 마감$/.test(await b.textContent()), '끼운 결산: 마감 단추 ' + await b.textContent());
    await b.click(); ok(/한 번 더 누르기/.test(await b.textContent()), '한 번 더 물어봄'); await b.click();
    ok(await waitFor(emb, () => document.querySelector('[data-next-round]') && document.querySelectorAll('input[data-k=carry]:disabled').length === 34, null, 5000), '마감 → 잠김 · ' + await emb.locator('.svclose').innerText());
    await emb.screenshot({ path: path.join(OUT, 'emb_closed.png') });
    await emb.click('[data-reopen]'); ok(await waitFor(emb, () => document.querySelector('[data-close-round]') && !document.querySelectorAll('input[data-k=carry]:disabled').length, null, 5000), '마감 풀기 → 다시 진행'); await emb.close(); await sleep(400); }
  await adm.click('[data-tab=prog]'); await sleep(200);
  await adm.click('[data-close-round]'); await adm.click('[data-close-round]');
  ok(await waitFor(adm, () => /· 마감/.test(document.body.innerText)), '조사 마감');
  ok(await waitFor(hm, () => /진행 중인 재고조사가 없어요/.test(document.body.innerText), null, 5000), '마감 → 근무자 화면 "진행 중 없음"');
  // 마감 직전에 화면에 남아 있던 휴대폰이 저장하려 하면 → 거절 + 빨간 띠
  const late = await sn.evaluate(() => window.__fdb('write', { uid: 'anon-sauna', path: 'inv_counts/late', data: { round: '2026-11', part: '사우나', item: 's01', qty: 3, by: '이나', at: { __server: 1 }, clientAt: { __ts: 1 }, uid: 'anon-sauna' } }));
  ok(late && late.denied, '마감된 회차에 기록 쓰기 거절');
  // 입고 완료 → 다음 달 당월입고
  await adm.evaluate(() => window.__invAdm._test.tab('buy')); await sleep(300);
  await adm.click('[data-bs=y][data-id=s01]');
  await sleep(600);
  await adm.click('[data-tab=rounds]');
  await adm.selectOption('[data-k=ny]', '2026'); await adm.selectOption('[data-k=nm]', '12');
  await adm.click('[data-open-round]');
  ok(await waitFor(adm, () => /2026년 12월 월말 재고조사 · 진행/.test(document.body.innerText)), '12월 회차 열림');
  await adm.evaluate(() => window.__invAdm._test.tab('settle')); await sleep(600);
  const dec1 = await adm.evaluate(() => { const tr = document.querySelector('table.t tbody tr'); return [tr.querySelector('[data-k=carry]').value, tr.children[3].textContent, tr.querySelector('[data-k=inb]').value, tr.children[4].textContent]; });
  console.log('    dec1', JSON.stringify(dec1));
  ok(dec1[0] === '43' && /지난달/.test(dec1[1]), '12월 전월이월 = 11월 마감 재고 43 (지난달)');
  ok(dec1[2] === '20' && /입고 완료/.test(dec1[3]), '12월 당월입고 = 11월 구매 20 (입고 완료)');

  console.log('8-5. 사우나 품목: 수불서 소모품과 맞추기 · 결산에서 바로 고치기 (12/17)');
  // 수불서에 저장된 소모품 시트 (17번 '헤어젤' 이름만 고쳐 둠 → 맞추기가 저장본 이름을 따르는지)
  db.docs.set('subul/att_sso', { json: JSON.stringify({ v: { '소모품': { B20: '헤어젤(낱개)' } } }), by: 'x' });
  await adm.evaluate(() => window.__invAdm._test.tab('settle')); await sleep(400);
  ok(await adm.locator('[data-ssync]').count() === 1 && await adm.locator('[data-iedit]').count() === 1, '결산에 ‘품목 고치기’ · ‘수불서 소모품과 맞추기’ 단추');
  await adm.click('[data-ssync]');
  ok(await waitFor(adm, () => !!document.querySelector('.band.sync [data-ssync-apply]'), null, 8000), '맞추기 미리 보기 ' + (await adm.evaluate(() => (document.querySelector('.band') || {}).innerText || '').catch(() => '')).slice(0, 200));
  const pv = await adm.evaluate(() => document.querySelector('.band.sync').innerText);
  ok(/새로 넣음 14개/.test(pv) && /헤어젤\(낱개\)/.test(pv) && /도루코 엠케이\(로션\)/.test(pv), '미리 보기: 빠진 14개 새로 · 이름 맞춤 (저장본 이름 헤어젤(낱개))');
  await adm.click('[data-ssync-apply]'); await sleep(1200);
  const sa = db.docs; const sau = [...sa.keys()].filter(k => k.startsWith('inv_items/') && sa.get(k).part === '사우나' && sa.get(k).use !== false).map(k => sa.get(k)).sort((a, b) => a.order - b.order);
  ok(sau.length === 48 && sau[0].name === '도루코 엠케이(로션)' && sau[47].name === '바디디스펜서(이케아)', '사우나 품목 48개 = 소모품 순서 그대로 (' + sau.length + ')');
  ok(sau.filter(x => /헤어젤/.test(x.name)).length === 2 && sau.filter(x => /헤어젤/.test(x.name)).map(x => x.name + '/' + x.unit).join(',') === '헤어젤 미장센 (BOX)/BOX,헤어젤(낱개)/EA', '헤어젤 중복 없음 (BOX · 낱개 따로) ' + sau.filter(x => /헤어젤/.test(x.name)).map(x => x.name + '/' + x.unit).join(','));
  ok(sa.get('inv_items/s01').name === '도루코 엠케이(스킨)' && sa.get('inv_items/s01').sso === 5, '기존 품목은 같은 ID 로 이름만 (지난 기록 이어짐)');
  ok(await waitFor(adm, () => document.querySelectorAll('input[data-k=carry]').length === 48, null, 5000), '결산 48줄');
  // 근무자 '사우나 재고조사' 화면도 같은 48개 · 소모품 순서 묶음
  await sn.goto('https://inv.test/'); await waitFor(sn, () => !!document.querySelector('[data-part]'));
  await sn.fill('#nm', '이나'); await sn.press('#nm', 'Tab'); await sn.click('[data-part="사우나"]');
  ok(await waitFor(sn, () => document.querySelectorAll('.item').length === 48, null, 8000), '근무자 사우나 재고조사도 48개 (' + await sn.locator('.item').count() + ')');
  { const sec = await sn.evaluate(() => [...document.querySelectorAll('.sec')].map(e => e.textContent).join('|')); ok(sec === '화장품 · 헤어 · 바디로션|욕실 소모품|매트 · 타올 · 한약재|선납권 · 감열지 · 키밴드|빗 · 바가지 · 의자 · 드라이기|리필 · 디스펜서', '근무자 묶음 = 소모품 순서 ' + sec); }
  { const t = await text(sn); ok(/도루코 엠케이\(로션\)/.test(t) && /꽃을 든 남자 옴므/.test(t) && /바디디스펜서\(이케아\)/.test(t), '근무자 화면 이름 = 소모품 이름'); }
  await shot(sn, 'w8_sauna_sso');
  await sn.goto('https://inv.test/?go=settle&from=cs'); await waitFor(sn, () => document.querySelectorAll('input[data-k=sq]').length === 48, null, 8000); await sleep(400);
  ok(await sn.locator('[data-ssync],[data-iedit]').count() === 0, '근무자 화면엔 품목 고치기 · 맞추기 단추 없음');
  await shot(sn, 'p2_settle'); await sn.evaluate(() => window.scrollTo(0, 1400)); await sleep(200); await shot(sn, 'p2b_settle');
  ok(await sn.locator('[data-save]').count() === 1, '근무자 결산에도 💾 저장 단추');
  { const c = sn.locator('input[data-k=sq]').first(); await c.fill('5'); await sn.click('[data-save]'); await sleep(900);
    ok(/저장됨/.test(await sn.evaluate(() => document.querySelector('.svst').textContent)), '근무자: 저장 누르면 저장됨 (쓰던 칸 마저 저장)');
    ok([...db.docs.values()].some(d => d.part === '사우나' && d.qty === 5 && d.by === '이나'), '근무자 입력 5 서버에 저장'); }
  await sn.goto('https://inv.test/?go=buy&from=cs'); await waitFor(sn, () => document.querySelectorAll('input[data-k=bq]').length === 34, null, 8000); await sleep(400);
  await shot(sn, 'p3_buy');
  await sn.click('[data-go=home]').catch(() => {});
  await adm.click('[data-ssync]'); ok(await waitFor(adm, () => /이미 수불서 소모품 48개 품목과 같아요/.test(document.body.innerText), null, 8000), '다시 누르면 ‘이미 같아요’');
  await adm.click('[data-ssync-cancel]');
  await adm.click('[data-iedit]'); await sleep(200);
  for (const [w, nm] of [[1150, 'e1_settle_edit_1150'], [1400, 'e1_settle_edit_1400'], [800, 'e1_settle_edit_800']]) {
    await adm.setViewportSize({ width: w, height: 800 }); await sleep(200);
    const iw = await adm.evaluate(() => Math.min(...[...document.querySelectorAll('input[data-k=iname]')].map(i => i.getBoundingClientRect().width)));
    ok(iw >= 200, w + 'px: 품목 고치기 칸 넓이 ' + Math.round(iw) + 'px (줄어들지 않음)');
    await shot(adm, nm);
  }
  await adm.setViewportSize({ width: 1280, height: 900 });
  { const nmI = adm.locator('input[data-k=iname][data-id=s01]'); await nmI.fill('도루코 엠케이(스킨) 350ml'); await nmI.press('Tab'); await sleep(500); }
  ok(sa.get('inv_items/s01').name === '도루코 엠케이(스킨) 350ml', '결산에서 품목 이름 바로 고침');
  { const nmW = await adm.evaluate(() => { const i = [...document.querySelectorAll('input[data-k=iname]')]; return i.every(x => x.scrollWidth <= x.clientWidth + 1); }); ok(nmW, '품목 고치기: 모든 품목 이름이 칸 안에 다 보임'); }
  // 💾 저장 단추
  ok(await adm.locator('[data-save]').count() === 1, '결산에 💾 저장 단추');
  { const c = adm.locator('input[data-k=carry]').nth(5); const before = await c.inputValue(); await c.fill('777'); await c.press('Tab'); await sleep(600);
    ok(await adm.locator('input[data-k=carry]').nth(5).inputValue() === '777', '전월이월 777 로 고침');
    await adm.click('[data-undo]'); await sleep(700);
    ok(await adm.locator('input[data-k=carry]').nth(5).inputValue() === before, '↶ 되돌리기 → 원래 값 ' + before + ' (' + await adm.locator('input[data-k=carry]').nth(5).inputValue() + ')');
    await c.fill('5'); await c.press('Tab'); await sleep(500); await adm.evaluate(() => document.activeElement.blur()); await adm.keyboard.press('Control+z'); await sleep(700);
    ok(await adm.locator('input[data-k=carry]').nth(5).inputValue() === before, 'Ctrl+Z 로도 되돌리기'); }
  { const c0 = adm.locator('input[data-k=carry]').nth(3); await c0.click(); await adm.keyboard.press('Enter');
    ok(await adm.evaluate(() => { const L = [...document.querySelectorAll('input[data-k=carry]')]; return L.indexOf(document.activeElement); }) === 4, 'Enter → 아래 줄 같은 칸 (엑셀처럼)');
    await adm.keyboard.press('ArrowUp'); ok(await adm.evaluate(() => [...document.querySelectorAll('input[data-k=carry]')].indexOf(document.activeElement)) === 3, '↑ → 위 줄'); await adm.keyboard.press('Escape'); await adm.evaluate(() => document.activeElement.blur()); }
  { const c = adm.locator('input[data-k=carry]').nth(2); await c.fill('7'); await sleep(100);
    ok(await adm.evaluate(() => document.querySelector('[data-save]').classList.contains('need') && /저장을 눌러/.test(document.querySelector('.svst').textContent)), '고치는 중이면 저장 단추가 주황 · ‘저장을 눌러 주세요’');
    await adm.click('[data-save]'); await sleep(900);
    ok(await adm.evaluate(() => !document.querySelector('[data-save]').classList.contains('need') && /저장됨/.test(document.querySelector('.svst').textContent)), '저장 누르면 ‘✓ 저장됨 시각’ ' + await adm.evaluate(() => document.querySelector('.svst').textContent)); }
  await adm.fill('#new-사우나', '시험 품목'); await adm.click('[data-add=사우나]'); await sleep(500);
  ok([...sa.keys()].some(k => k.startsWith('inv_items/') && sa.get(k).name === '시험 품목'), '결산에서 품목 추가');
  { const id = [...sa.keys()].find(k => k.startsWith('inv_items/') && sa.get(k).name === '시험 품목').split('/')[1]; await adm.click('[data-hide="' + id + '"]'); await sleep(500); ok(sa.get('inv_items/' + id).use === false, '빼기 = 숨김 (지우지 않음)'); }
  await adm.evaluate(() => window.__invAdm._test.tab('buy')); await sleep(300);
  // 1/2: PDF(10월 1일 신청서) 내용 그대로 넣기 — 지금 회차에 적힌 것은 지우고 바꿈
  ok(await adm.locator('input[data-k=iname]').count() === 0 && await adm.locator('input[data-k=bq]').count() === 34, '구매신청서는 PDF 양식 34줄 고정 (결산 품목 고치기와 따로)');
  const rid = await adm.evaluate(() => window.__invAdm._test.round().id);
  await sa.set('inv_buy/' + rid, { date: '2026-12-05', qty: { s08: 9, m1: '지울 비고' }, st: { s08: 'r' } }); await sleep(500);
  await adm.click('[data-borig]'); ok(/지우고 바꿀까요/.test(await adm.textContent('[data-borig]')), '한 번 더 물어봄');
  await adm.click('[data-borig]'); await sleep(900);
  { const d = sa.get('inv_buy/' + rid); ok(d.date === '2026-10-01' && d.qty.s14 === 800 && d.qty.c11 === 320 && !d.qty.s08 && !d.qty.m1 && d.st.s16 === 'g' && !d.st.s08, 'PDF 내용으로 바뀜 · 예전 것 지워짐'); }
  await adm.evaluate(() => window.__invAdm.redraw && window.__invAdm.redraw()); await sleep(300);
  ok(await waitFor(adm, () => document.querySelectorAll('.pf tr.g').length === 1 && document.querySelectorAll('.pf tr.gray').length === 14, null, 4000), '초록 1줄 · 회색 14줄 (PDF 와 같음) ' + await adm.evaluate(() => document.querySelectorAll('.pf tr.gray').length));
  await adm.setViewportSize({ width: 1280, height: 1400 }); await shot(adm, 'z_screen', true);
  await adm.evaluate(() => { const p = document.getElementById('print'); p.innerHTML = document.querySelector('.pscale').innerHTML; document.body.classList.add('printing'); }); await adm.emulateMedia({ media: 'print' });
  await adm.pdf({ path: path.join(OUT, 'z_form.pdf'), format: 'A4', printBackground: true, preferCSSPageSize: true });
  await adm.emulateMedia({ media: 'screen' }); await adm.evaluate(() => { document.body.classList.remove('printing'); document.getElementById('print').innerHTML = ''; });
  { let x = adm.waitForEvent('download'); await adm.click('[data-xls=buy]'); x = await x; await x.saveAs(path.join(OUT, 'z_form.xlsx')); }
  await adm.fill('input[data-id=n33]', '새 물품'); await adm.press('input[data-id=n33]', 'Tab'); await sleep(600);
  ok(sa.get('inv_buy/' + rid).qty.n33 === '새 물품', '빈 줄 33에 품명 직접 적기'); await adm.evaluate(() => document.activeElement.blur()); await sleep(300);
  await adm.setViewportSize({ width: 390, height: 800 }); await sleep(200); await shot(adm, 'z_phone');
  ok(await adm.evaluate(() => document.documentElement.scrollWidth <= 390), '390px 가로로 안 넘침');
  await adm.evaluate(() => window.__invAdm._test.tab('settle')); await sleep(300);
  await adm.setViewportSize({ width: 390, height: 800 }); await sleep(200);
  { const iw = await adm.evaluate(() => Math.min(...[...document.querySelectorAll('input[data-k=iname]')].map(i => i.getBoundingClientRect().width))); ok(iw >= 180, '390px: 결산 품목 칸 넓이 ' + Math.round(iw) + 'px'); ok(await adm.locator('input[data-k=iunit]').first().isVisible(), '휴대폰에서도 단위 고치기 칸 보임'); await shot(adm, 'e1_settle_edit_390'); }
  await adm.setViewportSize({ width: 1280, height: 900 });
  await adm.click('[data-iedit]'); await sleep(200);
  ok(await adm.locator('input[data-k=iname]').count() === 0, '고치기 끄면 보통 표');

  console.log('9. 화면 오류 · 넓이');
  for (const [p, n] of [[adm, '관리자'], [hm, '하우스맨'], [sn, '사우나'], [off, '사무실(터치)']]) ok(p.errs.length === 0, n + ' 화면 오류 0건' + (p.errs.length ? ' ' + p.errs.join(' | ') : ''));
  const wide = await hm.evaluate(() => document.documentElement.scrollWidth <= 360);
  ok(wide, '360px 에서 가로로 넘치지 않음');
  const errDocs = [...db.docs.keys()].filter(k => k.startsWith('inv_errors/') && db.docs.get(k).where !== '보수 읽기');   // '보수 읽기' = 일부러 막아 본 시험
  ok(errDocs.length === 0, '휴대폰 오류 기록 0건' + (errDocs.length ? ' ' + JSON.stringify(errDocs.map(k => db.docs.get(k).msg)) : ''));
  // 360px 사우나 목록 캡처
  await sn.click('[data-go=home]').catch(() => {});

  fs.writeFileSync(path.join(OUT, 'files.json'), JSON.stringify({ settle: f1, buy: f2, room: f3 }));
  console.log('\n결과: 통과 ' + passes + ' · 실패 ' + fails);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
