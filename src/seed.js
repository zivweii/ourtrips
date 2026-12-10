import { collection, doc, writeBatch, serverTimestamp, getDoc, getDocs } from 'firebase/firestore'
import { db } from './firebase.js'
import { byCode } from './countries.js'

export const SUBCOLLECTIONS = ['days', 'items', 'stays', 'expenses', 'flights', 'extraCosts', 'guides', 'shopping', 'todos', 'packing', 'bookings']

export { parseTripExcel } from './excel.js'

// 把解析好的資料寫進資料庫，回傳旅程的編號。
// meta.targetId 有值 → 加到現有旅程；沒有 → 建立新旅程
export async function importTrip(parsed, meta, email) {
  const isNew = !meta.targetId
  const tripRef = isNew ? doc(collection(db, 'trips')) : doc(db, 'trips', meta.targetId)
  const ops = []
  let existingDates = new Set()
  if (isNew) {
    ops.push((b) => b.set(tripRef, {
      name: meta.name, countries: meta.countries, travelers: meta.travelers,
      startDate: parsed.startDate, endDate: parsed.endDate, cover: '', source: parsed.source || 'excel',
      createdAt: serverTimestamp(), createdBy: email, updatedAt: serverTimestamp(), updatedBy: email
    }))
  } else {
    const t = (await getDoc(tripRef)).data() || {}
    const start = [t.startDate, parsed.startDate].filter(Boolean).sort()[0]
    const end = [t.endDate, parsed.endDate].filter(Boolean).sort().pop()
    ops.push((b) => b.update(tripRef, { startDate: start || t.startDate, endDate: end || t.endDate, updatedAt: serverTimestamp(), updatedBy: email }))
    existingDates = new Set((await getDocs(collection(db, 'trips', tripRef.id, 'days'))).docs.map((d) => d.data().date))
  }
  const base = Date.now() % 100000
  const add = (sub, list) => list.forEach((x, i) =>
    ops.push((b) => b.set(doc(collection(db, 'trips', tripRef.id, sub)), { ...x, order: base + i })))
  add('days', parsed.days.filter((d) => isNew || (d.title && !existingDates.has(d.date))))
  add('items', parsed.items)
  add('stays', parsed.stays.map((x) => (x.price && !x.currency ? { ...x, currency: byCode((meta.countries || [])[0])?.currency || 'JPY' } : x)))
  const dest = (meta.countries || [])[0] || 'JP'
  add('flights', (parsed.flights || []).map((f) => {
    const out = !parsed.endDate || f.date < parsed.endDate || f.date === parsed.startDate
    return { direction: out ? 'out' : 'back', fromCountry: out ? 'TW' : dest, toCountry: out ? dest : 'TW', checked: '', carry: '', note: '', ...f, updatedBy: email }
  }))
  // 沒寫幣別的花費 → 用這趟旅程第一個國家的貨幣
  const localCur = byCode((meta.countries || [])[0])?.currency || 'JPY'
  add('expenses', parsed.expenses.map((e) => ({ ...e, currency: e.currency || localCur, createdBy: email })))
  add('extraCosts', parsed.extraCosts || [])
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db)
    ops.slice(i, i + 400).forEach((fn) => fn(b))
    await b.commit()
  }
  return tripRef.id
}

/* ---------- 日期搬移 ---------- */
// 每種資料裡有哪些日期欄位（第一個是判斷用的主要日期）
const DATE_FIELDS = { days: ['date'], items: ['date'], stays: ['checkIn', 'checkOut', 'date'], flights: ['date', 'arrDate'], expenses: ['date'] }
const plusDays = (s, n) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return s
  const [y, m, d] = s.split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}
export const daysBetween = (a, b) => {
  const [y1, m1, d1] = a.split('-').map(Number); const [y2, m2, d2] = b.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000)
}
const shiftOne = (x, fields, n) => {
  const out = {}
  fields.forEach((k) => { if (x[k]) out[k] = plusDays(x[k], n) })
  return out
}

// 還沒存進資料庫的匯入資料，整批往後（或往前）移 n 天
export function shiftParsed(p, n) {
  if (!n) return p
  const mv = (list, key) => (list || []).map((x) => ({ ...x, ...shiftOne(x, DATE_FIELDS[key] || ['date'], n) }))
  return {
    ...p, startDate: plusDays(p.startDate, n), endDate: plusDays(p.endDate, n),
    days: mv(p.days, 'days'), items: mv(p.items, 'items'), stays: mv(p.stays, 'stays'), flights: mv(p.flights, 'flights'), expenses: mv(p.expenses, 'expenses')
  }
}

// 找出日期不在旅程期間內的行程、住宿、航班
export async function findOutside(tripId, start, end) {
  const found = []
  for (const sub of ['items', 'days', 'stays', 'flights']) {
    const snap = await getDocs(collection(db, 'trips', tripId, sub))
    snap.docs.forEach((d) => {
      const v = d.data()[DATE_FIELDS[sub][0]]
      if (v && (v < start || v > end) && (sub !== 'days' || d.data().title)) found.push({ sub, date: v })
    })
  }
  if (!found.length) return null
  const dates = found.map((x) => x.date).sort()
  return { count: found.filter((x) => x.sub === 'items').length, total: found.length, min: dates[0], max: dates[dates.length - 1] }
}

// 把旅程裡符合條件的資料日期一起移 n 天；newStart 用來重算「第幾天」
export async function shiftTripDates(tripId, n, pick, newStart) {
  if (!n) return 0
  const ops = []
  for (const sub of Object.keys(DATE_FIELDS)) {
    const snap = await getDocs(collection(db, 'trips', tripId, sub))
    const moved = []
    snap.docs.forEach((d) => {
      const x = d.data()
      const main = x[DATE_FIELDS[sub][0]]
      if (!main || !pick(main)) {
        // 航班抵達日跟出發日差太多（之前手動改過出發日）→ 順便修正
        if (sub === 'flights' && x.date && x.arrDate && Math.abs(daysBetween(x.date, x.arrDate)) > 2) ops.push([d.ref, { arrDate: x.date }])
        return
      }
      const upd = shiftOne(x, DATE_FIELDS[sub], n)
      if ((sub === 'items' || sub === 'days') && newStart && upd.date) upd.day = daysBetween(newStart, upd.date) + 1
      ops.push([d.ref, upd])
      if (sub === 'days') moved.push(upd.date)
    })
    // 移過來的日子如果已經有一個空白（沒標題）的同一天，把空白的刪掉，避免重複
    if (sub === 'days') snap.docs.forEach((d) => {
      const x = d.data()
      if (!pick(x.date) && !x.title && moved.includes(x.date)) ops.push([d.ref, null])
    })
  }
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db)
    ops.slice(i, i + 400).forEach(([ref, upd]) => (upd ? b.update(ref, upd) : b.delete(ref)))
    await b.commit()
  }
  return ops.length
}
