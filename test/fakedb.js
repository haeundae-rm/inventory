// fakedb.js — 시험용 메모리 Firestore + 보안 규칙 v12 의 inv_* 블록을 JS 로 그대로 옮긴 검사
// (규칙에 막히는 쓰기는 시험에서도 막힘). Node 쪽에서 돌고, 휴대폰(브라우저 창)들은 window.__fdb 로 부름
const ADMINS = ['wytSL9o4vvN4U2G3z6R64hafC9t2', 'Fz4T5ZzIxShOdVkNpF9gzMmOLED2', 'iw2orXgIgPgTbLUQa0b41XJ9Dvd2'];
const EMAILS = { 'unieshaeundae+sub@gmail.com': 'Fz4T5ZzIxShOdVkNpF9gzMmOLED2', 'unieshaeundae+admin@gmail.com': 'iw2orXgIgPgTbLUQa0b41XJ9Dvd2' };
const PW = 'test-pw';

function makeDb() {
  const docs = new Map(), sessions = {}, log = [], flags = {};   // flags.denyRepairs: 규칙 게시 전 흉내
  const isAdmin = uid => !!uid && ADMINS.includes(uid);
  const signedIn = uid => !!uid;
  const isName = n => typeof n === 'string' && n.length > 0 && n.length <= 20;
  const str = (v, n) => typeof v === 'string' && v.length <= n;
  const hasOnly = (d, ks) => Object.keys(d).every(k => ks.includes(k));
  const isTs = v => v && typeof v === 'object' && v.__ts !== undefined;
  const isServer = v => v && typeof v === 'object' && v.__server;
  function deepMerge(a, b) { const o = Object.assign({}, a); Object.keys(b).forEach(k => { o[k] = (b[k] && typeof b[k] === 'object' && !isServer(b[k]) && !isTs(b[k]) && a[k] && typeof a[k] === 'object') ? deepMerge(a[k], b[k]) : b[k]; }); return o; }
  function stamp(v, t) { if (isServer(v)) return { __ts: t }; if (Array.isArray(v)) return v.map(x => stamp(x, t)); if (v && typeof v === 'object' && !isTs(v)) { const o = {}; Object.keys(v).forEach(k => { o[k] = stamp(v[k], t); }); return o; } return v; }

  function validInvCount(d, uid) {
    const r = typeof d.round === 'string' ? docs.get('inv_rounds/' + d.round) : null;
    return signedIn(uid)
      && hasOnly(d, ['round', 'part', 'item', 'qty', 'by', 'at', 'clientAt', 'uid'])
      && typeof d.round === 'string' && /^[0-9]{4}-[0-9]{2}$/.test(d.round)
      && ['객실', '사우나', '사무실'].includes(d.part)   // v10
      && typeof d.item === 'string' && d.item.length > 0 && d.item.length <= 40
      && (d.qty === null || (Number.isInteger(d.qty) && d.qty >= 0 && d.qty <= 100000))   // v9: null = 지움
      && isName(d.by)
      && isServer(d.at) && isTs(d.clientAt) && d.uid === uid
      && !!r && r.status === '진행';
  }
  function validRepair(d, uid) {
    return signedIn(uid) && hasOnly(d, ['date', 'room', 'item', 'qty', 'by', 'memo', 'who', 'status', 'at', 'clientAt', 'uid'])
      && typeof d.date === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d.date)
      && typeof d.room === 'string' && /^[0-9]{3,4}$/.test(d.room)
      && typeof d.item === 'string' && d.item.length > 0 && d.item.length <= 30
      && Number.isInteger(d.qty) && d.qty >= 1 && d.qty <= 50
      && typeof d.by === 'string' && d.by.length > 0 && d.by.length <= 20
      && str(d.memo, 100) && isName(d.who) && d.status === '접수'
      && isServer(d.at) && isTs(d.clientAt) && d.uid === uid;
  }
  function validWorkerItem(id, d, uid) {   // v12
    return signedIn(uid) && /^[rso]w[0-9a-z]{4,20}$/.test(id)
      && hasOnly(d, ['part', 'order', 'name', 'unit', 'wh', 'code', 'memo', 'use', 'addBy', 'addAt', 'addUid'])
      && ['객실', '사우나', '사무실'].includes(d.part) && Number.isInteger(d.order) && d.order >= 0 && d.order <= 10000
      && typeof d.name === 'string' && d.name.length > 0 && d.name.length <= 40 && str(d.unit, 8) && str(d.wh, 10)
      && d.code === '' && d.memo === '' && d.use === true && isName(d.addBy) && isServer(d.addAt) && d.addUid === uid;
  }
  function validErr(d, uid) {
    return signedIn(uid) && hasOnly(d, ['at', 'day', 'uid', 'name', 'ver', 'where', 'msg', 'ua']) && d.uid === uid && isServer(d.at)
      && typeof d.day === 'string' && d.day.length === 10 && str(d.msg, 500) && str(d.where, 40) && str(d.name, 20) && str(d.ver, 20) && str(d.ua, 200);
  }
  // 쓰기 허용? (Firestore 규칙과 같은 판단)
  function canWrite(path, incoming, uid, exists) {
    const [c] = path.split('/');
    if (c === 'inv_items') return isAdmin(uid) || (!exists && validWorkerItem(path.split('/')[1], incoming, uid));   // v12
    if (c === 'inv_rounds') return isAdmin(uid) || (exists && workerRound(docs.get(path), incoming, uid));   // v46: 근무자는 진행 중 회차의 전월이월 · 당월입고만
    if (c === 'inv_buy') return isAdmin(uid) || workerBuy(path.split('/')[1], incoming, uid);           // v46: 근무자 구매신청서 (날짜 · 수량 · 표시만)
    if (c === 'inv_counts') return exists ? isAdmin(uid) : (isAdmin(uid) || validInvCount(incoming, uid));
    if (c === 'inv_errors') return !exists && validErr(incoming, uid);
    if (c === 'inv_repairs') {   // v11 + v12(본인 접수는 완료 전까지 고치기)
      if (!exists) return isAdmin(uid) || validRepair(incoming, uid);
      return isAdmin(uid) || (ownOpen(docs.get(path), uid) && validRepair(incoming, uid));
    }
    return false;   // 그 밖은 막힘
  }
  const smallMap = v => v === undefined || (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= 300);
  function workerRound(cur, d, uid) {   // v46 = affectedKeys().hasOnly(['carry', 'inb']) && 진행
    if (!signedIn(uid) || !cur || cur.status !== '진행') return false;
    const keys = new Set([...Object.keys(cur), ...Object.keys(d)]);
    for (const k of keys) if (!['carry', 'inb'].includes(k) && JSON.stringify(cur[k]) !== JSON.stringify(d[k])) return false;
    return smallMap(d.carry) && smallMap(d.inb);
  }
  function workerBuy(id, d, uid) {      // v46
    return signedIn(uid) && /^[0-9]{4}-[0-9]{2}$/.test(id) && hasOnly(d, ['date', 'qty', 'st']) && docs.has('inv_rounds/' + id)
      && (d.date === undefined || (typeof d.date === 'string' && d.date.length === 10)) && smallMap(d.qty) && smallMap(d.st);
  }
  const ownOpen = (cur, uid) => !!cur && signedIn(uid) && cur.uid === uid && cur.status === '접수';
  function canRead(c, uid) {
    if (c === 'inv_repairs' && flags.denyRepairs) return false;
    if (c === 'inv_errors') return isAdmin(uid);
    if (['inv_items', 'inv_buy', 'inv_rounds', 'inv_counts', 'inv_repairs'].includes(c)) return signedIn(uid);
    if (c === 'subul') return isAdmin(uid);   // 수불서 (소장 · 부소장)
    return false;
  }
  const out = (path, data) => ({ path, data });
  async function call(op, a) {
    const uid = a.uid;
    if (op === 'session') return sessions[a.phone] || null;
    if (op === 'signin') {
      if (a.anon) return (sessions[a.phone] = { uid: 'anon-' + a.phone, anon: true, email: '' });
      const u = EMAILS[a.email]; if (!u || a.pw !== PW) return null;
      return (sessions[a.phone] = { uid: u, anon: false, email: a.email });
    }
    if (op === 'signout') { delete sessions[a.phone]; return true; }
    if (op === 'get') { const c = a.path.split('/')[0]; if (!canRead(c, uid)) return { denied: true }; return docs.has(a.path) ? out(a.path, docs.get(a.path)) : null; }
    if (op === 'query') {
      if (!canRead(a.c, uid)) return { denied: true };
      const res = [];
      docs.forEach((d, p) => { if (p.startsWith(a.c + '/') && p.split('/').length === 2 && (!a.w || a.w.every(([f, o, v]) => d[f] === v))) res.push(out(p, d)); });
      return res;
    }
    if (op === 'write') {
      const ex = docs.has(a.path), cur = docs.get(a.path);
      const incoming = a.merge && cur ? deepMerge(cur, a.data) : a.data;
      const ok = canWrite(a.path, incoming, uid, ex);
      log.push({ path: a.path, uid, ok });
      if (!ok) return { denied: true };
      docs.set(a.path, stamp(incoming, Date.now()));
      return { ok: true };
    }
    if (op === 'del') {
      const ok = isAdmin(uid) || (a.path.startsWith('inv_repairs/') && ownOpen(docs.get(a.path), uid));   // v12
      log.push({ path: a.path, uid, ok, del: true });
      if (!ok) return { denied: true }; docs.delete(a.path); return { ok: true };
    }
    throw new Error('op? ' + op);
  }
  return { call, docs, log, sessions, PW, flags };
}
module.exports = { makeDb, PW };
