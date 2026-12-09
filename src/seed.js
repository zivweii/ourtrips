import { collection, doc, writeBatch, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase.js'

export const SUBCOLLECTIONS = ['days', 'items', 'stays', 'expenses', 'flights', 'extraCosts', 'guides', 'shopping', 'todos', 'packing', 'bookings']

export { parseTripExcel } from './excel.js'

// 把解析好的資料寫進資料庫，回傳新旅程的編號
export async function importTrip(parsed, meta, email) {
  const tripRef = doc(collection(db, 'trips'))
  const ops = [(b) => b.set(tripRef, {
    name: meta.name, countries: meta.countries, travelers: meta.travelers,
    startDate: parsed.startDate, endDate: parsed.endDate, cover: '', source: 'excel',
    createdAt: serverTimestamp(), createdBy: email, updatedAt: serverTimestamp(), updatedBy: email
  })]
  const add = (sub, list) => list.forEach((x, i) =>
    ops.push((b) => b.set(doc(collection(db, 'trips', tripRef.id, sub)), { ...x, order: i })))
  add('days', parsed.days)
  add('items', parsed.items)
  add('stays', parsed.stays)
  add('expenses', parsed.expenses.map((e) => ({ ...e, createdBy: email })))
  add('extraCosts', parsed.extraCosts)
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db)
    ops.slice(i, i + 400).forEach((fn) => fn(b))
    await b.commit()
  }
  return tripRef.id
}
