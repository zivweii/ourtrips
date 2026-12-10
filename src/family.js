import { useEffect, useState } from 'react'
import { doc, onSnapshot, updateDoc } from 'firebase/firestore'
import { db } from './firebase.js'

// 全家固定成員（存在 config/family 的 people 欄位），所有畫面共用一份
let cache = null
const listeners = new Set()
let unsub = null
function start() {
  if (unsub) return
  unsub = onSnapshot(doc(db, 'config', 'family'), (s) => {
    cache = s.data()?.people || []
    listeners.forEach((fn) => fn(cache))
  }, () => {})
}
export function useFamilyPeople() {
  const [v, setV] = useState(cache || [])
  useEffect(() => {
    start()
    listeners.add(setV)
    if (cache) setV(cache)
    return () => listeners.delete(setV)
  }, [])
  return v
}
export const saveFamilyPeople = (people) => updateDoc(doc(db, 'config', 'family'), { people })

// 這趟旅程的成員：這趟有特別設定就用它，沒有就用全家固定成員
export function tripPeople(trip, fam) {
  return Array.isArray(trip.people) && trip.people.length ? trip.people : fam
}
