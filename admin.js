// admin.js — 재고조사 관리자 화면 (부소장 PC · 소장). 화면 그리기·누르기를 이 모듈 하나에 모음
// → 나중에 '객실 통합 관리' 관리자 메뉴의 '재고' 탭으로 옮길 때 setupAdmin(ctx) 만 불러 쓰면 됨
// 탭: 진행 현황 · 객실 조사표 · 사무실 조사표 · 가구 보수 · 품목 · 창고 · 회차 (사우나 재고는 근무자 '사우나 재고조사'(12/11 다시 살림) · 결산 · 구매신청서는 수불서 앱)
import { seedItems } from './items.js';
import { BUY_FORM, BUY_ORIG } from './buyform.js';

// 사우나 결산 · 사우나 구매신청서는 2026-12-10 '객실/사우나 수불서' 앱(허브 hub/subul › 사우나)으로 옮김 — 거기서 이 화면을 ?embed=settle|buy 로 끼워 씀
const TABS = [['prog', '진행 현황'], ['room', '객실 조사표'], ['office', '사무실 조사표'], ['repair', '가구 보수'], ['items', '품목 · 창고'], ['rounds', '회차']];
const HUB_SUBUL = '../hub/subul/';   // 수불서 앱 주소 (같은 github.io)
const hubLink = (k, t) => '<a class="btn" href="' + HUB_SUBUL + '#inv-' + k + '" target="_top">' + t + '</a>';
const ST = { g: '긴급', y: '입고 완료', r: '미입고' };
const ST_FILL = { g: '92D050', y: 'FFFF00', r: 'FF9966', gray: 'A6A6A6' };   // 1/2 구매신청서 PDF 범례 색
const EXCELJS = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';

export function setupAdmin(ctx) {
  const { S, esc, toast, report, seoulDate, latest, sortItems, WAREHOUSES } = ctx; const WH_COLOR = ctx.WH_COLOR;
  let EMBED = ctx.embed || null;   // 'settle' | 'buy' = 그 화면 하나만 (수불서 앱에 끼운 화면 · 사우나 근무자 화면)
  let tab = EMBED || 'prog', sel = null, want = null, cnt = {}, cntKey = '', cntSub = null, cntReady = false, cntBy = {};
  let buys = {}, errs = [], subs = [], seeding = false, newRound = null;

  function start() {
    stop();
    subs.push(S.listenQuery('inv_buy', null, docs => { buys = {}; docs.forEach(d => { buys[d.id] = d.data; }); ctx.redraw(); }, e => report('구매 읽기', e && e.code)));
    subs.push(S.listenQuery('inv_errors', null, docs => { errs = docs.map(d => Object.assign({ id: d.id }, d.data)).sort((a, b) => (b.at || 0) - (a.at || 0)); ctx.redraw(); }, () => {}));
  }
  function stop() { subs.forEach(f => f()); subs = []; if (cntSub) { cntSub(); cntSub = null; } cntKey = ''; }
  // 사우나 근무자 (12/10): 결산 · 구매신청서만 보고 고침 → 구매신청서만 구독
  function startWorker() { stop(); subs.push(S.listenQuery('inv_buy', null, docs => { buys = {}; docs.forEach(d => { buys[d.id] = d.data; }); ctx.redraw(); }, e => report('구매 읽기', e && e.code))); }

  // ---------- 자료 도우미
  const items = () => ctx.items();
  const rounds = () => ctx.rounds().slice().sort((a, b) => b.id.localeCompare(a.id));
  const SKIP = 'skip';   // 창고 '미조사' (11/9): 이번에는 안 셈 → 근무자 목록·진행률에서 빠지고, 조사표에는 회색 줄로 남음
  const liveAll = p => sortItems(items().filter(x => x.part === p && x.use !== false));
  const live = p => liveAll(p).filter(x => x.wh !== SKIP);
  function round() {
    const rs = rounds();
    if (want && rs.some(r => r.id === want)) { sel = want; want = null; }   // 방금 연 회차 (서버에서 돌아오기 전에는 그대로 기다림)
    if (!want && (!sel || !rs.some(r => r.id === sel))) sel = (rs.filter(r => r.status === '진행')[0] || rs[0] || {}).id || null;
    return rs.filter(r => r.id === sel)[0] || null;
  }
  function prevRound(r) { return rounds().filter(x => x.id < r.id)[0] || null; }
  function watch() {
    const r = round(), key = r ? r.id : '';
    if (key === cntKey) return;
    if (cntSub) { cntSub(); cntSub = null; }
    cntKey = key; cnt = {}; cntBy = {}; cntReady = false;
    if (!key) return;
    cntSub = S.listenQuery('inv_counts', [['round', '==', key]], docs => {
      cnt = latest(docs); cntReady = true; cntBy = { 객실: {}, 사우나: {}, 사무실: {} };
      docs.forEach(d => { const x = d.data; if (cntBy[x.part]) { const o = cntBy[x.part][x.by] || (cntBy[x.part][x.by] = { n: 0, t: 0 }); o.n++; o.t = Math.max(o.t, x.clientAt || 0); } });
      ctx.redraw();
    }, e => report('기록 읽기', e && e.code));
  }
  // 이번 회차 숫자 (마감된 회차는 마감 때 남긴 final 이 기준)
  function qty(r, id) {
    if (r && r.status === '마감' && r.final && r.final[id] !== undefined && r.final[id] !== null) return r.final[id];
    return cnt[id] && cnt[id].qty !== null ? cnt[id].qty : undefined;   // null = 지움(안 셈)
  }
  function carryOf(r, id) {
    if (r.carry && r.carry[id] !== undefined && r.carry[id] !== null) return { v: r.carry[id], src: '직접' };
    const p = prevRound(r);
    if (p && p.final && p.final[id] !== undefined && p.final[id] !== null) return { v: p.final[id], src: '지난달' };
    return { v: 0, src: '' };
  }
  function inbOf(r, id) {
    if (r.inb && r.inb[id] !== undefined && r.inb[id] !== null) return { v: r.inb[id], src: '직접' };
    const p = prevRound(r), b = p && buys[p.id];
    if (b && b.st && b.st[id] === 'y' && b.qty && b.qty[id]) return { v: b.qty[id], src: '입고 완료' };
    return { v: 0, src: '' };
  }
  const ym = r => ({ y: r.y, m: r.m, yy: String(r.y).slice(2) });
  function lastDay(y, m) { return new Date(y, m, 0).getDate(); }
  function fmtDate(d) { if (!d) return ''; const [y, m, dd] = d.split('-'); return y + '년 ' + (+m) + '월 ' + (+dd) + '일'; }
  function whName(id) { return (WAREHOUSES.filter(w => w.id === id)[0] || { name: '창고 미지정' }).name; }
  const n0 = v => (v === undefined || v === null || v === '' ? '' : v);

  // =====================================================================
  // 그리기
  // =====================================================================
  function render(main, only) {
    if (only !== undefined) EMBED = only || ctx.embed || null;
    watch();
    const r = round(), rs = rounds();
    if (EMBED) {   // 수불서 앱 안: 회차 고르기만 + 그 화면 하나
      let e = '<header class="ahd"><div class="ahd-row"><h1>' + (EMBED === 'settle' ? '사우나 결산' : '사우나 구매신청서') + '</h1>' +
        (rs.length ? '<select class="rsel" data-k="round" aria-label="회차">' + rs.map(x => '<option value="' + x.id + '"' + (r && x.id === r.id ? ' selected' : '') + '>' + esc(x.title) + ' · ' + x.status + '</option>').join('') + '</select>' : '') + '</div></header>';
      if (!items().length || !r) e += '<div class="band err"><b>' + (!items().length ? '재고조사 품목이 아직 없어요.' : '재고조사 회차가 없어요.') + '</b> 재고조사 앱 관리자 화면에서 먼저 열어 주세요.<a class="btn" href="./" target="_blank">재고조사 앱 열기</a></div>';
      if (r) e += svClose(r);
      e += '<div class="pane">' + (EMBED === 'settle' ? settle(r) : buy(r)) + '</div>';
      main.innerHTML = e; svPaint(); return;
    }
    let h = '<header class="ahd"><div class="ahd-row">' + (ctx.fromHub && ctx.fromHub() ? '<button class="lnk" data-go="hub">‹ 뒤로</button>' : '') + '<h1>재고조사 · 관리자</h1>' +
      (rs.length ? '<select class="rsel" data-k="round" aria-label="회차">' + rs.map(x => '<option value="' + x.id + '"' + (r && x.id === r.id ? ' selected' : '') + '>' + esc(x.title) + ' · ' + x.status + '</option>').join('') + '</select>' : '') +
      '<span class="who">' + esc(ctx.who()) + '</span><button class="lnk" data-to-worker="1">근무자 화면</button><button class="lnk" data-admin-in="1">로그아웃</button></div>' +
      '<nav class="tabs">' + TABS.map(([k, n]) => '<button data-tab="' + k + '" class="' + (tab === k ? 'on' : '') + '">' + n + '</button>').join('') + '</nav></header>';
    if (!items().length && tab !== 'items' && tab !== 'repair') h += '<div class="band err"><b>품목이 아직 없어요.</b> \'품목 · 창고\' 탭에서 기본 품목을 넣어 주세요.<button data-tab="items">가기</button></div>';
    else if (!r && tab !== 'rounds' && tab !== 'items' && tab !== 'repair') h += '<div class="band err"><b>재고조사 회차가 없어요.</b> \'회차\' 탭에서 이번 달 조사를 열어 주세요.<button data-tab="rounds">가기</button></div>';
    h += '<div class="pane">' + (({ prog, settle, buy, room, office, repair: () => ctx.rep.admin(), items: itemsT, rounds: roundsT })[tab])(r) + '</div><p class="ver">재고조사 앱 ' + ctx.ver + '</p>';
    const sc = main.querySelector('.scroll'), st = sc ? sc.scrollTop : 0;
    main.innerHTML = h; svPaint();
    const s2 = main.querySelector('.scroll'); if (s2) s2.scrollTop = st;
  }

  // ---------- 진행 현황
  function prog(r) {
    if (!r) return '';
    let h = '';
    const neg = live('사우나').filter(x => qty(r, x.id) !== undefined && carryOf(r, x.id).src && carryOf(r, x.id).v + inbOf(r, x.id).v - qty(r, x.id) < 0);
    if (neg.length) h += '<div class="band err"><b>사우나 결산 확인 필요 ' + neg.length + '건</b> — 조사 재고가 (전월이월 + 입고)보다 많아요: ' + neg.map(x => esc(x.name)).join(', ') + '' + hubLink('settle', '결산 보기 (수불서 앱)') + '</div>';
    const card = (p, sub, extra) => {
      const L = live(p), d = L.filter(x => qty(r, x.id) !== undefined).length, t = L.length;
      const by = cntBy[p] ? Object.keys(cntBy[p]) : [];
      return '<div class="acard"><h2>' + p + ' 재고조사</h2><div class="s">' + sub + '</div>' +
        '<div class="big-n"><span class="num">' + d + '</span> <small>/ ' + t + '</small>' + (d === t && t ? '<span class="pill ok">다 셌음</span>' : '') + '</div>' +
        '<div class="meter"><i class="' + (d === t && t ? 'full' : '') + '" style="width:' + (t ? d / t * 100 : 0) + '%"></i></div>' + (extra ? extra(L) : '') +
        '<div class="s" style="margin-top:10px">입력한 사람: ' + (by.length ? by.map(n => esc(n || '(이름 없음)')).join(', ') : '아직 없음') + '</div>' +
        (d < t ? '<details><summary>안 센 품목 ' + (t - d) + '개 보기</summary><p class="left">' + L.filter(x => qty(r, x.id) === undefined).map(x => esc(x.name)).join(' · ') + '</p></details>' : '') + '</div>';
    };
    h += '<div class="grid2">' + card('객실', '하우스맨(키퍼) · 월말 1회', L => WAREHOUSES.map(w => { const l = L.filter(x => x.wh === w.id), d = l.filter(x => qty(r, x.id) !== undefined).length;
      return l.length ? '<div class="whrow"><span>' + esc(w.name) + '</span><div class="meter"><i class="' + (d === l.length ? 'full' : '') + '" style="width:' + d / l.length * 100 + '%"></i></div><span class="num">' + d + '/' + l.length + '</span></div>' : ''; }).join('')) +
      card('사우나', '사우나 근무자 · 월말 1회') +
      (live('사무실').length ? card('사무실', '사무실 · 월말 1회') : '<div class="acard"><h2>사무실 재고조사</h2><div class="s">아직 품목이 없어요. \'품목 · 창고\' 탭 맨 아래 \'사무실 품목\'에서 넣으면 근무자 첫 화면에 \'사무실 재고조사\' 버튼이 생겨요.</div><div class="tools"><button class="btn ghost" data-tab="items">품목 넣으러 가기</button></div></div>') + '</div>';
    h += '<div class="acard"><h2>' + esc(r.title) + ' · ' + r.status + '</h2><div class="s">조사일 ' + fmtDate(r.day) + '. 조사가 끝나면 → <b>사우나 결산</b>(사우나 재고 입력 · 확인) → <b>사우나 구매신청서</b> 작성·인쇄 → <b>조사 마감</b> 순서로 해 주세요. (사우나 재고는 근무자가 \'사우나 재고조사\'로 입력 · 결산 · 구매신청서는 <b>객실/사우나 수불서 › 사우나</b>)<br>' +
      '마감하면 근무자 휴대폰에서 숫자를 더 못 바꾸고, 이번 재고가 다음 달 \'전월이월\'로 넘어가요.</div><div class="tools">' +
      hubLink('settle', '📊 사우나 결산') + hubLink('sbuy', '🛒 사우나 구매신청서') + (r.status === '진행' ? '<button class="btn" data-close-round="1">조사 마감</button>' : '<button class="btn ghost" data-reopen="1">마감 풀기 (다시 진행)</button>') + '</div></div>';
    if (errs.length) h += '<details class="acard"><summary>📵 휴대폰 오류 ' + errs.length + '건</summary>' +
      '<div class="tools"><button class="btn ghost" data-clear-errs="1">오류 기록 모두 지우기</button><span class="s">다 확인했으면 지워 주세요. 새로 생기면 다시 나와요.</span></div>' +
      '<table class="t"><tr><th>시각</th><th>이름</th><th>버전</th><th>어디</th><th>내용</th></tr>' +
      errs.slice(0, 20).map(e => '<tr><td>' + esc(e.day || '') + ' ' + (e.at ? new Date(e.at).toTimeString().slice(0, 5) : '') + '</td><td>' + esc(e.name) + '</td><td class="sm">' + esc(e.ver || '') + '</td><td>' + esc(e.where) + '</td><td class="sm">' + esc(e.msg) + '</td></tr>').join('') + '</table></details>';
    return h;
  }

  // ---------- 수불서 앱 안에서도 마감 (2027-01-02 부소장 「마감 버튼이 없는데」): 회차(달) 마감 → 다음 달 새로 만들기. 소장 · 부소장만
  const nextOf = r => (r.m === 12 ? { y: r.y + 1, m: 1 } : { y: r.y, m: r.m + 1 });
  function svClose(r) {
    if (!canEdit()) return '';
    if (r.status === '진행') return '<div class="tools svclose"><button class="btn" data-close-round="1"' + (cntReady ? '' : ' disabled') + '>' + r.m + '월 마감</button><span class="s">객실 · 사무실 · 사우나 재고조사가 함께 마감돼요. 근무자는 더 못 고치고, 이번 재고가 다음 달 전월이월이 돼요.</span></div>';
    const n = nextOf(r), last = rounds()[0], canNew = last && last.id === r.id;
    return '<div class="tools svclose"><span class="pill ok">' + r.m + '월 마감됨</span>' + (canNew ? '<button class="btn" data-next-round="1">＋ ' + n.m + '월 새로 만들기</button>' : '') + '<button class="btn ghost" data-reopen="1">마감 풀기</button></div>';
  }
  function openRoundDoc(y, m) {
    const id = y + '-' + String(m).padStart(2, '0');
    if (rounds().some(x => x.id === id)) { toast('이미 있는 회차예요'); return false; }
    if (rounds().some(x => x.status === '진행')) { toast('진행 중인 회차를 먼저 마감해 주세요'); return false; }
    sel = want = id; newRound = null;
    w(S.set('inv_rounds/' + id, { title: y + '년 ' + m + '월 월말 재고조사', y, m, day: id + '-' + String(lastDay(y, m)).padStart(2, '0'), status: '진행', createdAt: S.SERVER_TIME, by: ctx.who() }), '회차를 열었어요 — 근무자 휴대폰에 나와요');
    return true;
  }
  // ---------- 사우나 결산
  function settleRows(r) {
    return live('사우나').map((x, i) => { const c = carryOf(r, x.id), b = inbOf(r, x.id), q = qty(r, x.id);
      return { x, no: i + 1, c, b, q, out: q === undefined ? undefined : c.v + b.v - q }; });
  }
  function settle(r) {
    if (!r) return '';
    const rows = settleRows(r), first = !prevRound(r), lock = r.status === '마감';
    return '<div class="note"><b>세는 것은 재고 하나만.</b> 전월이월 = 지난달 조사값, 당월입고 = 지난달 구매신청서에서 \'입고 완료\' 표시한 수량이 자동으로 들어가요. ' +
      '<b>당월출고 = 전월이월 + 당월입고 − 당월재고</b> 로 계산돼요. 흰 칸은 직접 고칠 수 있어요 (고친 칸은 \'직접\'). <b>당월출고를 고치면 당월재고가 거꾸로 맞춰져요</b> (재고 = 이월 + 입고 − 출고).<br><b>당월재고</b>는 근무자가 재고조사 앱 \'사우나 재고조사\'에서 넣은 값이 들어와요. 여기서 바로 고쳐도 돼요.' +
      (first ? '<br><b>첫 달이라 지난달 기록이 없어요</b> → 전월이월을 지금 쓰시는 세부결산 엑셀의 숫자로 한 번만 넣어 주세요.' : '') + '</div>' +
      '<div class="tools">' + saveBtn() + '<button class="btn" data-xls="settle">엑셀 내려받기 (소모품 세부결산 양식)</button>' + itemTools() + (cntReady ? '' : '<span class="s">불러오는 중…</span>') + '</div>' + syncBand() +
      '<div class="scroll"><table class="t sv"' + nmW() + '>' + SV_COLS + '<thead><tr><th>번호</th><th>품목</th><th>단위</th><th>전월이월</th><th>당월입고</th><th>당월출고</th><th>당월재고</th></tr></thead><tbody>' +
      rows.map(o => '<tr><td class="n no">' + o.no + '</td>' + nmCells(o.x, o.no) +
        '<td class="n" data-l="전월이월"><span class="src">' + o.c.src + '</span><input class="ni" data-k="carry" data-id="' + o.x.id + '" value="' + o.c.v + '"' + (lock ? ' disabled' : '') + '></td>' +
        '<td class="n" data-l="당월입고"><span class="src">' + o.b.src + '</span><input class="ni" data-k="inb" data-id="' + o.x.id + '" value="' + o.b.v + '"' + (lock ? ' disabled' : '') + '></td>' +
        '<td class="n' + (o.out !== undefined && o.out < 0 ? ' bad' : '') + '" data-l="당월출고"><input class="ni" data-k="sout" data-id="' + o.x.id + '" value="' + n0(o.out) + '" placeholder="—"' + (lock ? ' disabled' : '') + '>' + (o.out !== undefined && o.out < 0 ? ' ⚠' : '') + '</td>' +
        '<td class="n" data-l="당월재고 (입력)"><input class="ni" data-k="sq" data-id="' + o.x.id + '" value="' + n0(o.q) + '" placeholder="안 셈"' + (lock ? ' disabled' : '') + '></td></tr>').join('') + '</tbody></table></div>' + itemAddRow();
  }

  // ---------- ✏️ 결산 · 구매신청서에서 바로 품목 고치기 + 📋 수불서 소모품과 맞추기 (12/17, 소장 · 부소장만)
  let iEdit = false, syncPlan = null, syncBusy = false;
  const canEdit = () => !!(ctx.canEdit && ctx.canEdit());
  function nmCells(x, no) {
    if (!(iEdit && canEdit())) return '<td class="nm" data-no="' + no + '" data-u="' + esc(x.unit) + '">' + esc(x.name) + '</td><td class="c un" data-l="단위">' + esc(x.unit) + '</td>';
    return '<td class="nm ed" data-no="' + no + '"><div class="ie"><input class="ti" data-k="iname" data-id="' + x.id + '" value="' + esc(x.name) + '" aria-label="품목 이름">' +
      '<button class="mini" data-hide="' + x.id + '" title="이 품목 빼기 (품목 · 창고 탭에서 다시 쓸 수 있어요)">빼기</button></div></td>' +
      '<td class="c un" data-l="단위"><input class="ti tu" data-k="iunit" data-id="' + x.id + '" value="' + esc(x.unit) + '" aria-label="단위"></td>';
  }
  // 품목 고치기 칸 넓이 = 가장 긴 품목 이름이 다 보이게 (12/17)
  function nmW() {
    if (!(iEdit && canEdit())) return '';
    const L = items().filter(x => x.part === '사우나' && x.use !== false).reduce((a, x) => Math.max(a, [...String(x.name)].reduce((n, c) => n + (/[\x00-\x7f]/.test(c) ? 0.6 : 1), 0)), 0);
    return ' style="--nmw:' + Math.min(460, Math.max(230, Math.ceil(L * 15 + 26))) + 'px"';
  }
  function itemTools() {
    if (!canEdit()) return '';
    return '<button class="btn ghost" data-iedit="1" aria-pressed="' + iEdit + '">✏️ 품목 고치기</button><button class="btn ghost" data-ssync="1"' + (syncBusy ? ' disabled' : '') + '>📋 수불서 소모품과 맞추기</button>';
  }
  function itemAddRow() {
    if (!(iEdit && canEdit())) return '';
    return '<div class="tools"><input id="new-사우나" class="ti" placeholder="새 품목 이름 (맨 아래에 붙어요)" style="max-width:260px"><button class="btn" data-add="사우나">＋ 품목 추가</button><span class="s">이름 · 단위 칸을 고치면 바로 저장돼요 (결산 · 구매신청서 · 재고조사 모두 같이 바뀜)</span></div>';
  }
  function syncBand() {
    if (!syncPlan) return '';
    const p = syncPlan; if (p.err) return '<div class="band err"><b>수불서 소모품을 읽지 못했어요.</b> ' + esc(p.err) + '<button class="btn" data-ssync-cancel="1">닫기</button></div>';
    const up = p.ops.filter(o => o.k === 'upd' && o.ch.name), nw = p.ops.filter(o => o.k === 'new'), hd = p.ops.filter(o => o.k === 'hide');
    if (!p.ops.length) return '<div class="band ok"><b>이미 수불서 소모품 ' + p.rows + '개 품목과 같아요.</b><button class="btn" data-ssync-cancel="1">닫기</button></div>';
    const li = (L, f) => L.length ? '<ul class="sync">' + L.map(f).join('') + '</ul>' : '';
    return '<div class="band warn sync"><b>수불서 소모품(' + p.rows + '개)에 맞춰 이렇게 바꿔요</b> — 소모품 시트는 그대로, 결산 · 구매신청서 · 재고조사 품목만 바뀌어요.' +
      (up.length ? '<div><b>이름 맞춤 ' + up.length + '개</b>' + li(up, o => '<li>' + esc(o.from) + ' → <b>' + esc(o.to) + '</b></li>') + '</div>' : '') +
      (nw.length ? '<div><b>새로 넣음 ' + nw.length + '개</b> (소모품에는 있는데 빠져 있던 품목)' + li(nw, o => '<li>' + esc(o.to) + '</li>') + '</div>' : '') +
      (hd.length ? '<div><b>뺌 ' + hd.length + '개</b> (소모품에 없는 품목 · 지우지 않고 숨김)' + li(hd, o => '<li>' + esc(o.from) + '</li>') + '</div>' : '') +
      '<div class="tools"><button class="btn" data-ssync-apply="1">이대로 맞추기</button><button class="btn ghost" data-ssync-cancel="1">취소</button></div></div>';
  }
  // 수불서 '사우나 소모품' 시트 줄(행) → 지금 쓰던 재고조사 품목 (지난 기록이 이어지도록 같은 ID). 없으면 새로 만듦. 한 번 맞추면 품목에 sso(행 번호)가 남아 다음부터는 그걸로 찾음
  const SSO_MAP = { 4: 's02', 5: 's01', 10: 's03', 11: 's04', 12: 's05', 13: 's06', 15: 's10', 16: 's07', 17: 's12', 18: 's17', 19: 's11', 20: 's31', 21: 's13', 22: 's14', 24: 's15', 25: 's18', 26: 's16',
    28: 's32', 29: 's33', 32: 's19', 33: 's20', 34: 's21', 37: 's29', 38: 's34', 39: 's25', 40: 's27', 41: 's26', 42: 's22', 43: 's23', 44: 's24', 46: 's30', 47: 's28', 48: 's09', 49: 's08' };
  const SSO_UNIT = { 19: 'BOX', 21: 'BOX', 25: 'BOX' };
  async function ssoRows() {
    const res = await fetch(ctx.ssoUrl || '../hub/subul/att/sso.json', { cache: 'no-store' }); if (!res.ok) throw new Error('양식 파일 ' + res.status);
    const t = await res.json(), sh = t.sheets[0];
    let ov = {};
    try { const d = await S.get('subul/att_sso', true); if (d && d.json) ov = (JSON.parse(d.json).v || {})[sh.name] || {}; }
    catch (e) { throw new Error('소장 · 부소장 계정으로 열어 주세요 (' + ((e && e.code) || e) + ')'); }
    const val = a => (a in ov ? ov[a] : (sh.cells[a] ? sh.cells[a].v : null));
    const out = [];
    for (let r = 1; r <= sh.rows; r++) { const no = val('A' + r), nm = val('B' + r); if (typeof no === 'number' && nm !== null && String(nm).trim()) out.push({ row: r, no, name: String(nm).trim() }); }
    return out;
  }
  function planSync(rows) {
    const all = items().filter(x => x.part === '사우나'), byId = {}; all.forEach(x => { byId[x.id] = x; });
    const seed = {}; seedItems().forEach(x => { seed[x.id] = x.data; });
    const used = new Set(), ops = [];
    rows.forEach((o, i) => {
      const order = i + 1, unitFix = SSO_UNIT[o.row];
      let x = all.filter(y => y.sso === o.row && !used.has(y.id))[0] || (SSO_MAP[o.row] && !used.has(SSO_MAP[o.row]) ? byId[SSO_MAP[o.row]] : null);
      if (x) {
        used.add(x.id); const ch = {};
        if (x.name !== o.name) ch.name = o.name; if (x.order !== order) ch.order = order; if (x.sso !== o.row) ch.sso = o.row; if (x.use === false) ch.use = true;
        if (unitFix && x.unit !== unitFix) ch.unit = unitFix;
        if (Object.keys(ch).length) ops.push({ k: 'upd', id: x.id, ch, from: x.name, to: o.name });
      } else {
        const id = SSO_MAP[o.row] && !byId[SSO_MAP[o.row]] ? SSO_MAP[o.row] : 'ss' + String(o.row).padStart(2, '0'), sd = seed[id] || {};
        used.add(id);
        ops.push({ k: 'new', id, data: { part: '사우나', order, name: o.name, unit: unitFix || (/\(BOX\)/i.test(o.name) ? 'BOX' : (sd.unit || 'EA')), wh: '', code: sd.code || '', memo: sd.memo || '', use: true, sso: o.row }, to: o.name });
      }
    });
    all.filter(x => !used.has(x.id) && x.use !== false).forEach(x => ops.push({ k: 'hide', id: x.id, from: x.name }));
    return { rows: rows.length, ops };
  }

  // 결산 · 구매신청서 표의 앞 세 칸(번호 · 품목 · 단위)은 폭을 똑같이 (12/10 — 두 화면 품목 줄이 같은 자리에)
  const SV_COLS = '<colgroup><col style="width:52px"><col style="width:220px"><col style="width:64px"></colgroup>';
  // ---------- 사우나 구매신청서
  function buyDoc(r) { return (r && buys[r.id]) || {}; }
  // 1/2 부소장: 준 PDF 양식(32줄 + 빈 줄 2)으로 바꿈 — 품목은 buyform.js 고정, 결산 품목(48줄)과는 ID 로만 이어짐
  // 현재 재고 = 이번 조사 숫자가 있으면 그것, 없으면 여기서 직접 적은 수
  function buyRows(r) {
    const b = buyDoc(r), Q = b.qty || {}, has = v => v !== undefined && v !== null && v !== '';
    return BUY_FORM.map(f => {
      const c = qty(r, f.id), auto = has(c), q = Q[f.id], st = (b.st && b.st[f.id]) || '';
      const name = f.free ? Q['n' + f.no] || '' : f.name, unit = f.free ? Q['u' + f.no] || '' : f.unit, memo = has(Q['m' + f.no]) ? Q['m' + f.no] : f.memo;
      return { f, no: f.no, id: f.id, name, unit, memo, auto, stock: auto ? c : n0(Q['c' + f.no]), q: n0(q), st, cls: st || (name && !q ? 'gray' : '') };   // 발주수량 0 = 회색 (PDF 범례)
    });
  }
  const buyDate = d => { const [y, m, dd] = String(d || '').split('-'); return y ? '(신청일자 ' + y + '년  ' + (+m) + '월  ' + (+dd) + ' 일)' : ''; };
  const LEG = [['gray', '발주수량 0'], ['y', '입고 완료'], ['r', '미입고'], ['g', '긴급 요청 건']];
  function buyPaper(r) {
    const b = buyDoc(r), L = buyRows(r);
    const rows = L.map((x, i) => '<tr class="' + x.cls + (x.cls === 'gray' ? (x.no === 5 ? ' l5' : x.no >= 30 && x.no <= 32 ? ' mw' : '') : '') + '">' + (i ? '' : '<td class="gb" rowspan="' + L.length + '"></td>') + '<td class="c no">' + x.no + '</td><td class="c">' + esc(x.name) + '</td><td class="c">' + esc(x.stock) + '</td><td class="c">' + esc(x.unit) + '</td><td class="c">' + esc(x.q) + '</td><td class="c sm">' + esc(x.memo) + '</td></tr>').join('');
    return '<div class="paper pf"><div class="pfg"><div class="pfm"><h1>사 우 나 구 매 신 청 서</h1><div class="date">' + buyDate(b.date || r.day) + '</div>' +
      '<table><colgroup><col style="width:8.5%"><col style="width:5.5%"><col style="width:35.5%"><col style="width:12%"><col style="width:6.5%"><col style="width:8.5%"><col></colgroup><thead><tr><th>구 분</th><th></th><th>품 명</th><th>현재 재고</th><th>단위</th><th>구매수량</th><th>비고</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="leg">' + LEG.map(([k, t]) => '<div class="' + k + '"><i></i><span>' + t + '</span></div>').join('') + '</div></div></div>';
  }
  function buy(r) {
    if (!r) return '';
    const b = buyDoc(r), L = buyRows(r), n = L.filter(x => x.q).length;
    const sb = (id, k) => '<button data-bs="' + k + '" data-id="' + id + '" class="' + k + (b.st && b.st[id] === k ? ' on' : '') + '">' + ST[k] + '</button>';
    const tx = (key, v, ph, c) => '<input class="ti ' + (c || '') + '" data-k="bx" data-id="' + key + '" value="' + esc(v) + '" placeholder="' + ph + '" aria-label="' + ph + '">';
    return '<div class="note"><b>현재 재고는 이번 조사 숫자가 있으면 자동으로 들어가고, 없으면 직접 적어요.</b> 구매수량을 적으면 신청서가 바로 바뀌어요. 발주수량이 없는 줄은 회색, 긴급은 초록 · 입고 완료는 노랑 · 미입고는 주황이에요. ' +
      '물건이 들어오면 \'입고 완료\'를 눌러 주세요 → 다음 달 결산의 \'당월입고\'로 자동으로 들어가요.</div>' +
      '<div class="tools"><label class="s">신청 일자 <input type="date" data-k="bdate" value="' + esc(b.date || r.day) + '"></label>' +
      saveBtn() + '<button class="btn blue" data-print="buy">인쇄 · PDF 저장</button><button class="btn ghost" data-xls="buy">엑셀 내려받기</button>' +
      (canEdit() && r.status !== '마감' ? '<button class="btn ghost" data-borig="1">10월 1일 신청서 내용 넣기</button>' : '') + '<span class="s">' + n + '개 품목 신청</span></div>' +
      '<div class="split bfs"><div class="scroll"><table class="t sv bf"><colgroup><col style="width:40px"><col><col style="width:52px"><col style="width:74px"><col style="width:74px"><col style="width:112px"><col style="width:168px"></colgroup>' + '<thead><tr><th>번호</th><th>품목</th><th>단위</th><th>현재 재고</th><th>구매수량</th><th>비고</th><th>표시</th></tr></thead><tbody>' +
      L.map(x => '<tr><td class="n no">' + x.no + '</td>' +
        (x.f.free ? '<td class="nm" data-no="' + x.no + '">' + tx('n' + x.no, x.name, '품명 직접 적기') + '</td><td class="c un" data-l="단위">' + tx('u' + x.no, x.unit, '단위', 'tu') + '</td>'
          : '<td class="nm" data-no="' + x.no + '" data-u="' + esc(x.unit) + '">' + esc(x.name) + '</td><td class="c un" data-l="단위">' + esc(x.unit) + '</td>') +
        (x.auto ? '<td class="n auto" data-l="현재 재고 (조사)">' + x.stock + '</td>' : '<td class="n" data-l="현재 재고"><input class="ni" data-k="bc" data-id="c' + x.no + '" value="' + x.stock + '" placeholder="안 셈"></td>') +
        '<td data-l="구매수량"><input class="ni bqty" data-k="bq" data-id="' + x.id + '" value="' + x.q + '" placeholder="0"></td>' +
        '<td class="memo" data-l="비고">' + tx('m' + x.no, x.memo, '비고') + '</td>' +
        '<td class="st"><div class="stb">' + sb(x.id, 'g') + sb(x.id, 'y') + sb(x.id, 'r') + '</div></td></tr>').join('') + '</tbody></table></div>' +
      '<div class="pwrap"><div class="pscale">' + buyPaper(r) + '</div></div></div>';
  }

  // ---------- 객실 조사표 (지금 쓰는 '저장품 재고조사' 3단 표 그대로) · 사무실 조사표 (같은 틀, 11/9 신설)
  const PAPER = { 객실: { title: '저장품 재고조사', dept: '객실팀' }, 사무실: { title: '사무실 재고조사', dept: '객실팀 사무실' } };
  function roomNames(r, p) { p = p || '객실'; const by = cntBy[p] ? Object.keys(cntBy[p]).filter(Boolean) : []; return by.join(', '); }
  // 1/2 부소장: 예전 '저장품 재고조사' 양식처럼 품목 칸을 창고 색으로 (14층 분홍 · 지하4층 주황 · 16층 초록 · 7층 연두 · 미조사 회색)
  function roomPaper(r, p, edit) {
    p = p || '객실';
    const L = liveAll(p), per = Math.max(30, Math.ceil(L.length / 3));
    let rows = '';
    for (let i = 0; i < per; i++) rows += '<tr>' + [i, i + per, i + per * 2].map(k => { const x = L[k], skip = x && x.wh === SKIP;
      const bg = x && p === '객실' ? ' style="background:' + (WH_COLOR[skip ? 'skip' : x.wh] || WH_COLOR['']) + '"' : skip ? ' style="background:#D9D9D9"' : '';
      const q = !x ? '' : skip ? '<small>미조사</small>' : edit && r.status !== '마감' ? '<input class="ni rq" data-k="rq" data-id="' + x.id + '" value="' + n0(qty(r, x.id)) + '" placeholder="–" aria-label="' + esc(x.name) + ' 재고량">' : n0(qty(r, x.id));
      return '<td class="c">' + (k + 1) + '</td><td class="fn' + (skip ? ' skip' : '') + '"' + bg + '>' + (x ? esc(x.name) : '') + '</td><td class="n' + (skip ? ' skip' : '') + '">' + q + '</td>'; }).join('') + '</tr>';
    const leg = p === '객실' ? '<div class="wleg">' + WAREHOUSES.map(w => '<span style="--c:' + WH_COLOR[w.id] + '">' + esc(w.name) + '</span>').join('') + '<span style="--c:' + WH_COLOR.skip + '">미조사</span></div>' : '';
    return '<div class="paper pr"><h1>' + r.y + '년 ' + r.m + '월 ' + PAPER[p].title + '</h1><table><thead><tr>' + '<th style="width:30px">NO</th><th>품목</th><th style="width:58px">재고량</th>'.repeat(3) + '</tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="sign">이름 : ' + esc(roomNames(r, p)) + '<span>부서 : ' + PAPER[p].dept + '</span><span>조사일 : ' + fmtDate(r.day) + '</span></div>' + leg + '</div>';
  }
  function office(r) {
    if (!r) return '';
    if (!live('사무실').length) return '<div class="acard"><h2>사무실 품목이 아직 없어요</h2><div class="s">\'품목 · 창고\' 탭 맨 아래 \'사무실 품목\'에서 품목을 넣어 주세요. 넣는 순서대로 표에 나와요.</div><div class="tools"><button class="btn" data-tab="items">품목 넣으러 가기</button></div></div>';
    return '<div class="note">사무실 재고조사표예요. 객실 조사표와 같은 3단 표에 품목 순서대로 숫자가 채워지고, 이름 칸에는 입력한 사람이 자동으로 들어가요.</div>' +
      '<div class="tools"><button class="btn blue" data-print="office">인쇄 · PDF 저장</button><button class="btn ghost" data-xls="office">엑셀 내려받기</button></div>' +
      '<div class="pwrap"><div class="pscale">' + roomPaper(r, '사무실') + '</div></div>';
  }
  function room(r) {
    if (!r) return '';
    return '<div class="note">예전 <b>\'저장품 재고조사\' 양식 그대로</b>예요. 품목 칸 색 = 창고, 근무자가 이 양식에 바로 적은 숫자가 채워지고 <b>여기서도 재고량 칸에 바로 적을 수 있어요</b>. 이름 칸에는 입력한 사람이 자동으로 들어가요.</div>' +
      '<div class="tools"><button class="btn blue" data-print="room">인쇄 · PDF 저장</button><button class="btn ghost" data-xls="room">엑셀 내려받기</button></div>' +
      '<div class="pwrap"><div class="pscale">' + roomPaper(r, '객실', true) + '</div></div>';
  }

  // ---------- 품목 · 창고
  function itemsT() {
    if (!items().length) return '<div class="acard"><h2>품목이 아직 없어요</h2><div class="s">지금 쓰시는 양식의 품목(객실 ' + seedItems().filter(x => x.data.part === '객실').length + '개 · 사우나 ' + seedItems().filter(x => x.data.part === '사우나').length + '개)을 한 번에 넣어요.</div>' +
      '<div class="tools"><button class="btn" data-seed="1"' + (seeding ? ' disabled' : '') + '>' + (seeding ? '넣는 중…' : '기본 품목 넣기') + '</button></div></div>';
    const opt = v => WAREHOUSES.concat([{ id: SKIP, name: '미조사 (회색 · 안 셈)' }]).map(w => '<option value="' + w.id + '"' + (v === w.id ? ' selected' : '') + '>' + esc(w.name) + '</option>').join('');
    const all = p => sortItems(items().filter(x => x.part === p));
    const row = (x, i, L) => '<tr class="' + (x.use === false ? 'off' : x.wh === SKIP ? 'skip' : '') + '"><td class="n">' + (i + 1) + '</td>' +
      '<td><input class="ti" data-k="iname" data-id="' + x.id + '" value="' + esc(x.name) + '" maxlength="40">' + (x.addBy ? '<div class="wadd">근무자 추가 · ' + esc(x.addBy) + '</div>' : '') + '</td>' +
      '<td><input class="ti u" data-k="iunit" data-id="' + x.id + '" value="' + esc(x.unit) + '" maxlength="8"></td>' +
      (x.part === '객실' ? '<td><select data-k="iwh" data-id="' + x.id + '">' + opt(x.wh) + (WAREHOUSES.some(w => w.id === x.wh) || x.wh === SKIP ? '' : '<option value="" selected>창고 미지정</option>') + '</select></td>'
        : '<td class="sm">' + esc(x.code || '') + '</td>') +
      '<td class="c">' + (x.use === false ? '<button class="mini" data-reuse="' + x.id + '">다시 사용</button>' : '<button class="mini del" data-del="' + x.id + '">삭제</button>') + '</td>' +
      '<td class="c nowrap"><button class="mv" data-mv="-1" data-id="' + x.id + '"' + (i ? '' : ' disabled') + '>▲</button><button class="mv" data-mv="1" data-id="' + x.id + '"' + (i < L.length - 1 ? '' : ' disabled') + '>▼</button></td></tr>';
    const tbl = (p, h3) => { const L = all(p), sk = L.filter(x => x.wh === SKIP && x.use !== false).length; return '<div class="acard"><h2>' + h3 + ' <small>' + L.filter(x => x.use !== false && x.wh !== SKIP).length + '개 조사' + (sk ? ' · 미조사 ' + sk + '개' : '') + '</small></h2>' +
      '<div class="scroll"><table class="t"><thead><tr><th>순서</th><th>품목</th><th>단위</th><th>' + (p === '객실' ? '창고' : '자재코드') + '</th><th>삭제</th><th>순서</th></tr></thead><tbody>' + L.map((x, i) => row(x, i, L)).join('') + '</tbody></table></div>' +
      '<div class="tools"><input class="ti" id="new-' + p + '" placeholder="새 품목 이름" maxlength="40"><button class="btn ghost" data-add="' + p + '">' + p + ' 품목 추가</button></div></div>'; };
    return '<div class="note">고친 내용은 칸에서 나오면 바로 저장되고 근무자 휴대폰에도 바로 반영돼요.<br>' +
      '· 객실 품목의 창고를 <b>\'미조사\'</b>로 바꾸면 근무자 목록에서 빠지고, 조사표에는 <b>회색 줄</b>로 남아요 (다시 창고를 고르면 원래대로).<br>' +
      '· <b>삭제</b>는 품목을 목록과 조사표에서 완전히 지워요 (이미 센 숫자 기록은 남지만 표에는 안 나와요). 한 번 더 눌러야 지워져요.</div>' +
      '<div class="grid2">' + tbl('객실', '객실 품목') + tbl('사우나', '사우나 품목') + '</div>' + tbl('사무실', '사무실 품목');
  }

  // ---------- 회차
  function roundsT() {
    const rs = rounds(), open = rs.filter(x => x.status === '진행')[0];
    const now = seoulDate().split('-'), latestR = rs[0];
    let y = +now[0], m = +now[1];
    if (latestR && (latestR.y > y || (latestR.y === y && latestR.m >= m))) { y = latestR.y; m = latestR.m + 1; if (m > 12) { m = 1; y++; } }
    const nr = newRound || { y, m };
    return '<div class="acard"><h2>새 회차 열기</h2><div class="s">월말 재고조사 한 번 = 회차 하나. 열면 근무자 휴대폰에 바로 나와요.' + (open ? '<br><b>지금 진행 중: ' + esc(open.title) + '</b> — 먼저 마감해야 새 회차를 열 수 있어요.' : '') + '</div>' +
      '<div class="tools"><select data-k="ny">' + [y - 1, y, y + 1].map(v => '<option' + (v === nr.y ? ' selected' : '') + '>' + v + '</option>').join('') + '</select>년 ' +
      '<select data-k="nm">' + Array.from({ length: 12 }, (_, i) => '<option' + (i + 1 === nr.m ? ' selected' : '') + '>' + (i + 1) + '</option>').join('') + '</select>월 ' +
      '<button class="btn" data-open-round="1"' + (open ? ' disabled' : '') + '>' + nr.y + '년 ' + nr.m + '월 재고조사 열기</button></div></div>' +
      '<div class="acard"><h2>지난 회차</h2>' + (rs.length ? '<table class="t"><tr><th>회차</th><th>조사일</th><th>상태</th><th></th></tr>' + rs.map(x => '<tr><td>' + esc(x.title) + '</td><td>' + fmtDate(x.day) + '</td><td>' + x.status + '</td><td><button class="btn ghost sm" data-pick="' + x.id + '">보기</button></td></tr>').join('') + '</table>' : '<div class="s">아직 없어요.</div>') + '</div>';
  }

  // =====================================================================
  // 누르기 · 고치기
  // =====================================================================
  // 💾 저장 (12/17): 칸을 고치면 원래처럼 바로 저장되고, '저장' 단추는 쓰는 중인 칸까지 마저 저장한 뒤 '저장됨 시각'을 보여 줌
  const pend = new Set(); let svEdited = false, svAt = '', svErr = false;
  const hm = () => new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  function svPaint() {
    const t = svErr ? '⚠️ 저장 실패 · 인터넷 확인 후 다시 저장' : pend.size ? '저장 중…' : svEdited ? '고친 내용이 있어요 · 저장을 눌러 주세요' : svAt ? '✓ 저장됨 ' + svAt : '고치면 바로 저장돼요';
    document.querySelectorAll('.svst').forEach(e => { e.textContent = t; e.classList.toggle('need', svEdited || svErr); e.classList.toggle('ok', !svEdited && !svErr && !pend.size && !!svAt); });
    document.querySelectorAll('[data-save]').forEach(b => b.classList.toggle('need', svEdited || svErr));
  }
  const saveBtn = () => '<button class="btn ghost" data-undo="1" title="Ctrl+Z"' + (undoSt.length ? '' : ' disabled') + '>↶ 되돌리기</button><button class="btn savebtn" data-save="1">💾 저장</button><span class="svst" aria-live="polite"></span>';
  const w = (p, ok) => {
    pend.add(p); svErr = false; svEdited = false; svPaint();   // 칸을 벗어나면(change) 바로 저장 → 주황 표시 끔
    const done = p.then(() => { svAt = hm(); if (ok) toast(ok); }).catch(e => { svErr = true; toast('저장 실패: ' + ((e && e.code) || e)); report('관리자 저장', (e && e.code || '') + ' ' + (e && e.message || e)); });
    done.then(() => { pend.delete(p); svPaint(); });
    return done;
  };
  // ⌨️ 엑셀처럼 (1/1 부소장 「전체적으로 비슷하게」): Enter · ↓ 아래 줄 같은 칸, ↑ 위 줄 — 칸을 옮기면 그 칸은 바로 저장 (change)
  document.addEventListener('keydown', e => {
    const t = e.target; if (!(t && t.matches && t.matches('table.t.sv input[data-k]')) || e.isComposing) return;
    if (!['Enter', 'ArrowDown', 'ArrowUp'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    const k = t.dataset.k, tb = t.closest('tbody') || t.closest('table'), all = [...tb.querySelectorAll('input[data-k="' + k + '"]:not([disabled])')];
    const i = all.indexOf(t), n = all[i + (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1)];
    e.preventDefault(); if (!n) { t.blur(); return; }
    n.focus(); if (n.select) n.select(); n.scrollIntoView({ block: 'nearest' });
  });
  document.addEventListener('input', e => { if (e.target.closest && e.target.closest('.pane, .svpage, table.t.sv') && e.target.matches('input')) { svEdited = true; svPaint(); } });
  async function saveNow() {
    const a = document.activeElement; if (a && a.matches && a.matches('input, select')) a.blur();   // 쓰는 중인 칸 → change → 저장
    await new Promise(r => setTimeout(r, 60));
    svEdited = false; svPaint();
    await Promise.allSettled([...pend]);
    svAt = svErr ? svAt : hm(); svPaint();
    toast(svErr ? '저장하지 못한 칸이 있어요 · 인터넷을 확인해 주세요' : '모두 저장했어요');
  }
  function click(t) {
    const d = t.dataset, r = round();
    if (tab === 'repair' && !d.tab && ctx.rep.adminClick(t, { print, loadXl, box, fill, cellAll })) return;
    if (d.tab) { if (EMBED) { window.open('./', '_blank'); return; } tab = d.tab; ctx.redraw(); window.scrollTo(0, 0); return; }
    if (d.pick) { sel = d.pick; tab = 'prog'; ctx.redraw(); window.scrollTo(0, 0); return; }
    if (d.seed) {
      if (items().length || seeding) return;
      seeding = true; ctx.redraw();
      Promise.all(seedItems().map(x => S.set('inv_items/' + x.id, x.data))).then(() => { seeding = false; toast('기본 품목을 넣었어요'); ctx.redraw(); })
        .catch(e => { seeding = false; toast('넣지 못했어요: ' + (e && e.code || e)); ctx.redraw(); });
      return;
    }
    if (d.openRound) {
      const nr = newRound || {}; const y = +(nr.y || document.querySelector('[data-k=ny]').value), m = +(nr.m || document.querySelector('[data-k=nm]').value);
      if (!openRoundDoc(y, m)) return;
      tab = 'prog'; ctx.redraw(); return;
    }
    if (d.nextRound && r) { const n = nextOf(r); if (openRoundDoc(n.y, n.m)) ctx.redraw(); return; }
    if (d.closeRound && r) {
      if (!cntReady) { toast('조사 숫자를 불러오는 중이에요. 잠시 뒤 다시 눌러 주세요'); return; }   // 덜 읽은 채 마감하면 이월이 빠짐
      const all = items().filter(x => x.use !== false), left = all.filter(x => qty(r, x.id) === undefined).length;
      if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = left ? '안 센 품목 ' + left + '개 — 그래도 마감 (한 번 더 누르기)' : '정말 마감할까요? (한 번 더 누르기)'; t.classList.add('red'); return; }
      const final = {}; Object.keys(cnt).forEach(k => { if (cnt[k].qty !== null && cnt[k].qty !== undefined) final[k] = cnt[k].qty; });
      w(S.patch('inv_rounds/' + r.id, { status: '마감', final, closedAt: S.SERVER_TIME, closedBy: ctx.who() }), '마감했어요');
      return;
    }
    if (d.clearErrs) {
      if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = '오류 ' + errs.length + '건 정말 지울까요? (한 번 더 누르기)'; t.classList.add('red'); return; }
      const n = errs.length;
      w(Promise.all(errs.map(e => S.del('inv_errors/' + e.id))), '오류 기록 ' + n + '건을 지웠어요');
      return;
    }
    if (d.reopen && r) { w(S.patch('inv_rounds/' + r.id, { status: '진행' }), '다시 진행으로 바꿨어요'); return; }
    if (d.bs && r) { const b = buyDoc(r), cur = b.st && b.st[d.id]; w(S.patch('inv_buy/' + r.id, { st: { [d.id]: cur === d.bs ? null : d.bs }, date: b.date || r.day })); return; }
    if (d.borig && r) {   // 1/2: PDF(10월 1일 신청서)에 적힌 내용을 이 회차에 그대로 — 지금 적힌 구매수량 · 표시는 모두 지우고 바꿈
      if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = r.m + '월에 적힌 내용을 지우고 바꿀까요? (한 번 더 누르기)'; t.classList.add('red'); return; }
      const b = buyDoc(r), clr = o => { const x = {}; Object.keys(o || {}).forEach(k => { x[k] = null; }); return x; };
      w(S.patch('inv_buy/' + r.id, { date: BUY_ORIG.date, qty: Object.assign(clr(b.qty), BUY_ORIG.qty), st: Object.assign(clr(b.st), BUY_ORIG.st) }), '10월 1일 신청서 내용을 넣었어요'); return;
    }
    if (d.print && r) { print(d.print === 'buy' ? buyPaper(r) : roomPaper(r, d.print === 'office' ? '사무실' : '객실')); return; }
    if (d.xls && r) { xls(d.xls, r); return; }
    if (d.save) { saveNow(); return; }
    if (d.undo) { undo(); return; }
    if (d.iedit) { iEdit = !iEdit; ctx.redraw(); return; }
    if (d.hide) { const x = items().filter(i => i.id === d.hide)[0]; if (x) w(S.patch('inv_items/' + x.id, { use: false }), x.name + ' 뺐어요 (품목 · 창고 탭에서 다시 쓸 수 있어요)'); return; }
    if (d.ssync) {
      syncBusy = true; ctx.redraw();
      ssoRows().then(rows => { syncPlan = planSync(rows); }).catch(e => { syncPlan = { err: (e && e.message) || String(e) }; }).then(() => { syncBusy = false; ctx.redraw(); });
      return;
    }
    if (d.ssyncCancel) { syncPlan = null; ctx.redraw(); return; }
    if (d.ssyncApply && syncPlan && syncPlan.ops) {
      const ops = syncPlan.ops; syncPlan = null;
      Promise.all(ops.map(o => o.k === 'new' ? S.set('inv_items/' + o.id, o.data) : o.k === 'hide' ? S.patch('inv_items/' + o.id, { use: false }) : S.patch('inv_items/' + o.id, o.ch)))
        .then(() => toast('수불서 소모품 품목에 맞췄어요 (' + ops.length + '곳)')).catch(e => { toast('맞추기가 막혔어요: ' + ((e && e.code) || e)); report('소모품 맞추기', (e && e.code) || String(e)); });
      ctx.redraw(); return;
    }
    if (d.add) {
      const inp = document.getElementById('new-' + d.add), nm = (inp.value || '').trim(); if (!nm) { toast('새 품목 이름을 적어 주세요'); inp.focus(); return; }
      const L = items().filter(x => x.part === d.add), order = L.reduce((a, x) => Math.max(a, x.order || 0), 0) + 1;
      const id = ({ 객실: 'r', 사우나: 's', 사무실: 'o' })[d.add] + Date.now().toString(36);
      w(S.set('inv_items/' + id, { part: d.add, order, name: nm, unit: d.add === '사우나' ? 'EA' : '개', wh: d.add === '객실' ? WAREHOUSES[0].id : '', code: '', memo: '', use: true }), nm + ' 추가했어요');
      inp.value = '';
      return;
    }
    if (d.del) {
      const x = items().filter(i => i.id === d.del)[0]; if (!x) return;
      if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = '정말 삭제?'; t.classList.add('sure'); setTimeout(() => { if (t.isConnected) { delete t.dataset.sure; t.textContent = '삭제'; t.classList.remove('sure'); } }, 4000); return; }
      w(S.del('inv_items/' + x.id), x.name + ' 삭제했어요');
      return;
    }
    if (d.reuse) { w(S.patch('inv_items/' + d.reuse, { use: true }), '다시 사용해요'); return; }
    if (d.mv) {
      const x = items().filter(i => i.id === d.id)[0]; if (!x) return;
      const L = sortItems(items().filter(i => i.part === x.part)), k = L.indexOf(x), o = L[k + (+d.mv)]; if (!o) return;
      // 순서 번호를 1부터 다시 매기고 둘만 바꿈 (같은 번호가 섞여 있어도 안전)
      L.splice(k, 1); L.splice(k + (+d.mv), 0, x);
      L.forEach((it, i) => { if (it.order !== i + 1) w(S.patch('inv_items/' + it.id, { order: i + 1 })); });
      return;
    }
  }
  function num(v) { v = String(v).replace(/[^0-9]/g, ''); return v === '' ? null : Math.min(100000, +v); }
  // ↶ 되돌리기 (1/1 부소장): 결산 · 구매신청서에서 고친 칸을 하나씩 되돌림 (Ctrl+Z · ⌘Z 도) — 이 화면을 열어 둔 동안만, 최근 50번
  const undoSt = [];
  function undoPaint() { document.querySelectorAll('[data-undo]').forEach(b => { b.disabled = !undoSt.length; }); }
  function rec(i, r) {
    const d = i.dataset; if (i.value === i.defaultValue) return;
    let op = null;
    if ((d.k === 'carry' || d.k === 'inb') && r) op = { k: d.k, rid: r.id, id: d.id, prev: (r[d.k] || {})[d.id] ?? null };
    else if ((d.k === 'bq' || d.k === 'bc' || d.k === 'bx') && r) op = { k: 'bq', rid: r.id, id: d.id, prev: (buyDoc(r).qty || {})[d.id] ?? null, date: buyDoc(r).date || r.day };
    else if (d.k === 'sq' && r && r.status !== '마감') op = { k: 'sq', rid: r.id, id: d.id, prev: num(i.defaultValue) };
    else if (d.k === 'sout' && r && r.status !== '마감') op = { k: 'sq', rid: r.id, id: d.id, prev: qty(r, d.id) ?? null };
    else if (d.k === 'iname' || d.k === 'iunit') op = { k: d.k, id: d.id, prev: i.defaultValue };
    if (op) { op.nm = ((items().filter(x => x.id === d.id)[0] || {}).name || ''); undoSt.push(op); if (undoSt.length > 50) undoSt.shift(); setTimeout(undoPaint, 0); }
  }
  function undo() {
    const o = undoSt.pop(); undoPaint(); if (!o) { toast('되돌릴 게 없어요'); return; }
    const msg = '되돌렸어요' + (o.nm ? ' · ' + o.nm : '');
    if (o.k === 'carry' || o.k === 'inb') w(S.patch('inv_rounds/' + o.rid, { [o.k]: { [o.id]: o.prev } }), msg);
    else if (o.k === 'bq') w(S.patch('inv_buy/' + o.rid, { qty: { [o.id]: o.prev }, date: o.date }), msg);
    else if (o.k === 'sq') { const u = ctx.user(), by = (ctx.who() || ctx.name() || '').slice(0, 20) || '관리자'; w(S.add('inv_counts', { round: o.rid, part: '사우나', item: o.id, qty: o.prev, by, at: S.SERVER_TIME, clientAt: new Date(), uid: u && u.uid }).done, msg); }
    else if (o.k === 'iname') { if (o.prev) w(S.patch('inv_items/' + o.id, { name: o.prev }), msg); }
    else if (o.k === 'iunit') w(S.patch('inv_items/' + o.id, { unit: o.prev }), msg);
  }
  document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
    const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;   // 칸 안에서는 글자 되돌리기 (브라우저 기본)
    if (!document.querySelector('[data-undo]')) return;
    e.preventDefault(); undo();
  });
  function change(i) {
    const d = i.dataset, r = round();
    rec(i, r);
    if (tab === 'repair' && d.k !== 'round' && ctx.rep.adminChange(i)) return;
    if (d.k === 'round') { sel = i.value; ctx.redraw(); return; }
    if (d.k === 'ny' || d.k === 'nm') { newRound = { y: +document.querySelector('[data-k=ny]').value, m: +document.querySelector('[data-k=nm]').value }; ctx.redraw(); return; }
    if (d.k === 'carry' && r) { w(S.patch('inv_rounds/' + r.id, { carry: { [d.id]: num(i.value) } })); return; }
    if (d.k === 'sq' && r) {   // 사우나 당월재고 (12/10: 재고조사 앱 '사우나 재고조사' 대신 결산 표에서 바로) — 근무자 입력과 같은 inv_counts 한 줄
      if (r.status === '마감') return;
      const u = ctx.user(), by = (ctx.who() || ctx.name() || '').slice(0, 20) || '관리자';
      w(S.add('inv_counts', { round: r.id, part: '사우나', item: d.id, qty: num(i.value), by, at: S.SERVER_TIME, clientAt: new Date(), uid: u && u.uid }).done); return;
    }
    if (d.k === 'inb' && r) { w(S.patch('inv_rounds/' + r.id, { inb: { [d.id]: num(i.value) } })); return; }
    if (d.k === 'rq' && r) {   // 1/2: 객실 조사표(양식)에 바로 적기 — 근무자 입력과 같은 inv_counts 한 줄
      if (r.status === '마감') return;
      const u = ctx.user(), by = (ctx.who() || ctx.name() || '').slice(0, 20) || '관리자';
      w(S.add('inv_counts', { round: r.id, part: '객실', item: d.id, qty: num(i.value), by, at: S.SERVER_TIME, clientAt: new Date(), uid: u && u.uid }).done); return;
    }
    if (d.k === 'sout' && r) {   // 1/2 부소장: 당월출고도 바로 고치기 → 당월재고 = 이월 + 입고 − 출고 (재고 한 줄로 남김)
      if (r.status === '마감') return;
      const o = num(i.value), c = carryOf(r, d.id).v, b = inbOf(r, d.id).v, q = o === null ? null : c + b - o;
      if (q !== null && q < 0) { toast('출고가 (전월이월 + 당월입고) ' + (c + b) + '보다 많아요'); i.value = i.defaultValue; undoSt.pop(); undoPaint(); return; }
      const u = ctx.user(), by = (ctx.who() || ctx.name() || '').slice(0, 20) || '관리자';
      w(S.add('inv_counts', { round: r.id, part: '사우나', item: d.id, qty: q, by, at: S.SERVER_TIME, clientAt: new Date(), uid: u && u.uid }).done); return;
    }
    if ((d.k === 'bq' || d.k === 'bc') && r) { w(S.patch('inv_buy/' + r.id, { qty: { [d.id]: num(i.value) }, date: buyDoc(r).date || r.day })); return; }
    if (d.k === 'bx' && r) { w(S.patch('inv_buy/' + r.id, { qty: { [d.id]: i.value.trim().slice(0, 60) }, date: buyDoc(r).date || r.day })); return; }   // 비고 · 빈 줄 품명/단위
    if (d.k === 'bdate' && r) { if (i.value) w(S.patch('inv_buy/' + r.id, { date: i.value })); return; }
    if (d.k === 'iname') { const v = i.value.trim(); if (v) w(S.patch('inv_items/' + d.id, { name: v.slice(0, 40) })); return; }
    if (d.k === 'iunit') { w(S.patch('inv_items/' + d.id, { unit: i.value.trim().slice(0, 8) })); return; }
    if (d.k === 'iwh') { w(S.patch('inv_items/' + d.id, { wh: i.value }), '창고를 바꿨어요'); return; }
    if (d.k === 'iuse') { w(S.patch('inv_items/' + d.id, { use: i.checked })); return; }
  }

  // ---------- 인쇄 (A4 한 장) — 인쇄 창에서 'PDF로 저장'을 고르면 PDF
  function print(html) {
    const p = document.getElementById('print');
    p.innerHTML = html; document.body.classList.add('printing');
    const done = () => { document.body.classList.remove('printing'); p.innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => { try { window.print(); } catch (e) { toast('인쇄 창을 열지 못했어요'); done(); } }, 60);
  }

  // ---------- 엑셀 (지금 쓰는 양식 그대로)
  let xlP = null;
  function loadXl() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    if (!xlP) xlP = new Promise((ok, no) => { const s = document.createElement('script'); s.src = EXCELJS; s.onload = () => ok(window.ExcelJS); s.onerror = () => { xlP = null; no(new Error('엑셀 프로그램을 받지 못했어요 (인터넷 확인)')); }; document.head.appendChild(s); });
    return xlP;
  }
  const thin = { style: 'thin', color: { argb: 'FF000000' } }, box = { top: thin, left: thin, bottom: thin, right: thin };
  const fill = c => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + c } });
  function cellAll(ws, r1, r2, c1, c2, fn) { for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) fn(ws.getCell(r, c), r, c); }
  async function xls(kind, r) {
    let X; try { X = await loadXl(); } catch (e) { toast(e.message); return; }
    try {
      const wb = new X.Workbook(), { y, m, yy } = ym(r); let fname = '';
      wb.creator = '재고조사 앱';
      if (kind === 'settle') {
        const ws = wb.addWorksheet('원본'), rows = settleRows(r);
        ws.columns = [6, 30, 9, 9, 9, 9, 9, 9, 9, 9].map(w => ({ width: w }));
        ws.mergeCells('A1:J1'); ws.getCell('A1').value = yy + '년 ' + m + '월 소모품 세부결산 (단가변동 물품 익월 제외 예정)';
        ws.getCell('A1').font = { bold: true, size: 14 }; ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' }; ws.getRow(1).height = 30;
        ws.mergeCells('A2:A3'); ws.mergeCells('B2:B3'); ['C2:D2', 'E2:F2', 'G2:H2', 'I2:J2'].forEach(a => ws.mergeCells(a));
        ws.getCell('A2').value = 'NO'; ws.getCell('B2').value = '품목'; ws.getCell('C2').value = '전월이월'; ws.getCell('E2').value = '당월입고'; ws.getCell('G2').value = '당월출고'; ws.getCell('I2').value = '당월재고';
        ['C', 'E', 'G', 'I'].forEach(c => { ws.getCell(c + '3').value = '수량'; ws.getCell(String.fromCharCode(c.charCodeAt(0) + 1) + '3').value = '금액'; });
        rows.forEach((o, i) => { const rr = 4 + i; ws.getRow(rr).values = [o.no, o.x.name, o.c.v, 0, o.b.v, 0, o.out === undefined ? null : o.out, 0, o.q === undefined ? null : o.q, 0]; });
        const last = 3 + rows.length;
        cellAll(ws, 2, last, 1, 10, (c, rr, cc) => { c.border = box; c.alignment = { horizontal: cc === 2 && rr > 3 ? 'left' : 'center', vertical: 'middle' }; if (rr <= 3) { c.fill = fill('EDEDED'); c.font = { bold: true }; } });
        fname = yy + '년 ' + m + '월 소모품 세부결산.xlsx';
      } else if (kind === 'buy') {
        const ws = wb.addWorksheet('구매원본'), b = buyDoc(r), L = buyRows(r), n = L.length, last = 4 + n;
        ws.columns = [2, 8, 5, 30, 11, 7, 9, 22, 3, 8, 14].map(w => ({ width: w }));
        ws.mergeCells('B2:H2'); ws.getCell('B2').value = '사 우 나 구 매 신 청 서'; ws.getCell('B2').font = { size: 24 }; ws.getCell('B2').alignment = { horizontal: 'center', vertical: 'middle' }; ws.getRow(2).height = 44;
        ws.mergeCells('B3:H3'); ws.getCell('B3').value = buyDate(b.date || r.day); ws.getCell('B3').font = { size: 9 }; ws.getCell('B3').alignment = { horizontal: 'right' };
        ws.getRow(4).values = [null, '구 분', null, '품 명', '현재 재고', '단위', '구매수량', '비고']; ws.getRow(4).height = 24;
        L.forEach((x, i) => { const rr = 5 + i, v = k => (k === '' ? null : k); ws.getRow(rr).values = [null, null, x.no, v(x.name), v(x.stock), v(x.unit), v(x.q), v(x.memo)]; ws.getRow(rr).height = 21;
          if (x.cls) cellAll(ws, rr, rr, 4, x.cls === 'gray' && x.no >= 30 && x.no <= 32 ? 7 : 8, c => { c.fill = fill(x.cls === 'gray' && x.no === 5 ? 'BFBFBF' : ST_FILL[x.cls]); }); });
        ws.mergeCells('B5:B' + last);
        cellAll(ws, 2, last, 2, 8, (c, rr, cc) => { c.border = box; if (rr > 3) { c.alignment = { horizontal: 'center', vertical: 'middle', shrinkToFit: cc === 8 }; c.font = { size: rr === 4 || cc === 8 || cc === 3 ? 9 : 11 }; } });
        LEG.forEach(([k, t], i) => { const rr = 5 + i * 2; ws.getCell('J' + rr).fill = fill(ST_FILL[k]); ws.getCell('K' + rr).value = t; ws.getCell('K' + rr).alignment = { horizontal: 'center', vertical: 'middle' }; });
        ws.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1, printArea: 'B2:K' + last };
        fname = '사우나 구매신청서 ' + (b.date || r.day) + '.xlsx';
      } else {
        const p = kind === 'office' ? '사무실' : '객실', T = PAPER[p];
        const ws = wb.addWorksheet('재고조사'), L = liveAll(p), per = Math.max(30, Math.ceil(L.length / 3));
        ws.columns = [5, 20, 9, 5, 20, 9, 5, 20, 9].map(w => ({ width: w }));
        ws.mergeCells('A1:I1'); ws.getCell('A1').value = y + '년 ' + m + '월 ' + T.title; ws.getCell('A1').font = { bold: true, size: 16 }; ws.getCell('A1').alignment = { horizontal: 'center' }; ws.getRow(1).height = 30;
        ws.getRow(3).values = ['NO', '품목', '재고량', 'NO', '품목', '재고량', 'NO', '품목', '재고량'];
        for (let i = 0; i < per; i++) { const v = []; [i, i + per, i + per * 2].forEach(k => { const x = L[k]; v.push(k + 1, x ? x.name : null, x && x.wh === SKIP ? '미조사' : x && qty(r, x.id) !== undefined ? qty(r, x.id) : null); }); ws.getRow(4 + i).values = v; }
        cellAll(ws, 3, 3 + per, 1, 9, (c, rr, cc) => { c.border = box; c.alignment = { horizontal: cc % 3 === 2 && rr > 3 ? 'left' : 'center', vertical: 'middle' }; if (rr === 3) { c.fill = fill('EDEDED'); c.font = { bold: true }; }
          if (rr > 3) { const k = (rr - 4) + Math.floor((cc - 1) / 3) * per, x = L[k]; if (x && x.wh === SKIP) { c.fill = fill('D9D9D9'); c.font = { color: { argb: 'FF808080' } }; } } });
        const fr = 5 + per; ws.mergeCells('A' + fr + ':I' + fr); ws.getCell('A' + fr).value = '이름 : ' + roomNames(r, p) + '          부서 : ' + T.dept + '          조사일 : ' + fmtDate(r.day);
        ws.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1 };
        fname = y + '년 ' + m + '월 ' + T.title + '.xlsx';
      }
      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = fname;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      toast(fname + ' 내려받았어요');
    } catch (e) { toast('엑셀을 만들지 못했어요: ' + (e && e.message || e)); report('엑셀', e && e.message || e); }
  }

  return { start, stop, startWorker, render, click, change, svPaint, _test: { settleRows: r => settleRows(r), round, tab: k => { tab = k; ctx.redraw(); } } };
}
