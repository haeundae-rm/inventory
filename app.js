// 재고조사 앱 (Firebase) — 근무자(하우스맨 · 사우나 근무자) 휴대폰 화면 + 관리자 로그인 · 공통 도구
// 2026-11-07 첫 버전. 데이터 읽기·쓰기는 store.js 한 곳, 관리자 화면은 admin.js 한 모듈 (나중에 '객실 통합 관리' 메뉴로 옮기기 쉽게)
import * as S from './store.js';
import { WAREHOUSES, WH_COLOR, SAUNA_GROUPS, SAUNA_GROUPS_SSO } from './items.js';
import { setupAdmin } from './admin.js';
import { setupRepairs } from './repairs.js';

const APP_VER = '2027.01.02-7';
const PARTS = ['객실', '사우나', '사무실'];
// 관리자 = 보안 규칙 isAdmin 과 같은 목록 (UID 는 공개돼도 되는 값)
const ADMINS = [
  { uid: 'Fz4T5ZzIxShOdVkNpF9gzMmOLED2', label: '부소장', email: 'unieshaeundae+sub@gmail.com' },
  { uid: 'iw2orXgIgPgTbLUQa0b41XJ9Dvd2', label: '소장', email: 'unieshaeundae+admin@gmail.com' }
];

// ---------- 상태
// ?embed=settle|buy : '객실/사우나 수불서' 앱(허브) 안에 끼워 쓰는 사우나 결산 · 구매신청서 (2026-12-10). 관리자 로그인만 · 머리 · 근무자 화면 없음
const EMBED = (v => (v === 'settle' || v === 'buy' ? v : null))(new URLSearchParams(location.search).get('embed'));
// ?go=settle|buy (12/14): 허브 '미화 / 사우나' · 근무자 앱(hub/cs, 공통 4자리)에서 바로 여는 사우나 결산 · 구매신청서 — 사우나 근무자(조태현)가 적어서 부소장에게 전달
//   재고조사 첫 화면에서는 두 버튼을 뺌. 화면은 예전 근무자 화면(screen 'sv')과 같음, ‹ 뒤로 = 허브 · 근무자 앱으로 돌아감
const GO = (v => (v === 'settle' || v === 'buy' ? v : null))(new URLSearchParams(location.search).get('go'));
let user = null, isAdm = false, mode = 'worker';           // mode: worker / admin
let items = [], itemsReady = false, rounds = [], roundsReady = false;
let name = lsGet('inv_name') || '', part = null, wh = null, screen = 'home', filter = 'all', sv = null;   // sv: 사우나 근무자 결산 'settle' · 구매신청서 'buy' (12/10)
// 앱을 다시 열어도 보던 곳(구분·창고)으로 돌아감 (휴대폰이 잠기거나 새로 고침돼도)
if (GO) { screen = 'sv'; sv = GO; }
else try { const p = JSON.parse(lsGet('inv_pos') || 'null'); if (p && name && PARTS.indexOf(p.part) >= 0) { part = p.part; wh = p.wh === undefined ? null : p.wh; screen = p.screen === 'count' || p.screen === 'wh' || p.screen === 'form' ? p.screen : 'home'; } } catch (e) {}
function savePos() { if (GO) return; lsSet('inv_pos', part ? JSON.stringify({ part, wh, screen }) : null); }
let cnt = {}, cntSub = null, cntKey = '', cntReady = false;   // 근무자: 이 회차·구분 기록 { 품목ID: { qty, pending, at, by } }
const drafts = {}, timers = {};                              // 누르는 중인 숫자 (0.7초 뒤 저장)
let failed = 0, dlg = null, busy = false, newVer = '', renderLater = false, subs = [];
// 휴대폰(손가락) = 숫자를 누르면 큰 숫자판이 뜸 (직접 입력, 11/9). PC(마우스) = 칸에 바로 타자
const TOUCH = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
let pad = null;   // { id, v: '12', fresh } — 숫자판
let addDlg = null;   // { name, unit, err } — 근무자 '항목 추가' 창 (11/9)

// ---------- ‹ 뒤로 (1/2 소장님): 언제나 한 칸. 휴대폰 뒤로도 같은 순서 (허브 ui/back.js — 못 받으면 예전처럼)
const BACK = window.Back || null, depthOf = () => (mode === 'admin' || screen === 'home' || (screen === 'sv' && GO) ? 0 : screen === 'count' && part === '객실' ? 3 : screen === 'wh' ? 2 : 1);
const fromHub = () => !!(BACK && BACK.inn);   // 허브에서 들어왔을 때만 첫 화면에도 ‹ 뒤로 (근무자가 앱으로 바로 열면 없음)
if (BACK) BACK.before = () => flushAll();   // 🏠 첫 화면으로 갈 때도 치던 숫자부터 저장
if (BACK) BACK.view(depthOf, () => { flushAll(); const dp = depthOf(); screen = dp === 3 ? 'wh' : dp === 2 ? 'form' : 'home'; filter = 'all'; if (screen === 'home') part = null; update(); window.scrollTo(0, 0); });

// ---------- 도구
const $ = s => document.querySelector(s);
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
export function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
export function seoulDate(t) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t ? new Date(t) : new Date()); }
function hm(ms) { if (!ms) return ''; const d = new Date(ms); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
let toastT = 0;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2800); }
function errText(e) {
  const c = e && e.code || '';
  if (/wrong-password|invalid-credential|invalid-login/.test(c)) return '비밀번호가 맞지 않아요.';
  if (/too-many-requests/.test(c)) return '여러 번 틀려서 잠시 막혔어요. 몇 분 뒤 다시 해 주세요.';
  if (/network/.test(c)) return '인터넷 연결을 확인해 주세요.';
  if (/permission-denied/.test(c)) return '권한이 없어요 (보안 규칙에 막힘).';
  return (e && e.message) || String(e);
}
const sortItems = a => a.slice().sort((x, y) => (x.order || 0) - (y.order || 0) || String(x.id).localeCompare(String(y.id)));
const live = p => sortItems(items.filter(x => x.part === p && x.use !== false && x.wh !== 'skip'));   // 'skip' = 미조사 (11/9) → 근무자 목록에서 뺌
function openRound() { return rounds.filter(r => r.status === '진행').sort((a, b) => b.id.localeCompare(a.id))[0] || null; }
// 같은 품목 기록이 여러 줄이면 마지막(누른 시각) 줄이 지금 값
export function latest(docs) {
  const m = {};
  docs.forEach(d => { const x = d.data, t = x.clientAt || x.at || 0, o = m[x.item]; if (!o || t >= o.t) m[x.item] = { qty: x.qty, by: x.by, t, at: x.at, pending: d.pending, part: x.part }; });
  return m;
}

// =====================================================================
// 시작 · 로그인 · 구독
// =====================================================================
S.onUser(u => {
  user = u;
  subs.forEach(f => f()); subs = [];
  if (!u) { S.signInAnon().catch(e => { $('#main').innerHTML = '<div class="notice"><strong>연결하지 못했어요.</strong><br>' + esc(errText(e)) + '<br>인터넷을 확인하고 다시 열어 주세요.</div>'; }); return; }
  isAdm = !u.anon && ADMINS.some(a => a.uid === u.uid);
  if (isAdm && !GO && (EMBED || lsGet('inv_mode') !== 'worker')) mode = 'admin'; else mode = 'worker';
  const lost = e => { report('읽기', (e && e.code || '') + ' ' + (e && e.message || e)); };
  subs.push(S.listenQuery('inv_items', null, docs => { items = docs.map(d => Object.assign({ id: d.id }, d.data)); itemsReady = true; update(); }, lost));
  subs.push(S.listenQuery('inv_rounds', null, docs => { rounds = docs.map(d => Object.assign({ id: d.id }, d.data)); roundsReady = true; update(); }, lost));
  REP.stop(); REP.start();
  if (isAdm) ADM.start(); else ADM.startWorker();
  update();
});

function watchCounts() {
  const r = openRound(), key = r && part ? r.id + '|' + part : '';
  if (key === cntKey) return;
  if (cntSub) { cntSub(); cntSub = null; }
  cntKey = key; cnt = {}; cntReady = false;
  if (!key) return;
  cntSub = S.listenQuery('inv_counts', [['round', '==', r.id], ['part', '==', part]], docs => {
    cnt = latest(docs); cntReady = true;
    Object.keys(drafts).forEach(k => { if (!timers[k] && cnt[k] && cnt[k].qty === drafts[k]) delete drafts[k]; });
    update();
  }, e => report('기록 읽기', (e && e.code || '') + ' ' + (e && e.message || e)));
}

// 숫자 저장: 줄을 쌓기만 함 (고치기·지우기 없음 — 마지막 줄이 지금 값)
// qty = null 은 '지움'(안 셈으로 되돌림) — 0 에서 − 를 한 번 더 누르거나 칸을 비울 때 (11/7)
function saveQty(id) {
  const r = openRound(); const q = drafts[id];
  delete timers[id];
  if (!r || q === undefined) return;
  const cur = cnt[id] ? cnt[id].qty : null;
  if (cur === q) { delete drafts[id]; drawItem(id); drawHead(); return; }
  const w = S.add('inv_counts', { round: r.id, part, item: id, qty: q, by: name, at: S.SERVER_TIME, clientAt: new Date(), uid: user.uid });
  w.done.then(() => { drawSync(); }).catch(e => {
    failed++; report('저장', id + ' ' + (e && e.code || '') + ' ' + (e && e.message || e));
    toast('저장이 막혔어요: ' + errText(e)); update();
  });
}
function setDraft(id, q) {
  if (q !== null) q = Math.max(0, Math.min(100000, Math.round(q)));
  drafts[id] = q; clearTimeout(timers[id]);
  timers[id] = setTimeout(() => saveQty(id), 700);
  drawItem(id); drawHead();
}
function flushAll() { Object.keys(timers).forEach(k => { clearTimeout(timers[k]); saveQty(k); }); }
window.addEventListener('pagehide', flushAll);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });

// =====================================================================
// 그리기
// =====================================================================
function update() {
  watchCounts();
  if (typing()) { renderLater = true; drawSync(); return; }
  render();
}
// 칸에 숫자를 넣는 중이면 화면을 다시 그리지 않음 (커서가 사라지지 않게) → 칸에서 나오면 그림
function typing() { const a = document.activeElement; return !!(a && a.matches && a.matches('#main input:not([type=checkbox]):not([type=date])')); }
function render() {
  renderLater = false; savePos();
  if (EMBED && !(user && isAdm)) { document.body.classList.add('adm'); $('#top').innerHTML = ''; $('#main').innerHTML = '<div class="notice"><strong>' + (user ? '소장 · 부소장 계정으로만 볼 수 있어요.' : '불러오는 중이에요…') + '</strong>' + (user ? '<br>수불서 앱에서 로그인한 뒤 새로고침해 주세요.' : '') + '</div>'; return; }
  if (mode === 'admin' && isAdm) { document.body.classList.add('adm'); $('#top').innerHTML = ''; ADM.render($('#main'), null); drawBands(); return; }
  document.body.classList.remove('adm');
  const r = openRound();
  let back = fromHub() ? 'hub' : '', title = '재고조사', sub = r ? r.title : '';
  if (screen === 'wh') { back = 'form'; title = '객실 · 창고별로 세기'; }
  if (screen === 'form') { back = 'home'; title = '객실 재고조사'; sub = (name || '') + (r ? ' · ' + r.title : ''); }
  if (screen === 'repair') { back = 'home'; title = '가구 보수 접수'; sub = name || ''; }
  if (screen === 'sv') { back = GO ? 'exit' : 'home'; title = sv === 'settle' ? '사우나 결산' : '사우나 구매신청서'; sub = name || ''; }
  if (screen === 'count') { back = part === '객실' ? 'wh' : 'home'; title = part === '객실' ? whName(wh) : part + ' 재고조사'; sub = (name || '') + (r ? ' · ' + r.title : ''); }
  $('#top').innerHTML = '<div class="top-row">' + (back ? '<button class="back" data-go="' + back + '">‹ 뒤로</button>' : '') + '<h1>' + esc(title) + '</h1></div>' +
    (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') + '<div class="sync" id="sync"></div>';
  drawSync(); drawBands();
  document.documentElement.style.setProperty('--top-h', $('#top').offsetHeight + 'px');
  const m = $('#main');
  if (!user || !itemsReady || !roundsReady) { m.innerHTML = '<div class="notice"><strong>불러오는 중이에요…</strong></div>'; return; }
  if (screen === 'repair') return REP.worker(m, name);   // 가구 보수는 재고조사 회차와 상관없이 언제나
  document.body.classList.toggle('svpage', screen === 'sv'); document.body.classList.toggle('wform', screen === 'form');
  if (screen === 'sv') return ADM.render(m, sv);           // 사우나 근무자: 결산 · 구매신청서 보고 고침 (관리자 화면과 같은 표)
  if (!r) { screen = 'home'; return homeV(m, null); }
  if (screen === 'home' || !part) return homeV(m, r);
  if (screen === 'wh') return whV(m);
  if (screen === 'form') return formV(m, r);
  if (screen === 'done') return doneV(m);
  countV(m);
}
function adminLink() { return '<button class="adminin" data-admin-in="1">' + (isAdm ? '관리자 화면으로' : '관리자 로그인') + '</button>'; }
function whName(id) { return (WAREHOUSES.filter(w => w.id === id)[0] || { name: '창고 미지정' }).name; }
function whList() { const ids = WAREHOUSES.map(w => w.id); const extra = live('객실').some(x => ids.indexOf(x.wh) < 0); return extra ? WAREHOUSES.concat([{ id: '', name: '창고 미지정' }]) : WAREHOUSES; }
const inWh = (x, id) => id ? x.wh === id : WAREHOUSES.every(w => w.id !== x.wh);
function homeV(m, r) {
  const nR = live('객실').length, nS = live('사우나').length, nO = live('사무실').length;
  // 12/14: 사우나 결산 · 구매신청서 버튼은 허브 '미화 / 사우나' · 근무자 앱으로 옮김 (?go=settle|buy)
  const repair = '<button class="big repair" data-repair="1"><span class="t">가구 보수 접수</span><span class="d">소파쿠션 · 소파 본체 · 의자 — 고장 난 가구를 바로 접수</span></button>';
  m.innerHTML = '<section class="card"><label class="l" for="nm">이름</label><input class="txt" id="nm" maxlength="20" autocomplete="off" placeholder="이름을 적어 주세요" value="' + esc(name) + '"></section>' +
    (!r ? '<div class="notice"><strong>지금 진행 중인 재고조사가 없어요.</strong><br>관리자가 이번 달 조사를 열면 여기에 나와요.</div>' + repair + adminLink() : '') +
    (!r ? '' : '<button class="big" data-part="객실"><span class="t">객실 재고조사</span><span class="d">하우스맨(키퍼) · 창고 ' + WAREHOUSES.length + '곳 · ' + nR + '개 품목</span></button>' +
    '<button class="big" data-part="사우나"><span class="t">사우나 재고조사</span><span class="d">사우나 근무자 · ' + nS + '개 품목</span></button>' +   // 12/11 다시 살림 (근무자 입력)
    (nO ? '<button class="big" data-part="사무실"><span class="t">사무실 재고조사</span><span class="d">사무실 · ' + nO + '개 품목</span></button>' : '') + repair +
    '<p class="hint">· 숫자 칸을 누르면 숫자판이 떠서 직접 입력할 수 있어요.<br>· 숫자를 넣으면 바로 휴대폰에 저장돼요.<br>· 인터넷이 끊겨도 괜찮아요. 연결되면 자동으로 보내요.</p>' + adminLink());
}
function prog(list) { return [list.filter(x => has(x.id)).length, list.length]; }
function has(id) { const v = valOf(id); return v !== ''; }
function valOf(id) { const v = drafts[id] !== undefined ? drafts[id] : cnt[id] ? cnt[id].qty : null; return v === null || v === undefined ? '' : v; }
function bar(d, t) { return '<div class="meter"><i class="' + (t && d === t ? 'full' : '') + '" style="width:' + (t ? d / t * 100 : 0) + '%"></i></div>'; }
function whV(m) {
  const all = live('객실'); const [d, t] = prog(all);
  m.innerHTML = '<div class="card head"><div class="row"><b>전체 <span class="num">' + d + ' / ' + t + '</span></b><span class="pill ' + (d === t ? 'ok' : '') + '">' + (d === t ? '다 셌음' : '남은 ' + (t - d) + '개') + '</span></div>' + bar(d, t) + '</div>' +
    '<p class="hint" style="margin:0 2px">창고를 골라 주세요.</p>' +
    whList().map(w => { const l = all.filter(x => inWh(x, w.id)); if (!l.length) return ''; const [a, b] = prog(l);
      return '<button class="big wh" data-wh="' + w.id + '"><span class="row"><span class="t">' + esc(w.name) + '</span><span class="pill ' + (a === b ? 'ok' : '') + '">' + (a === b ? '완료' : a + ' / ' + b) + '</span></span>' + bar(a, b) + '</button>'; }).join('') +
    '<button class="btn" data-finish="1">객실 조사 다 했어요</button>';
}
// ---------- 📋 객실 재고조사 = 예전 '저장품 재고조사' 양식 그대로 (1/2 부소장: 한눈에 보이게 · 양식에 바로 적기)
//   NO · 품목 · 재고량 3단 표 (휴대폰은 1단), 품목 칸 색 = 창고. 창고별로 세기(예전 화면)는 아래 버튼으로
function formRow(x, n) {
  const v = valOf(x.id), h = v !== '';
  const q = TOUCH ? '<button class="qty fq' + (h ? '' : ' empty') + '" data-pad="' + x.id + '" aria-label="' + esc(x.name) + ' 재고량">' + (h ? v : '–') + '</button>'
    : '<input class="qty fq" inputmode="numeric" pattern="[0-9]*" data-id="' + x.id + '" value="' + v + '" placeholder="–" aria-label="' + esc(x.name) + ' 재고량">';
  return '<tr class="fi' + (h ? ' has' : '') + '" id="it-' + x.id + '" data-n="' + n + '"><td class="no">' + n + '</td><td class="fn" style="background:' + (WH_COLOR[x.wh] || WH_COLOR['']) + '"><span class="ft">' + esc(x.name) +
    (x.unit ? ' <small>' + esc(x.unit) + '</small>' : '') + '</span></td><td class="fqc">' + q + '</td></tr>';
}
function legHtml() { const L = live('객실'); return whList().map(w => { const l = L.filter(x => inWh(x, w.id)); if (!l.length) return ''; const [a, b] = prog(l); return '<span class="wl" style="--c:' + (WH_COLOR[w.id] || WH_COLOR['']) + '"><i></i>' + esc(w.name) + ' <b>' + a + '/' + b + '</b></span>'; }).join(''); }
function drawLeg() { const el = document.querySelector('.wlegs'); if (el) el.innerHTML = legHtml(); document.querySelectorAll('.form3 tr.fg').forEach(tr => { const nm = tr.querySelector('b').textContent; const w = whList().find(x => x.name === nm); if (!w) return; const [a, b] = prog(live('객실').filter(x => inWh(x, w.id))); tr.querySelector('span').textContent = a + ' / ' + b + (a === b ? ' ✓' : ''); }); }
function formV(m, r) {
  // 1/2 부소장 「시인성 최우선」: 창고별로 묶고 창고마다 색 띠 제목 (NO 는 양식 순서 그대로)
  // 1/2 부소장 「항목별로 나누면 더 좋을 것 같아 · 글자 두 줄 안 되게」: 첫째 칸 14층 · 둘째 칸 지하4층 · 셋째 칸 나머지(16층 · 7층). 이름은 한 줄 (fitNames)
  const L = live('객실'); let n = 0;
  const grps = whList().map(w => ({ w, l: L.filter(x => inWh(x, w.id)) })).filter(g => g.l.length).map(g => Object.assign(g, { rows: g.l.map(x => formRow(x, ++n)).join('') }));
  const cols = [grps.slice(0, 1), grps.slice(1, 2), grps.slice(2)].filter(c => c.length);
  const grp = e => { const [a, b] = prog(e.l); return '<tr class="fg"><td colspan="3" style="background:' + (WH_COLOR[e.w.id] || WH_COLOR['']) + '"><b>' + esc(e.w.name) + '</b><span>' + a + ' / ' + b + (a === b ? ' ✓' : '') + '</span></td></tr>'; };
  m.innerHTML = '<div class="stick"><div class="card head" id="head"></div><div class="wlegs">' + legHtml() + '</div></div>' +
    (!cntReady ? '<div class="notice">기록을 불러오는 중이에요…</div>' :
    '<div class="form3"><h2 class="ftitle">' + (r ? r.y + '년 ' + r.m + '월 ' : '') + '저장품 재고조사</h2><div class="fcols">' +
    cols.map(c => '<table class="ftab"><colgroup><col class="c1"><col><col class="c3"></colgroup><thead><tr><th>NO</th><th>품목</th><th>재고량</th></tr></thead><tbody>' + c.map(g => grp(g) + g.rows).join('') + '</tbody></table>').join('') + '</div>' +
    '<p class="hint">· 창고별로 묶여 있어요. 품목 칸 색 = 창고. 재고량 칸을 누르면 ' + (TOUCH ? '숫자판이 떠요 · \'확인 · 다음\'으로 다음 품목' : '바로 적을 수 있어요 · Enter 로 다음 품목') + '.<br>· 칸을 비우면 \'안 셈\'으로 돌아가요.</p></div>') +
    '<button class="btn ghost" data-go="wh">창고별로 세기 (예전 화면)</button><button class="btn" data-finish="1">객실 조사 다 했어요</button>';
  drawHead(); fitNames(m);
}
// 품목 이름이 늘 한 줄: 칸보다 길면 그 이름만 글자를 줄임
function fitNames(root) {
  root.querySelectorAll('.ft').forEach(s => { s.style.fontSize = s.style.whiteSpace = ''; const w = s.parentElement.clientWidth - 10, k = w / s.scrollWidth; if (w > 0 && k < 1) { const z = Math.floor(15 * k * 10) / 10; s.style.fontSize = Math.max(10, z) + 'px'; if (z < 10) s.style.whiteSpace = 'normal'; } });
}
let fitT = null; window.addEventListener('resize', () => { clearTimeout(fitT); fitT = setTimeout(() => fitNames(document), 120); });
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fitNames(document));
function curList() { return part === '객실' ? (screen === 'form' ? live('객실') : live('객실').filter(x => inWh(x, wh))) : live(part); }
function countV(m) {
  const L = curList(); const shown = L.filter(x => filter === 'all' || !has(x.id));
  let rows = '';
  if (!cntReady) rows = '<div class="notice">기록을 불러오는 중이에요…</div>';
  else if (!shown.length) rows = '<div class="card alldone">이 목록은 다 셌어요 👍</div>';
  else if (part === '사우나') (L.some(x => x.sso) ? SAUNA_GROUPS_SSO : SAUNA_GROUPS).forEach(([a, b, g]) => { const l = shown.filter(x => x.order >= a && x.order <= b); if (l.length) rows += '<div class="sec">' + g + '</div>' + l.map(itemV).join(''); });
  else rows = shown.map(itemV).join('');
  m.innerHTML = '<div class="stick"><div class="card head" id="head"></div>' +
    '<div class="chips"><button class="chip ' + (filter === 'all' ? 'on' : '') + '" data-f="all">전체</button><button class="chip ' + (filter === 'left' ? 'on' : '') + '" data-f="left">안 센 것만</button>' +
    '<button class="chip add" data-add-item="1">＋ 항목 추가</button></div></div>' +
    rows + (part === '객실' ? '<button class="btn" data-go="wh">창고 목록으로</button>' : '<button class="btn" data-finish="1">' + part + ' 조사 다 했어요</button>');
  drawHead();
}
function drawHead() {
  const h = $('#head'); if (!h) return;
  const [d, t] = prog(curList());
  h.innerHTML = '<div class="row"><b>입력 <span class="num">' + d + ' / ' + t + '</span></b><span class="pill ' + (d === t ? 'ok' : '') + '">' + (d === t ? '다 셌음' : '남은 ' + (t - d) + '개') + '</span></div>' + bar(d, t);
}
function itemState(id) {
  if (drafts[id] !== undefined) return '<span class="stt wait">' + (drafts[id] === null ? '지우는 중…' : '입력 중…') + '</span>';
  const c = cnt[id]; if (!c) return '';
  if (c.pending) return '<span class="stt wait">휴대폰에 보관됨 · 보내는 중</span>';
  if (c.qty === null || c.qty === undefined) return '<span class="stt">안 셈으로 되돌림</span>';
  return '<span class="stt ok">✓ 저장됨 ' + hm(c.t) + (c.by && c.by !== name ? ' · ' + esc(c.by) : '') + '</span>';
}
function itemV(x) {
  const v = valOf(x.id), h = v !== '';
  return '<div class="item ' + (h ? 'has' : '') + '" id="it-' + x.id + '"><div class="nm">' + esc(x.name) + '</div>' +
    (part !== '객실' && x.memo ? '<div class="memo">' + esc(x.memo) + '</div>' : '') +
    '<div class="ctl"><button class="pm" data-d="-1" data-id="' + x.id + '" aria-label="하나 빼기">−</button>' +
    (TOUCH ? '<button class="qty' + (h ? '' : ' empty') + '" data-pad="' + x.id + '" aria-label="' + esc(x.name) + ' 수량 직접 입력">' + (h ? v : '–') + '</button>'
      : '<input class="qty" inputmode="numeric" pattern="[0-9]*" data-id="' + x.id + '" value="' + v + '" placeholder="–" aria-label="' + esc(x.name) + ' 수량">') +
    '<button class="pm" data-d="1" data-id="' + x.id + '" aria-label="하나 더하기">＋</button><span class="u">' + esc(x.unit || '') + '</span></div>' +
    '<div class="state">' + itemState(x.id) + '</div></div>';
}
function drawItem(id) {
  const el = document.getElementById('it-' + id); if (!el) return;
  const x = items.filter(i => i.id === id)[0]; if (!x) return;
  const a = document.activeElement, focused = !!(a && a.matches && a.matches('input.qty') && a.dataset.id === id);   // 타자 중인 칸만 그대로 둠
  if (el.classList.contains('fi')) { if (focused) { el.classList.toggle('has', valOf(id) !== ''); drawHead(); return; } el.outerHTML = formRow(x, +el.dataset.n); { const e2 = document.getElementById('it-' + id); if (e2) fitNames(e2); } drawHead(); drawLeg(); return; }
  if (focused) { el.classList.toggle('has', valOf(id) !== ''); el.querySelector('.state').innerHTML = itemState(id); return; }
  el.outerHTML = itemV(x);
}
function doneV(m) {
  const pend = Object.keys(cnt).filter(k => cnt[k].pending).length + Object.keys(drafts).length;
  m.innerHTML = '<div class="done"><div class="ck">✓</div><h2>' + part + ' 재고조사를<br>마쳤어요</h2>' +
    (pend ? '<p class="wait">아직 보내는 중인 기록이 ' + pend + '건 있어요.<br>인터넷 되는 곳에서 앱을 잠깐 열어 두세요.</p>' : '<p>모든 숫자가 저장됐어요. 고생하셨습니다.</p>') +
    '<p class="hint">고칠 숫자가 있으면 다시 들어가서 바꾸면 돼요 (관리자가 마감하기 전까지).</p></div><button class="btn ghost" data-go="home">처음으로</button>';
}
function drawSync() {
  const el = $('#sync'); if (!el) return;
  const pend = Object.keys(cnt).filter(k => cnt[k].pending).length;
  const off = navigator.onLine === false;
  el.textContent = off ? '인터넷 끊김 · 숫자는 휴대폰에 먼저 저장돼요' + (pend ? ' (보낼 것 ' + pend + '건)' : '')
    : pend ? '보내는 중 ' + pend + '건…' : cntReady ? '모두 저장됨' : '';
}
function drawBands() {
  let h = '';
  if (failed) h += '<div class="band err"><b>저장이 막힌 숫자가 있어요.</b> 관리자에게 알려 주세요.<button data-x-failed="1">닫기</button></div>';
  if (newVer) h += '<div class="band ver"><span>새 버전이 나왔어요.</span><button data-reload="1">새로 고침</button></div>';
  $('#bands').innerHTML = h;
}

// =====================================================================
// 관리자 로그인 창
// =====================================================================
// ---------- 숫자판 (휴대폰에서 숫자 칸을 누르면)
function openPad(id) {
  const v = valOf(id);
  pad = { id, v: v === '' ? '' : String(v), fresh: true };
  const el = document.getElementById('it-' + id); if (el) el.scrollIntoView({ block: 'center' });
  drawDlg();
}
function padKey(k) {
  if (!pad) return;
  if (k === 'bs') pad.v = pad.fresh ? '' : pad.v.slice(0, -1);
  else if (k === 'clr') pad.v = '';
  else { const n = (pad.fresh ? '' : pad.v) + k; pad.v = String(Math.min(100000, +n)); }
  pad.fresh = false; drawDlg();
}
function padDone(next) {
  const id = pad.id, v = pad.v, had = valOf(id) !== '';
  if (v === '') { if (had) setDraft(id, null); }   // 비우고 확인 → 안 셈
  else setDraft(id, +v);
  pad = null;
  if (next) { const L = [...document.querySelectorAll('.item, .fi')].map(e => e.id.slice(3)); const k = L.indexOf(id); if (L[k + 1]) { openPad(L[k + 1]); return; } toast('마지막 품목이에요'); }
  drawDlg();
}
function drawPad(el) {
  const x = items.filter(i => i.id === pad.id)[0] || { name: '', unit: '' };
  const L = [...document.querySelectorAll('.item, .fi')]; const last = L.length && L[L.length - 1].id === 'it-' + pad.id;
  const key = (k, t, c) => '<button class="pk' + (c ? ' ' + c : '') + '" data-pk="' + k + '">' + t + '</button>';
  el.className = 'on';
  el.innerHTML = '<div class="dlg pad"><div class="pad-nm">' + esc(x.name) + '</div>' +
    '<div class="pad-v' + (pad.v === '' ? ' empty' : '') + '"><span class="num">' + (pad.v === '' ? '–' : pad.v) + '</span> <small>' + esc(x.unit || '') + '</small></div>' +
    '<div class="pad-keys">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => key(n, n)).join('') + key('clr', '지움', 'sm') + key(0, 0) + key('bs', '⌫', 'sm') + '</div>' +
    '<div class="pad-go"><button class="btn ghost" data-pad-ok="1">확인</button>' + (last ? '' : '<button class="btn" data-pad-next="1">확인 · 다음 ▶</button>') + '</div>' +
    '<button class="pad-x" data-pad-x="1">닫기</button></div>';
}
// ---------- 근무자 '항목 추가' (11/9) — 지금 보는 조사(객실은 지금 창고)에 품목 하나 추가. 고치기·지우기는 관리자만
const UNITS = { 객실: ['개', '장', '박스', '롤'], 사우나: ['EA', 'BOX', 'PKG', '개'], 사무실: ['개', '박스', '권', '자루'] };
function drawAdd(el) {
  const where = part === '객실' ? whName(wh) : part + ' 재고조사';
  el.className = 'on';
  el.innerHTML = '<div class="dlg"><h3>항목 추가</h3><p>' + esc(where) + ' 목록 맨 아래에 추가돼요.<br>이름 고치기·지우기는 관리자에게 말해 주세요.</p>' +
    '<label class="l" for="ai-name">품목 이름</label><input class="txt" id="ai-name" maxlength="40" autocomplete="off" placeholder="예: 휴지통 내피(대)" value="' + esc(addDlg.name) + '">' +
    '<label class="l">단위</label><div class="tgs g4">' + UNITS[part].map(u => '<button class="tg' + (addDlg.unit === u ? ' on' : '') + '" data-ai-unit="' + esc(u) + '">' + esc(u) + '</button>').join('') + '</div>' +
    (addDlg.err ? '<p class="err">' + esc(addDlg.err) + '</p>' : '') +
    '<button class="btn" data-ai-save="1">추가하기</button><button class="btn ghost" data-close="1">닫기</button></div>';
  setTimeout(() => { const i = $('#ai-name'); if (i && !i.value) i.focus(); }, 50);
}
function saveAdd() {
  const nm = (($('#ai-name') || {}).value || addDlg.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  addDlg.name = nm;
  if (!nm) { addDlg.err = '품목 이름을 적어 주세요.'; drawDlg(); return; }
  const same = items.filter(x => x.part === part && x.use !== false && x.name.replace(/\s/g, '') === nm.replace(/\s/g, ''))[0];
  if (same) { addDlg.err = '이미 있는 품목이에요' + (part === '객실' && same.wh !== wh ? ' (' + whName(same.wh) + ')' : '') + '.'; drawDlg(); return; }
  const order = items.filter(x => x.part === part).reduce((a, x) => Math.max(a, x.order || 0), 0) + 1;
  const id = ({ 객실: 'r', 사우나: 's', 사무실: 'o' })[part] + 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const data = { part, order, name: nm, unit: addDlg.unit, wh: part === '객실' ? (wh || '') : '', code: '', memo: '', use: true, addBy: name, addAt: S.SERVER_TIME, addUid: user.uid };
  S.set('inv_items/' + id, data).then(() => toast(nm + ' 추가됐어요')).catch(e => { toast('추가가 막혔어요: ' + errText(e)); report('항목 추가', (e && e.code || '') + ' ' + (e && e.message || e)); });
  addDlg = null; drawDlg(); filter = 'all'; toast(nm + ' 추가했어요 · 숫자를 넣어 주세요');
  setTimeout(() => { const el = document.getElementById('it-' + id); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); } }, 400);
}
function drawDlg() {
  const el = $('#sheet');
  if (pad) { drawPad(el); return; }
  if (addDlg) { drawAdd(el); return; }
  if (!dlg) { el.innerHTML = ''; el.className = ''; return; }
  el.className = 'on';
  if (isAdm) {
    el.innerHTML = '<div class="dlg"><h3>관리자</h3><p>' + esc((ADMINS.filter(a => a.uid === user.uid)[0] || {}).label) + '로 로그인되어 있어요.</p>' +
      '<button class="btn" data-adm-go="1">관리자 화면</button><button class="btn ghost" data-logout="1">로그아웃 (근무자 휴대폰으로)</button><button class="btn ghost" data-close="1">닫기</button></div>';
    return;
  }
  el.innerHTML = '<div class="dlg"><h3>관리자 로그인</h3><p>처음 한 번만 로그인하면 이 기기에서는 계속 관리자로 열려요.</p>' +
    '<div class="seg">' + ADMINS.map((a, i) => '<button data-who="' + i + '" class="' + ((dlg.who || 0) === i ? 'on' : '') + '">' + a.label + '</button>').join('') + '</div>' +
    '<input class="txt" id="pw" type="password" autocomplete="current-password" placeholder="비밀번호">' +
    (dlg.err ? '<p class="err">' + esc(dlg.err) + '</p>' : '') +
    '<button class="btn" data-login="1"' + (busy ? ' disabled' : '') + '>' + (busy ? '확인 중…' : '로그인') + '</button><button class="btn ghost" data-close="1">닫기</button></div>';
  setTimeout(() => { const p = $('#pw'); if (p) p.focus(); }, 50);
}
function login() {
  const pw = ($('#pw') || {}).value || ''; if (!pw) { dlg.err = '비밀번호를 넣어 주세요.'; drawDlg(); return; }
  busy = true; drawDlg();
  S.signInEmail(ADMINS[dlg.who || 0].email, pw).then(() => { busy = false; dlg = null; lsSet('inv_mode', null); drawDlg(); window.scrollTo(0, 0); })
    .catch(e => { busy = false; dlg.err = errText(e); drawDlg(); });
}

// =====================================================================
// 누르기
// =====================================================================
document.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) { if (e.target.id === 'sheet') { dlg = null; pad = null; addDlg = null; drawDlg(); } return; }
  const d = t.dataset;
  if (d.reload) { location.reload(); return; }
  if (d.xFailed) { failed = 0; drawBands(); return; }
  if (d.adminIn) { if (isAdm) { mode = 'admin'; lsSet('inv_mode', null); render(); window.scrollTo(0, 0); } else { dlg = { who: 0 }; drawDlg(); } return; }
  if (d.who) { dlg.who = +d.who; dlg.err = ''; drawDlg(); return; }
  if (d.login) { login(); return; }
  if (d.close) { dlg = null; addDlg = null; drawDlg(); return; }
  if (d.admGo) { dlg = null; drawDlg(); mode = 'admin'; lsSet('inv_mode', null); render(); return; }
  if (d.logout) { dlg = null; drawDlg(); lsSet('inv_mode', null); mode = 'worker'; S.signOut(); return; }
  if (d.toWorker) { mode = 'worker'; lsSet('inv_mode', 'worker'); screen = 'home'; render(); window.scrollTo(0, 0); return; }
  if (d.go === 'hub') { flushAll(); BACK.up('../hub/#stock'); return; }
  if (mode === 'admin' && isAdm) { ADM.click(t, e); return; }
  if (d.pad) { openPad(d.pad); return; }
  if (d.pk !== undefined) { padKey(d.pk); return; }
  if (d.padOk) { padDone(false); return; }
  if (d.padNext) { padDone(true); return; }
  if (d.padX) { pad = null; drawDlg(); return; }
  if (d.addItem) { addDlg = { name: '', unit: UNITS[part][0], err: '' }; drawDlg(); return; }
  if (d.aiUnit) { addDlg.name = ($('#ai-name') || {}).value || ''; addDlg.unit = d.aiUnit; addDlg.err = ''; drawDlg(); return; }
  if (d.aiSave) { saveAdd(); return; }
  if (screen === 'repair' && REP.workerClick(t, name, user)) return;
  if (d.sv) {
    const n = ($('#nm') || {}).value; if (n !== undefined) name = n.trim().slice(0, 20);
    if (name) lsSet('inv_name', name);
    sv = d.sv; part = null; screen = 'sv'; render(); window.scrollTo(0, 0); return;
  }
  if (d.go === 'exit') {   // 12/14 ?go= 로 열었을 때 ‹ 뒤로 = 근무자 앱(겹친 화면 닫기) · 허브로
    flushAll();
    if (window.parent !== window) { try { parent.postMessage('cs-close', location.origin); return; } catch (er) {} }
    if (BACK) BACK.up('../hub/#cs'); else if (history.length > 1) history.back(); else location.href = '../hub/';
    return;
  }
  if (screen === 'sv' && !d.go) { ADM.click(t, e); return; }
  if (d.repair) {
    const n = ($('#nm') || {}).value; if (n !== undefined) name = n.trim().slice(0, 20);
    if (!name) { toast('이름을 먼저 적어 주세요'); $('#nm').focus(); return; }
    lsSet('inv_name', name); part = null; screen = 'repair'; render(); window.scrollTo(0, 0); return;
  }
  if (d.part) {
    const n = ($('#nm') || {}).value; if (n !== undefined) name = n.trim().slice(0, 20);
    if (!name) { toast('이름을 먼저 적어 주세요'); $('#nm').focus(); return; }
    lsSet('inv_name', name); part = d.part; filter = 'all'; screen = part === '객실' ? 'form' : 'count'; update(); window.scrollTo(0, 0); return;
  }
  if (d.go) { flushAll(); screen = d.go; filter = 'all'; if (d.go === 'home') part = null; update(); window.scrollTo(0, 0); return; }
  if (d.wh !== undefined) { wh = d.wh; screen = 'count'; filter = 'all'; render(); window.scrollTo(0, 0); return; }
  if (d.f) { filter = d.f; render(); return; }
  if (d.d) {
    const id = d.id, cur = valOf(id);
    if (+d.d < 0) { if (cur === '') return; if (+cur === 0) { setDraft(id, null); return; } }   // 0 에서 − → 안 셈
    setDraft(id, (cur === '' ? 0 : +cur) + (+d.d)); return;
  }
  if (d.finish) {
    flushAll();
    const L = live(part); const left = L.filter(x => !has(x.id)).length;
    if (left) {
      toast('아직 안 센 품목이 ' + left + '개 있어요');
      if (part !== '객실') { filter = 'left'; render(); window.scrollTo(0, 0); }
      return;
    }
    screen = 'done'; render(); window.scrollTo(0, 0); return;
  }
});
document.addEventListener('change', e => {
  const i = e.target;
  if (mode === 'admin' && isAdm) { ADM.change(i, e); return; }
  if (screen === 'repair' && REP.workerChange(i)) return;
  if (screen === 'sv') { ADM.change(i, e); return; }
  if (i.matches('input.qty')) {
    const v = i.value.replace(/[^0-9]/g, '');
    setDraft(i.dataset.id, v === '' ? null : +v);   // 칸을 비우면 → 안 셈
  }
  if (i.id === 'nm') { name = i.value.trim().slice(0, 20); lsSet('inv_name', name); }
});
document.addEventListener('keydown', e => {
  if (pad) { if (/^[0-9]$/.test(e.key)) padKey(e.key); else if (e.key === 'Backspace') padKey('bs'); else if (e.key === 'Enter') padDone(true); else if (e.key === 'Escape') { pad = null; drawDlg(); } e.preventDefault(); return; }
  if (e.key === 'Enter' && e.target.matches('input.qty')) {
    e.preventDefault(); const ins = [...document.querySelectorAll('input.qty')]; const k = ins.indexOf(e.target);
    e.target.blur(); if (ins[k + 1]) ins[k + 1].focus();
  }
  if (e.key === 'Enter' && e.target.id === 'pw') login();
  if (e.key === 'Enter' && e.target.id === 'ai-name') { e.preventDefault(); saveAdd(); }
});
document.addEventListener('focusout', () => { setTimeout(() => { if (renderLater && !typing()) { const y = window.scrollY; render(); window.scrollTo(0, y); } }, 0); });

// =====================================================================
// 휴대폰 오류 자동 기록 → Firestore inv_errors (같은 오류는 한 번, 한 번 열 때 최대 5건)
// =====================================================================
const errSent = {}; let errCount = 0;
export function report(where, msg) {
  try {
    const m = String(msg || '').slice(0, 500), k = where + '|' + m;
    if (!user || errSent[k] || errCount >= 5) return;
    errSent[k] = 1; errCount++;
    S.add('inv_errors', { at: S.SERVER_TIME, day: seoulDate(), uid: user.uid, name: String(name || (isAdm ? '관리자' : '')).slice(0, 20), ver: APP_VER, where: String(where).slice(0, 40), msg: m, ua: navigator.userAgent.slice(0, 200) }).done.catch(() => {});
  } catch (e) {}
}
window.addEventListener('error', e => report('화면', (e.message || '') + ' @' + String(e.filename || '').split('/').pop() + ':' + (e.lineno || '')));
window.addEventListener('unhandledrejection', e => report('화면', 'promise: ' + (e.reason && (e.reason.message || e.reason) || '')));

// ---------- 관리자 화면 (admin.js)
// ---------- 가구 보수 (repairs.js) — 근무자 접수 + 관리자 탭
const REP = setupRepairs({
  S, esc, toast, report, seoulDate, user: () => user,
  who: () => (ADMINS.filter(a => user && a.uid === user.uid)[0] || {}).label || '',
  redraw: () => { if (typing()) { renderLater = true; return; } const y = window.scrollY; render(); window.scrollTo(0, y); }
});
const ADM = setupAdmin({ fromHub,
  S, esc, toast, report, seoulDate, latest, sortItems, WAREHOUSES, WH_COLOR,
  items: () => items, rounds: () => rounds, user: () => user, canEdit: () => !!(user && isAdm),
  who: () => (ADMINS.filter(a => user && a.uid === user.uid)[0] || {}).label || '',
  redraw: () => { if ((mode === 'admin' && isAdm) || (mode === 'worker' && screen === 'sv')) { if (typing()) { renderLater = true; return; } const y = window.scrollY; render(); window.scrollTo(0, y); } },
  ver: APP_VER, rep: REP, embed: EMBED, name: () => name
});
window.__invAdm = ADM;   // 시험용 (탭 바꾸기)
// 끼운 화면: 높이를 수불서 앱에 알려 줌 → 안쪽 스크롤 없이
if (EMBED) {
  document.body.classList.add('embed');
  const tell = () => { try { parent.postMessage({ invH: document.documentElement.scrollHeight }, location.origin); } catch (e) {} };
  try { new ResizeObserver(tell).observe(document.body); } catch (e) {} setInterval(tell, 1500);
}

// ---------- 연결 상태 · 새 버전
window.addEventListener('online', update); window.addEventListener('offline', update);
setInterval(() => { if (mode === 'worker') drawSync(); }, 3000);
async function checkVer() {
  try { const r = await fetch(new URL('version.json', import.meta.url).href + '?t=' + Date.now(), { cache: 'no-store' }); const j = await r.json(); if (j && j.v && j.v !== APP_VER && j.v !== newVer) { newVer = j.v; drawBands(); } } catch (e) {}
}
checkVer(); setInterval(() => { if (document.visibilityState === 'visible') checkVer(); }, 5 * 60000);
if ('serviceWorker' in navigator && !window.__fake) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__inv = { ver: APP_VER, state: () => ({ user, isAdm, mode, screen, part, wh, name, cnt, drafts, items: items.length, rounds }) };   // 시험·점검용
render();
