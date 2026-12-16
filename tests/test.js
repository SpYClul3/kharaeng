#!/usr/bin/env node
/* ทดสอบแอปค่าแรงโดยไม่ต้องติดตั้งอะไรเพิ่ม: node tests/test.js
 * - ส่วนคำนวณใน index.html (ระหว่าง @calc-start ... @calc-end)
 * - เปิดหน้าแอปทั้งหน้าด้วย DOM จำลองแบบง่าย (อัตราย้อนหลัง, ลบอัตรา, ล้างวัน, สำรองข้อมูล, เพดานวันลา)
 * - sw.js ชื่อแคชใหม่ */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
function eq(a, b, msg) { const A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error((msg || '') + ' ต้องได้ ' + B + ' แต่ได้ ' + A); }
function ok(v, msg) { if (!v) throw new Error(msg || 'ต้องเป็นจริง'); }

const html = read('index.html');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const calcSrc = script.slice(script.indexOf('/* @calc-start'), script.indexOf('/* @calc-end */'));
ok(calcSrc.length > 1000, 'หา @calc-start/@calc-end ไม่เจอ');

/* วันที่ "วันนี้" คงที่ 16 ธ.ค. 2569 (ค.ศ. 2026) — รอบปัจจุบัน (ตัดรอบ 25) = รอบ ธ.ค. 2026-12 */
const NOW = new Date(2026, 11, 16, 9, 0, 0);
class FixedDate extends Date { constructor(...a) { if (a.length) super(...a); else super(NOW.getTime()); } static now() { return NOW.getTime(); } }
function memStore(init) { const m = new Map(Object.entries(init || {})); return { m, getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: i => [...m.keys()][i], get length() { return m.size; } }; }
function calcCtx(dbObj) {
  const ls = memStore(dbObj ? { attpay_me_v1: JSON.stringify(dbObj) } : {});
  const ctx = vm.createContext({ console, localStorage: ls, Date: FixedDate, document: {} });
  vm.runInContext(calcSrc + '\n;var X={dayPay,ratesFor,calc,period,periodOf,pk,capLedger,leaveReq,pastImpact,defaultFromKey,sameRate,cleanDb,nextFrom,curKey,rateEntry};', ctx);
  return ctx;
}
const R0 = { wage: 400, otRate: '', ot1: 3, ot2: 4, meal: 50, travel: 60, otMeal: 40, halfMeal: '', halfTravel: '', ssoRate: 5, ssoOT: 0, ssoMin: 83, ssoMax: 875, paidSick: 1, paidLeave: 0, paidVac: 1, hotRate: '' };
const mkDb = (o) => Object.assign({ settings: { name: '', cut: 25, week: 6 }, rateHist: [{ from: '0000-00', r: { ...R0 } }], records: {}, extras: {} }, o || {});
const rate = o => Object.assign({}, R0, o);

/* ---------- ค่าแรงรายวัน ---------- */
test('ลากิจครึ่งวัน + ตั้ง "ลากิจ = ได้" → ได้ค่าแรงเต็มวัน (ครึ่งทำงาน + ครึ่งลาได้เงิน)', () => {
  const c = calcCtx(mkDb()), r = c.X.ratesFor('2026-12');
  r.paidLeave = 1;
  for (const s of ['hm', 'ha']) { const v = c.X.dayPay({ s }, r); eq([v.wf, v.wage], [1, 400], s); eq([v.meal, v.travel], [25, 30], s + ' ค่าข้าว/รถครึ่งวันเหมือนเดิม'); }
});
test('ลากิจครึ่งวัน + "ลากิจ = ไม่ได้" → ได้ค่าแรงครึ่งวัน', () => {
  const c = calcCtx(mkDb()), r = c.X.ratesFor('2026-12');
  eq(c.X.dayPay({ s: 'hm' }, r).wf, 0.5); eq(c.X.dayPay({ s: 'ha' }, r).wage, 200);
});
test('สถานะอื่นไม่เปลี่ยน: มา=1 · ลาป่วยได้/ไม่ได้ · ลากิจเต็มวัน · พักร้อน · ขาด · นักขัตฤกษ์ 1 เท่า · ทำงานวันหยุด 2 เท่า', () => {
  const c = calcCtx(mkDb()), r = c.X.ratesFor('2026-12');
  eq(c.X.dayPay({ s: 'work' }, r).wf, 1); eq(c.X.dayPay({ s: 'sick' }, r).wf, 1); eq(c.X.dayPay({ s: 'leave' }, r).wf, 0);
  eq(c.X.dayPay({ s: 'vac' }, r).wf, 1); eq(c.X.dayPay({ s: 'absent' }, r).wf, 0); eq(c.X.dayPay({ s: 'off' }, r).wf, 0);
  const h = c.X.dayPay({ s: 'hol' }, r); eq([h.wf, h.hpay, h.total], [0, 400, 400]);
  const w = c.X.dayPay({ s: 'hwork', ot: 1 }, r); eq([w.wf, w.hpay, w.hotH], [0, 800, 3]);
  r.paidSick = 0; eq(c.X.dayPay({ s: 'sick' }, r).wf, 0); r.paidLeave = 1; eq(c.X.dayPay({ s: 'leave' }, r).wf, 1);
  eq(c.X.dayPay({ s: 'hm', ot: 1 }, r).otH, 3, 'ลาเช้า ทำ OT ต่อได้');
});
test('สลิปทั้งรอบ: ลากิจครึ่งวัน 2 วันตอนตั้ง "ได้" นับค่าแรงเต็ม', () => {
  const db = mkDb({ rateHist: [{ from: '0000-00', r: rate({ paidLeave: 1 }) }], records: { '2026-12-01': { s: 'work' }, '2026-12-02': { s: 'hm' }, '2026-12-03': { s: 'ha' } } });
  const c = calcCtx(db), x = c.X.calc(c.X.period(2026, 11));
  eq([x.paidDays, x.L.base], [3, 1200]);
});

/* ---------- เพดานวันลาต่อปี ---------- */
const days = (y, m, from, n, s) => { const o = {}; for (let i = 0; i < n; i++) { const d = new Date(y, m, from + i); o[`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`] = { s }; } return o; };
test('ลาป่วยเกิน 30 วัน/ปี (ค่าเริ่มต้น): วันที่ 31 ไม่ได้ค่าแรง และสลิปแสดงจำนวนที่เกิน', () => {
  const rec = days(2026, 0, 1, 31, 'sick'); // 1–31 ม.ค. 2026
  const c = calcCtx(mkDb({ records: rec }));
  const lg = c.X.capLedger(2026);
  eq(lg.get('2026-01-30').paid, 1); eq(lg.get('2026-01-31').paid, 0); eq(lg.get('2026-01-31').over, 1);
  const x = c.X.calc(c.X.periodOf(new Date(2026, 0, 31)));   // รอบ ก.พ. 26 ม.ค.–25 ก.พ.
  eq(x.over.sick, 1); eq(x.c.sick, 6); eq(x.paidDays, 5);
  const x0 = c.X.calc(c.X.periodOf(new Date(2026, 0, 10))); eq(x0.over.sick, 0); eq(x0.paidDays, 25);
});
test('เพดานลาป่วยว่าง = ไม่จำกัด · ปีใหม่เริ่มนับใหม่', () => {
  const rec = Object.assign(days(2026, 0, 1, 31, 'sick'), days(2027, 0, 1, 2, 'sick'));
  const c = calcCtx(mkDb({ settings: { name: '', cut: 25, week: 6, capSick: '' }, records: rec }));
  eq(c.X.capLedger(2026).get('2026-01-31').paid, 1);
  const c2 = calcCtx(mkDb({ records: Object.assign(days(2026, 11, 1, 31, 'sick'), days(2027, 0, 1, 2, 'sick')) }));
  eq(c2.X.capLedger(2026).get('2026-12-31').paid, 0); eq(c2.X.capLedger(2027).get('2027-01-01').paid, 1);
});
test('เพดานลากิจ (ตั้งเอง 2 วัน) นับลากิจครึ่งวันเป็น 0.5 · ส่วนที่มาทำงานยังได้ค่าแรง', () => {
  const rec = { '2026-03-02': { s: 'leave' }, '2026-03-03': { s: 'hm' }, '2026-03-04': { s: 'ha' }, '2026-03-05': { s: 'hm' } };
  const c = calcCtx(mkDb({ settings: { name: '', cut: 25, week: 6, capLeave: 2 }, rateHist: [{ from: '0000-00', r: rate({ paidLeave: 1 }) }], records: rec }));
  const lg = c.X.capLedger(2026);
  eq(['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05'].map(k => lg.get(k).paid), [1, 0.5, 0.5, 0]);
  const x = c.X.calc(c.X.periodOf(new Date(2026, 2, 3)));
  eq(x.paidDays, 1 + 1 + 1 + 0.5, 'วันสุดท้ายได้แค่ครึ่งที่ทำงาน'); eq(x.over.leave, 0.5);
});
test('วันลาที่ตั้ง "ไม่ได้ค่าแรง" ไม่กินเพดาน · ไม่มีเพดานลากิจเป็นค่าเริ่มต้น', () => {
  const rec = Object.assign(days(2026, 1, 2, 5, 'sick'), days(2026, 2, 2, 30, 'sick'));
  const c = calcCtx(mkDb({ rateHist: [{ from: '0000-00', r: rate({ paidSick: 0 }) }, { from: '2026-03', r: rate() }], records: rec }));
  const lg = c.X.capLedger(2026);
  eq(lg.get('2026-02-02').req, 0); eq(lg.get('2026-03-31').paid, 1, 'วันลาไม่ได้เงินช่วงแรกไม่นับ');
  const c2 = calcCtx(mkDb({ rateHist: [{ from: '0000-00', r: rate({ paidLeave: 1 }) }], records: days(2026, 0, 1, 40, 'leave') }));
  eq(c2.X.capLedger(2026).get('2026-02-09').paid, 1);
});
test('cleanDb: เก็บเพดานวันลา · ข้อมูลเก่าไม่มีเพดาน = ป่วย 30 ลากิจไม่จำกัด · ค่าเพี้ยนใช้ค่าเริ่มต้น', () => {
  const c = calcCtx(mkDb());
  eq([c.X.cleanDb(mkDb()).settings.capSick, c.X.cleanDb(mkDb()).settings.capLeave], [30, '']);
  const d = c.X.cleanDb(mkDb({ settings: { name: 'ก', cut: 25, week: 6, capSick: '', capLeave: 7 } }));
  eq([d.settings.capSick, d.settings.capLeave], ['', 7]);
  const e = c.X.cleanDb(mkDb({ settings: { name: 'ก', cut: 25, week: 6, capSick: 'abc', capLeave: -1 } }));
  eq([e.settings.capSick, e.settings.capLeave], [30, '']);
});

/* ---------- อัตราย้อนหลัง ---------- */
test('defaultFromKey: มีข้อมูลรอบก่อน ๆ → ฟอร์มเริ่มที่รอบปัจจุบัน · ยังไม่มีข้อมูล → อัตราเริ่มต้น', () => {
  eq(calcCtx(mkDb({ records: { '2026-10-05': { s: 'work' } } })).X.defaultFromKey(), '2026-12');
  eq(calcCtx(mkDb()).X.defaultFromKey(), '0000-00');
  eq(calcCtx(mkDb({ records: { '2026-12-01': { s: 'work' } } })).X.defaultFromKey(), '0000-00', 'มีแต่รอบปัจจุบัน');
  eq(calcCtx(mkDb({ rateHist: [{ from: '0000-00', r: rate() }, { from: '2026-12', r: rate({ wage: 450 }) }], records: { '2026-10-05': { s: 'work' } } })).X.defaultFromKey(), '2026-12');
});
test('pastImpact: บอกรอบที่ผ่านไปแล้วและมีข้อมูลที่สลิปจะเปลี่ยน', () => {
  const c = calcCtx(mkDb({ rateHist: [{ from: '0000-00', r: rate() }, { from: '2026-11', r: rate({ wage: 420 }) }],
    records: { '2026-08-10': { s: 'work' }, '2026-10-05': { s: 'work' }, '2026-11-10': { s: 'work' }, '2026-12-01': { s: 'work' } } }));
  eq(c.X.curKey(), '2026-12');
  eq(c.X.pastImpact('0000-00', c.X.nextFrom('0000-00')), { from: '2026-08', to: '2026-10', n: 2 });
  eq(c.X.pastImpact('2026-11', c.X.nextFrom('2026-11')), { from: '2026-11', to: '2026-11', n: 1 });
  eq(c.X.pastImpact('2026-12', null), null, 'รอบปัจจุบันไม่กระทบย้อนหลัง');
  eq(c.X.sameRate(rate(), rate({ otRate: '' })), true); eq(c.X.sameRate(rate(), rate({ wage: '400' })), true); eq(c.X.sameRate(rate(), rate({ wage: 401 })), false);
});

/* ---------- หน้าแอปทั้งหน้าด้วย DOM จำลอง ---------- */
function makePage(dbObj, opts) {
  opts = opts || {};
  const els = new Map(), confirms = [], toasts = [];
  function el(id) {
    if (els.has(id)) return els.get(id);
    const cls = new Set();
    const e = { id, value: '', textContent: '', innerHTML: '', placeholder: '', style: {}, dataset: {}, open: false, files: [],
      classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, f) => { if (f === undefined ? !cls.has(c) : f) cls.add(c); else cls.delete(c); } },
      addEventListener() {}, scrollIntoView() {}, select() {}, click() { if (e._click) e._click(); }, remove() {}, closest: () => null };
    els.set(id, e); return e;
  }
  const ls = memStore(dbObj ? { attpay_me_v1: JSON.stringify(dbObj) } : {});
  const ctx = {
    console, localStorage: ls, Date: FixedDate, Blob, File, URL, setTimeout: (f, ms) => setTimeout(f, Math.min(ms || 0, 5)), clearTimeout,
    document: { getElementById: el, querySelectorAll: () => [], querySelector: s => el('q:' + s), createElement: () => { const a = el('a' + Math.random()); a._click = () => { ctx.downloads.push(a.download); }; return a; }, body: { appendChild() {} } },
    navigator: Object.assign({ clipboard: { writeText: async () => {} } }, opts.navigator || {}),
    window: { addEventListener() {}, scrollTo() {} }, confirm: m => { confirms.push(m); return opts.confirm ? opts.confirm(m) : true; },
    downloads: []
  };
  vm.createContext(ctx); vm.runInContext(script, ctx);
  const g = src => vm.runInContext(src, ctx);
  // จับข้อความ toast
  const t = el('toast'); let last = ''; Object.defineProperty(t, 'textContent', { get: () => last, set: v => { last = v; toasts.push(v); } });
  return { ctx, el, g, ls, confirms, toasts, db: () => JSON.parse(ls.getItem('attpay_me_v1') || 'null') };
}
const flush = () => new Promise(r => setTimeout(r, 30));
const pastDb = () => mkDb({ records: { '2026-10-05': { s: 'work' }, '2026-11-10': { s: 'work' } } });

test('หน้าตั้งค่า: "เริ่มใช้ตั้งแต่รอบ" เริ่มที่รอบปัจจุบัน ไม่ใช่ "เริ่มต้น" เมื่อมีสลิปเก่า', () => {
  const p = makePage(pastDb()); p.g('renderSettings()');
  eq(p.el('r_from').value, '2026-12'); ok(/รอบก่อนหน้าไม่เปลี่ยน/.test(p.el('r_fromNote').textContent), p.el('r_fromNote').textContent);
  eq(p.el('r_wage').value, 400, 'โหลดค่าอัตราที่ใช้อยู่');
  // บันทึกค่าแรงใหม่ที่รอบปัจจุบัน → ไม่ถาม สลิปเก่าไม่เปลี่ยน
  p.el('r_wage').value = '450'; p.el('saveRate').onclick();
  eq(p.confirms.length, 0); const d = p.db(); eq(d.rateHist.map(h => [h.from, h.r.wage]), [['0000-00', 400], ['2026-12', 450]]);
  eq(p.g('calc(periodOf(new Date(2026,9,5))).L.base'), 400, 'สลิป ต.ค. เท่าเดิม');
});
test('หน้าตั้งค่า: เลือก "เริ่มต้น" แล้วแก้ตัวเลข → ถามยืนยันเป็นภาษาไทย · กดยกเลิก = ไม่เปลี่ยน', () => {
  const p = makePage(pastDb(), { confirm: () => false }); p.g('renderSettings()');
  p.g('renderRateForm("0000-00")'); ok(/สลิป/.test(p.el('r_fromNote').textContent) && /⚠️/.test(p.el('r_fromNote').textContent), 'เตือนใต้ช่อง');
  p.el('r_wage').value = '500'; p.el('saveRate').onclick();
  eq(p.confirms.length, 1); ok(/ย้อนหลัง/.test(p.confirms[0]) && /รอบ ต\.ค\. 69 ถึง รอบ พ\.ย\. 69/.test(p.confirms[0]), p.confirms[0]);
  eq(p.g('db.rateHist[0].r.wage'), 400, 'ไม่เปลี่ยน');
  const p2 = makePage(pastDb(), { confirm: () => true }); p2.g('renderRateForm("0000-00")'); p2.el('r_wage').value = '500'; p2.el('saveRate').onclick();
  eq(p2.db().rateHist[0].r.wage, 500, 'ยืนยันแล้วเปลี่ยน');
  const p3 = makePage(pastDb(), { confirm: () => false }); p3.g('renderRateForm("0000-00")'); p3.el('saveRate').onclick();
  eq(p3.confirms.length, 0, 'บันทึกค่าเดิมไม่ถาม');
});
test('ลบอัตรา: "เริ่มต้น" ไม่มีปุ่มลบและลบไม่ได้ · ลบอัตราที่กระทบรอบเก่าถามก่อน', async () => {
  const db = mkDb({ rateHist: [{ from: '0000-00', r: rate() }, { from: '2026-11', r: rate({ wage: 450 }) }], records: { '2026-11-10': { s: 'work' } } });
  const p = makePage(db, { confirm: () => false }); p.g('renderSettings()');
  ok(!/data-hdel="0000-00"/.test(p.el('rateHist').innerHTML)); ok(/data-hdel="2026-11"/.test(p.el('rateHist').innerHTML));
  const btn = (k) => ({ dataset: { hdel: k }, textContent: 'ลบ' });
  const ev = b => ({ target: { closest: s => s === '[data-hdel]' ? b : null } });
  const b0 = btn('0000-00'); p.el('rateHist').onclick(ev(b0)); eq(p.g('db.rateHist.length'), 2);
  const b1 = btn('2026-11'); p.el('rateHist').onclick(ev(b1)); p.el('rateHist').onclick(ev(b1));
  eq(p.confirms.length, 1); ok(/ย้อนหลัง/.test(p.confirms[0])); eq(p.g('db.rateHist.length'), 2, 'กดยกเลิก ไม่ลบ');
});
test('แผ่นบันทึกรายวัน: ปุ่มล้างบอกวันที่จริง และต้องกดยืนยันก่อนลบ', () => {
  const p = makePage(mkDb({ records: { '2026-12-03': { s: 'work' } } })); p.g('openSheet("2026-12-03")');
  eq(p.el('shDel').textContent, 'ล้างวันที่ 3 ธ.ค.');
  const b = p.el('shDel'); p.el('shDel').onclick({ currentTarget: b });
  ok(p.g('!!db.records["2026-12-03"]'), 'กดครั้งแรกยังไม่ลบ'); ok(/3 ธ\.ค\./.test(b.textContent), b.textContent);
  p.el('shDel').onclick({ currentTarget: b }); eq(p.g('db.records["2026-12-03"]'), undefined, 'กดครั้งที่สองลบ');
  p.g('openSheet("2026-12-05")'); eq(p.el('shDel').textContent, 'ล้างวันที่ 5 ธ.ค.');
});
test('แผ่นบันทึกรายวัน: ตัวอย่างเงินเตือนเมื่อลาป่วยเกินเพดาน', () => {
  const p = makePage(mkDb({ records: days(2026, 10, 1, 30, 'sick') })); p.g('openSheet("2026-12-03");shS="sick";drawChips()');
  ok(/เกินเพดานลาป่วย 30 วัน/.test(p.el('shPrev').innerHTML), p.el('shPrev').innerHTML); ok(/วันนี้ได้ <b[^>]*>0</.test(p.el('shPrev').innerHTML));
});
test('สลิป: แสดงหมายเหตุเมื่อวันลาเกินเพดาน', () => {
  const p = makePage(mkDb({ records: days(2026, 10, 1, 31, 'sick') })); // 1 พ.ย.–1 ธ.ค.
  p.g('renderSum()'); ok(/ลาป่วยเกินเพดาน 30 วัน\/ปี: 1 วัน/.test(p.el('slip').innerHTML), 'สลิปรอบ ธ.ค.');
});
test('ตั้งค่าเพดานวันลา: บันทึกได้ · ว่าง = ไม่จำกัด · ค่าติดลบไม่รับ', () => {
  const p = makePage(mkDb()); p.g('renderSettings()'); eq(p.el('g_capSick').value, 30); eq(p.el('g_capLeave').value, '');
  p.el('g_cut').value = '25'; p.el('g_capSick').value = ''; p.el('g_capLeave').value = '10'; p.el('saveGen').onclick();
  eq([p.db().settings.capSick, p.db().settings.capLeave], ['', 10]);
  p.el('g_capLeave').value = '-2'; p.el('saveGen').onclick(); eq(p.db().settings.capLeave, 10, 'ไม่บันทึกค่าติดลบ');
});
test('สำรองข้อมูล: แชร์ไฟล์ได้ → แชร์ไฟล์ .json แล้วนับว่าสำรองเฉพาะเมื่อยืนยัน', async () => {
  const shared = [];
  const nav = { canShare: o => !!(o.files && o.files[0] instanceof File), share: async o => { shared.push(o.files[0].name); } };
  const p = makePage(mkDb({ records: { '2026-12-01': { s: 'work' } } }), { navigator: nav, confirm: () => false });
  await p.el('bkDown').onclick(); await flush();
  eq(shared.length, 1); ok(/\.json$/.test(shared[0])); eq(p.confirms.length, 1); eq(p.ls.getItem('attpay_me_v1_lastbk'), null, 'ตอบยกเลิก = ยังไม่นับ');
  const p2 = makePage(mkDb({ records: { '2026-12-01': { s: 'work' } } }), { navigator: nav, confirm: () => true });
  await p2.el('bkDown').onclick(); await flush(); ok(+p2.ls.getItem('attpay_me_v1_lastbk') > 0, 'ยืนยันแล้วนับ');
});
test('สำรองข้อมูล: ยกเลิกเมนูแชร์ = ไม่ถาม ไม่นับ · แชร์ไม่ได้ = ดาวน์โหลดแล้วถาม', async () => {
  const nav = { canShare: () => true, share: async () => { const e = new Error('x'); e.name = 'AbortError'; throw e; } };
  const p = makePage(mkDb({ records: { '2026-12-01': { s: 'work' } } }), { navigator: nav });
  await p.el('bkDown').onclick(); await flush(); eq(p.confirms.length, 0); eq(p.ls.getItem('attpay_me_v1_lastbk'), null);
  const p2 = makePage(mkDb({ records: { '2026-12-01': { s: 'work' } } }), { confirm: () => true });
  await p2.el('bkDown').onclick(); await flush();
  eq(p2.ctx.downloads.length, 1); eq(p2.confirms.length, 1); ok(/แอปไฟล์/.test(p2.confirms[0])); ok(+p2.ls.getItem('attpay_me_v1_lastbk') > 0);
});
test('หน้าแอป: เปิดได้ ปฏิทิน/สลิปแสดงผล ไม่มีข้อผิดพลาด', () => {
  const p = makePage(mkDb({ records: { '2026-12-01': { s: 'work', ot: 1 }, '2026-12-02': { s: 'hm' } } }));
  ok(/data-k="2026-12-01"/.test(p.el('grid').innerHTML)); ok(/รับสุทธิ/.test(p.el('slip').innerHTML));
});

/* ---------- sw.js ---------- */
test('sw.js: เปลี่ยนชื่อแคชเป็น kharaeng-v3 และลบเฉพาะแคชเก่าของแอปนี้', async () => {
  const caches = new Map([['kharaeng-v2', 1], ['kharaeng-v3', 1], ['leave2570-cfg', 1]]), L = {};
  const ctx = vm.createContext({ self: { addEventListener: (t, f) => { L[t] = f; }, skipWaiting() {}, clients: { claim() {} } }, location: { origin: 'https://x' }, URL,
    caches: { keys: async () => [...caches.keys()], delete: async k => caches.delete(k), open: async () => ({ addAll: async () => {} }) } });
  vm.runInContext(read('sw.js'), ctx);
  eq(vm.runInContext('CACHE', ctx), 'kharaeng-v3');
  const ev = { waitUntil(p) { ev.p = p; } }; L.activate(ev); await ev.p;
  eq([...caches.keys()].sort(), ['kharaeng-v3', 'leave2570-cfg']);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); pass++; console.log('✓ ' + name); } catch (e) { fail++; console.log('✗ ' + name + '\n    ' + (e && e.stack || e)); }
  }
  console.log(`\n${pass} ผ่าน · ${fail} ไม่ผ่าน`);
  process.exit(fail ? 1 : 0);
})();
