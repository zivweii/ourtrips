import { useEffect, useState } from 'react'
import { doc, updateDoc } from 'firebase/firestore'
import { db } from './firebase.js'
import { byCode } from './countries.js'
import { Icon } from './icons.jsx'
import { Sheet } from './ui.jsx'
import { getRate, money } from './util.js'

// 這趟旅程會用到的外幣
export function tripCurrencies(trip) {
  return [...new Set((trip.countries || []).map((c) => byCode(c)?.currency).filter((c) => c && c !== 'TWD'))]
}

/* 匯率：家人一起設定的「實際匯率」優先，沒有就用每天自動抓的匯率 */
export function useRates(trip, extra = []) {
  const curs = [...new Set([...tripCurrencies(trip), ...extra.filter((c) => c && c !== 'TWD')])]
  const [auto, setAuto] = useState({})
  useEffect(() => {
    let alive = true
    curs.forEach((c) => getRate(c, 'TWD').then((r) => alive && r && setAuto((o) => ({ ...o, [c]: r }))))
    return () => { alive = false }
  }, [curs.join(',')])
  const manual = trip.rates || {}
  const rateOf = (c) => (c === 'TWD' ? 1 : manual[c] || auto[c] || null)
  const toTWD = (amount, c) => { const r = rateOf(c || 'TWD'); return r ? (Number(amount) || 0) * r : null }
  return { curs, auto, manual, rateOf, toTWD }
}

export function RateCard({ trip, rates, user }) {
  const [edit, setEdit] = useState(false)
  const [cur, setCur] = useState(rates.curs[0] || 'JPY')
  const [a, setA] = useState('1000')
  const [dir, setDir] = useState('toTWD')
  const r = rates.rateOf(cur)
  if (!rates.curs.length) return null
  const n = Number(a) || 0
  const out = r ? (dir === 'toTWD' ? n * r : n / r) : null
  return (
    <section className="card">
      <div className="row between center-y">
        <h2 className="card-title" style={{ margin: 0 }}>匯率換算</h2>
        <button className="btn small ghost" onClick={() => setEdit(true)}><Icon name="edit" size={15} />設定匯率</button>
      </div>
      {rates.curs.length > 1 && (
        <div className="seg" style={{ marginTop: 8 }}>{rates.curs.map((c) => <button key={c} className={c === cur ? 'on' : ''} onClick={() => setCur(c)}>{c}</button>)}</div>
      )}
      <div className="conv">
        <label className="conv-in">
          <span>{dir === 'toTWD' ? cur : 'TWD'}</span>
          <input type="number" inputMode="decimal" value={a} onChange={(e) => setA(e.target.value)} aria-label="輸入金額" />
        </label>
        <button className="icon-btn" aria-label="對調換算方向" onClick={() => setDir(dir === 'toTWD' ? 'fromTWD' : 'toTWD')}><Icon name="swap" size={18} /></button>
        <div className="conv-out">
          <span>{dir === 'toTWD' ? 'TWD' : cur}</span>
          <b>{out == null ? '—' : money(out, dir === 'toTWD' ? 'TWD' : cur)}</b>
        </div>
      </div>
      <p className="small muted" style={{ margin: '8px 0 0' }}>
        {r ? `1 ${cur} = ${r.toFixed(r < 0.1 ? 5 : 4)} TWD` : '還沒有匯率（連上網路會自動抓）'}
        {rates.manual[cur] ? '（你們設定的實際匯率）' : r ? '（今日匯率）' : ''}
      </p>
      {edit && <RateSheet trip={trip} rates={rates} user={user} onClose={() => setEdit(false)} />}
    </section>
  )
}

function RateSheet({ trip, rates, user, onClose }) {
  const [vals, setVals] = useState(Object.fromEntries(rates.curs.map((c) => [c, rates.manual[c] ? String(rates.manual[c]) : ''])))
  const save = async () => {
    const out = {}
    Object.entries(vals).forEach(([c, v]) => { const n = Number(v); if (n > 0) out[c] = n })
    await updateDoc(doc(db, 'trips', trip.id), { rates: out, updatedBy: user.email })
    onClose()
  }
  return (
    <Sheet title="設定匯率" onClose={onClose}>
      <p className="small muted" style={{ margin: 0 }}>填你們實際換錢的匯率，全家的記帳都會用這個換算台幣。空白就用每天自動抓的匯率。</p>
      {rates.curs.map((c) => (
        <label key={c} className="field">
          <span>1 {c} 等於多少台幣？{rates.auto[c] ? `（今日 ${rates.auto[c].toFixed(4)}）` : ''}</span>
          <input type="number" inputMode="decimal" step="any" value={vals[c]} onChange={(e) => setVals({ ...vals, [c]: e.target.value })} placeholder={rates.auto[c] ? rates.auto[c].toFixed(4) : ''} />
        </label>
      ))}
      <button className="btn primary wide" onClick={save}>儲存</button>
    </Sheet>
  )
}
