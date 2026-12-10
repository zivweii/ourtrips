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
