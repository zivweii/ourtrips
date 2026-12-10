import { useEffect, useMemo, useState } from 'react'
import { collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot, serverTimestamp, getDocs } from 'firebase/firestore'
import { db } from './firebase.js'
import { COUNTRIES, byCode } from './countries.js'
import { Icon } from './icons.jsx'
import { Sheet, Confirm } from './ui.jsx'
import { RouteMap } from './map.jsx'
import { airlineOf, airportOf } from './airports.js'
import { useRates } from './rates.jsx'
import { ask, friendly, useCount, DAILY_LIMIT } from './ai.jsx'
import { Schema } from 'firebase/ai'
import { useBookingLinks, BookingView } from './bookings.jsx'
import { fmtDate, daysBetween, todayStr, tripStatus, money, zonedTime, durationText, addDays, nowHM } from './util.js'

/* 讀取旅程底下某一類資料，會即時更新 */
export function useSub(tripId, name) {
  const [list, setList] = useState(null)
  useEffect(() => onSnapshot(collection(db, 'trips', tripId, name),
    (s) => setList(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
    () => setList([])), [tripId, name])
  return list
}

export function HomeExtras({ trip, user }) {
  const flights = useSub(trip.id, 'flights')
  const stays = useSub(trip.id, 'stays')
  const items = useSub(trip.id, 'items')
  const expenses = useSub(trip.id, 'expenses')
  return (
    <>
      <TodayCard trip={trip} items={items} />
      <OverviewMap trip={trip} items={items} />
      <FlightCard trip={trip} flights={flights} user={user} />
      <StayCard trip={trip} stays={stays} user={user} />
      <SpendCard trip={trip} expenses={expenses} />
    </>
  )
}

/* ---------- 旅途中：今天 ---------- */
function TodayCard({ trip, items }) {
  if (tripStatus(trip).kind !== 'ongoing') return null
  const today = todayStr()
  const n = daysBetween(trip.startDate, today) + 1
  const todays = (items || []).filter((x) => x.date === today).sort((a, b) => (a.time || '').localeCompare(b.time || ''))
  const now = nowHM()
  const next = todays.filter((x) => (x.time || '') >= now.slice(0, 2) + ':00').slice(0, 3)
  return (
    <section className="card today">
      <div className="eyebrow">今天・第 {n} 天</div>
      {todays.length === 0 && <p className="small muted" style={{ margin: '6px 0 0' }}>今天還沒有排行程。</p>}
      {todays.length > 0 && next.length === 0 && <p className="small muted" style={{ margin: '6px 0 0' }}>今天的行程都走完了，好好休息！</p>}
      {next.map((x, i) => (
        <div key={x.id} className="today-row">
          <span className="today-time">{x.time}</span>
          <span className={i === 0 ? 'today-next' : ''}>{i === 0 && <span className="tag strong">下一站</span>}{x.title}</span>
        </div>
      ))}
    </section>
  )
}

/* ---------- 航班 ---------- */
const DIRS = [{ id: 'out', label: '去程' }, { id: 'back', label: '回程' }, { id: 'mid', label: '中途' }]

function flightDuration(f) {
  const a = zonedTime(f.date, f.dep, byCode(f.fromCountry)?.tz || 'Asia/Taipei')
  const b = zonedTime(f.arrDate || f.date, f.arr, byCode(f.toCountry)?.tz || 'Asia/Taipei')
  return a && b ? durationText(b - a) : ''
}

function FlightCard({ trip, flights, user }) {
  const [dir, setDir] = useState('out')
  const [editing, setEditing] = useState(null)
  const list = useMemo(() => (flights || []).filter((f) => (f.direction || 'out') === dir)
    .sort((a, b) => `${a.date}${a.dep}`.localeCompare(`${b.date}${b.dep}`)), [flights, dir])
  const dest = (trip.countries || [])[0] || 'JP'
  const blank = dir === 'back'
    ? { direction: 'back', fromCountry: dest, toCountry: 'TW', date: trip.endDate }
    : { direction: dir, fromCountry: dir === 'out' ? 'TW' : dest, toCountry: dest, date: dir === 'out' ? trip.startDate : '' }

  return (
    <section className="card">
      <div className="row between center-y" style={{ marginBottom: 10 }}>
        <h2 className="card-title" style={{ margin: 0 }}>航班</h2>
        <div className="seg" role="tablist" aria-label="航班類型">
          {DIRS.map((d) => (
            <button key={d.id} role="tab" aria-selected={dir === d.id} className={dir === d.id ? 'on' : ''} onClick={() => setDir(d.id)}>{d.label}</button>
          ))}
        </div>
      </div>
      {flights === null && <p className="small muted">讀取中…</p>}
      {flights && list.length === 0 && <p className="small muted" style={{ margin: '4px 0 10px' }}>還沒有{DIRS.find((d) => d.id === dir).label}航班。</p>}
      {list.map((f) => (
        <button key={f.id} className="flight" onClick={() => setEditing(f)} aria-label={`編輯航班 ${f.from} 到 ${f.to}`}>
          <div className="small muted">{fmtDate(f.date, true)}　{[f.airline, f.flightNo].filter(Boolean).join(' ') || '航班號未填'}</div>
          <div className="flight-main">
            <div className="ap"><b>{f.from || '—'}</b><span>{f.fromName}</span><em>{f.dep}</em></div>
            <div className="flight-mid">
              <span>{flightDuration(f)}</span>
              <div className="flight-line"><i /><Icon name="plane" size={16} /><i /></div>
              <span>{f.status === 'confirmed' ? '已確認' : '未確認'}</span>
            </div>
            <div className="ap right"><b>{f.to || '—'}</b><span>{f.toName}</span><em>{f.arr}{f.arrDate && f.arrDate !== f.date ? ' +1' : ''}</em></div>
          </div>
          {(f.checked || f.carry || f.bookingRef) && (
            <div className="flight-foot">
              {f.checked ? <span><Icon name="bag" size={14} />託運 {f.checked} kg</span> : null}
              {f.carry ? <span><Icon name="briefcase" size={14} />手提 {f.carry} kg</span> : null}
              {f.bookingRef ? <span>訂位 {f.bookingRef}</span> : null}
            </div>
          )}
        </button>
      ))}
      <button className="btn small ghost add-link" onClick={() => setEditing(blank)}><Icon name="plus" size={16} />新增{DIRS.find((d) => d.id === dir).label}航班</button>
      {editing && <FlightForm trip={trip} flight={editing} user={user} onClose={() => setEditing(null)} />}
    </section>
  )
}

/* 找家人以前填過的同一個航班 */
async function findPastFlight(flightNo, excludeId) {
  const trips = await getDocs(collection(db, 'trips'))
  let best = null
  for (const t of trips.docs) {
    const fs = await getDocs(collection(db, 'trips', t.id, 'flights'))
    fs.docs.forEach((d) => {
      const x = d.data()
      if (d.id !== excludeId && (x.flightNo || '').toUpperCase().replace(/\s+/g, '') === flightNo && x.from && x.to && (!best || (x.date || '') > (best.date || ''))) best = x
    })
  }
  return best
}
const routeSchema = Schema.object({
  properties: {
    airline: Schema.string(), from: Schema.string({ description: '出發機場 IATA 三碼' }), to: Schema.string({ description: '抵達機場 IATA 三碼' }),
    dep: Schema.string({ description: '通常的出發時間 HH:MM（當地）' }), arr: Schema.string({ description: '通常的抵達時間 HH:MM（當地）' }),
    nextDay: Schema.boolean({ description: '抵達是不是隔天' }), known: Schema.boolean({ description: '是否確定知道這個航班' })
  },
  optionalProperties: ['airline', 'dep', 'arr', 'nextDay']
})
const okHM = (v) => (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v.trim()) ? v.trim().padStart(5, '0') : '')

export function FlightForm({ trip, flight, user, onClose }) {
  const isNew = !flight.id
  const [f, setF] = useState({
    direction: 'out', airline: '', flightNo: '', from: '', fromName: '', fromCountry: 'TW', to: '', toName: '', toCountry: 'JP',
    date: '', dep: '', arrDate: '', arr: '', checked: '', carry: '', bookingRef: '', status: 'unconfirmed', note: '', ...flight
  })
  const [confirmDel, setConfirmDel] = useState(false)
  const [err, setErr] = useState('')
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  const countryOpts = [...new Set(['TW', ...(trip.countries || []), f.fromCountry, f.toCountry])].map(byCode).filter(Boolean)
  const [hint, setHint] = useState('')
  const [looking, setLooking] = useState(false)
  const counter = useCount()

  // 打航班號 → 自動填航空公司
  const onFlightNo = (v) => {
    const no = v.toUpperCase().replace(/\s+/g, '')
    const al = airlineOf(no)
    setF((o) => ({ ...o, flightNo: no, airline: al && (!o.airline || o._autoAirline) ? al : o.airline, _autoAirline: al && (!o.airline || o._autoAirline) ? true : o._autoAirline }))
  }
  // 打機場代碼 → 自動填名稱和國家
  const onAirport = (side, v) => {
    const code = v.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3)
    const ap = airportOf(code)
    setF((o) => ({
      ...o, [side]: code,
      ...(ap ? { [`${side}Name`]: !o[`${side}Name`] || o[`_auto_${side}`] ? ap[0] : o[`${side}Name`], [`${side}Country`]: ap[1], [`_auto_${side}`]: true } : {})
    }))
  }
  // 填入（只補空白的欄位）
  const fillEmpty = (x) => setF((o) => {
    const n = { ...o }
    for (const k of ['airline', 'from', 'fromName', 'fromCountry', 'to', 'toName', 'toCountry', 'dep', 'arr', 'checked', 'carry']) {
      if (x[k] && (!o[k] || (k === 'airline' && o._autoAirline) || (k.endsWith('Country') && !o[k.replace('Country', '')]))) n[k] = x[k]
    }
    if (x.nextDay && o.date && !o.arrDate) { const d = new Date(o.date); d.setDate(d.getDate() + 1); n.arrDate = d.toISOString().slice(0, 10) }
    return n
  })
  // 離開航班號欄位時，先找家人以前填過的紀錄
  const lookupPast = async () => {
    if (!/^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(f.flightNo) || (f.from && f.to)) return
    try {
      const past = await findPastFlight(f.flightNo, flight.id)
      if (past) { fillEmpty(past); setHint(`已從家人上次的紀錄（${past.date || ''}）帶入航線和時間，請確認這次的時間有沒有變。`) }
    } catch { /* 沒網路就算了 */ }
  }
  // 請 AI 查航線
  const lookupAI = async () => {
    if (!/^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(f.flightNo)) return setErr('請先填航班號，例如 JX803')
    if (counter.get() >= DAILY_LIMIT) return setErr('今天的 AI 次數用完了，明天再試。')
    setLooking(true); setErr(''); setHint('')
    try {
      const r = await ask([`航班 ${f.flightNo}${f.airline ? `（${f.airline}）` : ''}${f.date ? `，日期 ${f.date}` : ''}。請告訴我這個航班通常從哪個機場飛到哪個機場（IATA 三碼），以及通常的出發、抵達當地時間。不確定就把 known 設為 false，不要猜。`], routeSchema)
      counter.bump()
      if (!r || r.known === false || !r.from || !r.to) { setHint('AI 不確定這班飛機，請手動填寫。'); return }
      const a = airportOf(r.from), b = airportOf(r.to)
      fillEmpty({
        airline: r.airline || '', from: r.from.toUpperCase(), to: r.to.toUpperCase(), fromName: a?.[0] || '', toName: b?.[0] || '',
        fromCountry: a?.[1] || '', toCountry: b?.[1] || '', dep: okHM(r.dep), arr: okHM(r.arr), nextDay: !!r.nextDay
      })
      setHint('已用 AI 帶入航線和「通常」的時間。時間會隨季節調整，請以機票為準。')
    } catch (e) { setErr(friendly(e)) } finally { setLooking(false) }
  }
  const save = async () => {
    if (!f.from.trim() || !f.to.trim() || !f.date || !f.dep || !f.arr) return setErr('請至少填出發、抵達機場代碼、日期和時間')
    const { id, _autoAirline, _auto_from, _auto_to, ...rest } = f
    const data = { ...rest, from: f.from.trim().toUpperCase(), to: f.to.trim().toUpperCase(), arrDate: f.arrDate || f.date, updatedBy: user.email, updatedAt: serverTimestamp() }
    if (isNew) await addDoc(collection(db, 'trips', trip.id, 'flights'), data)
    else await updateDoc(doc(db, 'trips', trip.id, 'flights', flight.id), data)
    onClose()
  }
  const remove = async () => { await deleteDoc(doc(db, 'trips', trip.id, 'flights', flight.id)); onClose() }
  const preview = flightDuration({ ...f, arrDate: f.arrDate || f.date })

  return (
    <Sheet title={isNew ? '新增航班' : '編輯航班'} onClose={onClose}>
      <div className="seg wide" role="tablist" aria-label="航班類型">
        {DIRS.map((d) => <button key={d.id} type="button" className={f.direction === d.id ? 'on' : ''} aria-selected={f.direction === d.id} onClick={() => set('direction', d.id)}>{d.label}</button>)}
      </div>
      <div className="row gap10">
        <label className="field flex1"><span>航班號</span><input value={f.flightNo} onChange={(e) => onFlightNo(e.target.value)} onBlur={lookupPast} placeholder="JX803" autoCapitalize="characters" /></label>
        <label className="field flex1"><span>航空公司</span><input value={f.airline} onChange={(e) => setF((o) => ({ ...o, airline: e.target.value, _autoAirline: false }))} placeholder="輸入航班號會自動填" /></label>
      </div>
      <div className="row gap8 center-y">
        <button type="button" className="btn small" disabled={looking} onClick={lookupAI}><Icon name="search" size={15} />{looking ? 'AI 查詢中…' : '用 AI 查航線和時間'}</button>
        <span className="small muted flex1">輸入航班號後按這裡，會自動填好機場和時間</span>
      </div>
      {hint && <p className="small hint-box">{hint}</p>}
      <fieldset className="box">
        <legend>出發</legend>
        <div className="row gap10">
          <label className="field w90"><span>機場代碼</span><input value={f.from} maxLength={3} onChange={(e) => onAirport('from', e.target.value)} placeholder="TPE" autoCapitalize="characters" /></label>
          <label className="field flex1"><span>機場名稱</span><input value={f.fromName} onChange={(e) => setF((o) => ({ ...o, fromName: e.target.value, _auto_from: false }))} placeholder="桃園國際機場" /></label>
        </div>
        <div className="row gap10">
          <label className="field flex1"><span>日期</span><input type="date" value={f.date} onChange={(e) => set('date', e.target.value)} /></label>
          <label className="field w110"><span>時間（當地）</span><input type="time" value={f.dep} onChange={(e) => set('dep', e.target.value)} /></label>
        </div>
        <label className="field"><span>所在國家（用來算時差）</span>
          <select value={f.fromCountry} onChange={(e) => set('fromCountry', e.target.value)}>{countryOpts.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}{COUNTRIES.filter((c) => !countryOpts.includes(c)).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select>
        </label>
      </fieldset>
      <fieldset className="box">
        <legend>抵達</legend>
        <div className="row gap10">
          <label className="field w90"><span>機場代碼</span><input value={f.to} maxLength={3} onChange={(e) => onAirport('to', e.target.value)} placeholder="NGO" autoCapitalize="characters" /></label>
          <label className="field flex1"><span>機場名稱</span><input value={f.toName} onChange={(e) => setF((o) => ({ ...o, toName: e.target.value, _auto_to: false }))} placeholder="中部國際機場" /></label>
        </div>
        <div className="row gap10">
          <label className="field flex1"><span>日期（同一天可不填）</span><input type="date" value={f.arrDate} onChange={(e) => set('arrDate', e.target.value)} /></label>
          <label className="field w110"><span>時間（當地）</span><input type="time" value={f.arr} onChange={(e) => set('arr', e.target.value)} /></label>
        </div>
        <label className="field"><span>所在國家（用來算時差）</span>
          <select value={f.toCountry} onChange={(e) => set('toCountry', e.target.value)}>{countryOpts.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}{COUNTRIES.filter((c) => !countryOpts.includes(c)).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select>
        </label>
      </fieldset>
      {preview && <p className="small" style={{ margin: 0 }}>飛行時間：<b>{preview}</b>（已算進時差）</p>}
      <div className="row gap10">
        <label className="field flex1"><span>託運行李（公斤）</span><input type="number" inputMode="decimal" value={f.checked} onChange={(e) => set('checked', e.target.value)} placeholder="30" /></label>
        <label className="field flex1"><span>手提行李（公斤）</span><input type="number" inputMode="decimal" value={f.carry} onChange={(e) => set('carry', e.target.value)} placeholder="10" /></label>
      </div>
      <div className="row gap10">
        <label className="field flex1"><span>訂位代號</span><input value={f.bookingRef} onChange={(e) => set('bookingRef', e.target.value)} /></label>
        <label className="field flex1"><span>狀態</span>
          <select value={f.status} onChange={(e) => set('status', e.target.value)}><option value="unconfirmed">未確認</option><option value="confirmed">已確認</option></select>
        </label>
      </div>
      <label className="field"><span>備註</span><input value={f.note} onChange={(e) => set('note', e.target.value)} /></label>
      {err && <p className="error">{err}</p>}
      <button className="btn primary wide" onClick={save}>儲存</button>
      {!isNew && <button className="btn ghost danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={16} />刪除這個航班</button>}
      {confirmDel && <Confirm title="刪除航班？" danger okText="刪除" message="刪除後無法復原。" onOk={remove} onCancel={() => setConfirmDel(false)} />}
    </Sheet>
  )
}

/* ---------- 住宿 ---------- */
function normStay(s, sorted) {
  const checkIn = s.checkIn || s.date || ''
  let checkOut = s.checkOut
  if (!checkOut && checkIn) {
    const nextStay = sorted.find((o) => (o.checkIn || o.date) > checkIn)
    checkOut = addDays(checkIn, 1)
    if (nextStay && !s.date) checkOut = nextStay.checkIn || nextStay.date
  }
  return { ...s, checkIn, checkOut }
}

function StayCard({ trip, stays, user }) {
  const [idx, setIdx] = useState(0)
  const links = useBookingLinks(trip.id)
  const [viewBooking, setViewBooking] = useState(null)
  const [editing, setEditing] = useState(null)
  const sorted = useMemo(() => {
    const raw = [...(stays || [])].sort((a, b) => (a.checkIn || a.date || '').localeCompare(b.checkIn || b.date || ''))
    return raw.map((s) => normStay(s, raw))
  }, [stays])
  useEffect(() => {
    // 旅途中自動跳到今晚住的那間
    const t = todayStr()
    const i = sorted.findIndex((s) => s.checkIn <= t && t < s.checkOut)
    if (i >= 0) setIdx(i)
  }, [sorted.length])
  const i = Math.min(idx, Math.max(0, sorted.length - 1))
  const s = sorted[i]
  const nights = s && s.checkIn && s.checkOut ? daysBetween(s.checkIn, s.checkOut) : 0
  const mapHref = s ? (s.mapUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.address || s.name)}`) : '#'

  return (
    <section className="card">
      <div className="row between center-y" style={{ marginBottom: 6 }}>
        <h2 className="card-title" style={{ margin: 0 }}>住宿</h2>
        {sorted.length > 1 && (
          <div className="row center-y">
            <button className="icon-btn plain" aria-label="上一間" disabled={i === 0} onClick={() => setIdx(i - 1)}><Icon name="chevronLeft" size={18} /></button>
            <span className="small muted" style={{ minWidth: 40, textAlign: 'center' }}>{i + 1} / {sorted.length}</span>
            <button className="icon-btn plain" aria-label="下一間" disabled={i === sorted.length - 1} onClick={() => setIdx(i + 1)}><Icon name="chevronRight" size={18} /></button>
          </div>
        )}
      </div>
      {stays === null && <p className="small muted">讀取中…</p>}
      {stays && !s && <p className="small muted" style={{ margin: '4px 0 10px' }}>還沒有住宿。</p>}
      {s && (
        <div className="stay" onTouchStart={(e) => { e.currentTarget.dataset.x = e.touches[0].clientX }}
          onTouchEnd={(e) => { const dx = e.changedTouches[0].clientX - Number(e.currentTarget.dataset.x || 0); if (dx < -50 && i < sorted.length - 1) setIdx(i + 1); if (dx > 50 && i > 0) setIdx(i - 1) }}>
          <div className="stay-name">{s.name}</div>
          <div className="small muted">{s.address || '地址未填'}</div>
          <div className="stay-dates">
            <div><span>入住</span><b>{fmtDate(s.checkIn).slice(5)}</b><em>{s.checkInTime || ''}</em></div>
            <span className="badge">{nights} 晚</span>
            <div className="right"><span>退房</span><b>{fmtDate(s.checkOut).slice(5)}</b><em>{s.checkOutTime || ''}</em></div>
          </div>
          <div className="row gap8">
            <a className="btn small flex1" href={mapHref} target="_blank" rel="noopener noreferrer"><Icon name="pin" size={16} />地圖</a>
            {links.get(s.id)?.length ? <button className="btn small flex1" onClick={() => setViewBooking(links.get(s.id)[0])}><Icon name="doc" size={16} />預約單</button> : null}
            <button className="btn small flex1" onClick={() => setEditing(s)}><Icon name="edit" size={16} />編輯</button>
          </div>
          {(s.price || s.bookingNo) && (
            <div className="small" style={{ marginTop: 10 }}>{[s.price ? money(s.price, s.currency || 'JPY') : '', s.bookingNo ? `訂房編號 ${s.bookingNo}` : ''].filter(Boolean).join('　·　')}</div>
          )}
        </div>
      )}
      <button className="btn small ghost add-link" onClick={() => setEditing({ checkIn: s ? s.checkOut : trip.startDate, currency: byCode((trip.countries || [])[0])?.currency || 'JPY' })}><Icon name="plus" size={16} />新增住宿</button>
      {editing && <StayForm trip={trip} stay={editing} user={user} onClose={() => setEditing(null)} />}
      {viewBooking && <BookingView b={viewBooking} onClose={() => setViewBooking(null)} />}
    </section>
  )
}

function StayForm({ trip, stay, user, onClose }) {
  const isNew = !stay.id
  const [f, setF] = useState({ name: '', address: '', checkIn: '', checkInTime: '15:00', checkOut: '', checkOutTime: '11:00', bookingNo: '', price: '', currency: 'JPY', mapUrl: '', note: '', ...stay })
  const [confirmDel, setConfirmDel] = useState(false)
  const [err, setErr] = useState('')
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  const nights = f.checkIn && f.checkOut ? daysBetween(f.checkIn, f.checkOut) : 0
  const currencies = [...new Set(['TWD', ...(trip.countries || []).map((c) => byCode(c)?.currency).filter(Boolean), f.currency])]
  const save = async () => {
    if (!f.name.trim()) return setErr('請填住宿名稱')
    if (!f.checkIn || !f.checkOut || f.checkOut <= f.checkIn) return setErr('請確認入住和退房日期（退房要晚於入住）')
    const { id, ...rest } = f
    const data = { ...rest, name: f.name.trim(), date: f.checkIn, updatedBy: user.email, updatedAt: serverTimestamp() }
    if (isNew) await addDoc(collection(db, 'trips', trip.id, 'stays'), data)
    else await updateDoc(doc(db, 'trips', trip.id, 'stays', stay.id), data)
    onClose()
  }
  const remove = async () => { await deleteDoc(doc(db, 'trips', trip.id, 'stays', stay.id)); onClose() }
  return (
    <Sheet title={isNew ? '新增住宿' : '編輯住宿'} onClose={onClose}>
      <label className="field"><span>住宿名稱</span><input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="HOTEL ERENOA" /></label>
      <label className="field"><span>地址</span><input value={f.address} onChange={(e) => set('address', e.target.value)} placeholder="愛知縣名古屋市中區錦3-12-29" /></label>
      <div className="row gap10">
        <label className="field flex1"><span>入住日</span><input type="date" value={f.checkIn} onChange={(e) => set('checkIn', e.target.value)} /></label>
        <label className="field w110"><span>時間</span><input type="time" value={f.checkInTime} onChange={(e) => set('checkInTime', e.target.value)} /></label>
      </div>
      <div className="row gap10">
        <label className="field flex1"><span>退房日</span><input type="date" value={f.checkOut} min={f.checkIn} onChange={(e) => set('checkOut', e.target.value)} /></label>
        <label className="field w110"><span>時間</span><input type="time" value={f.checkOutTime} onChange={(e) => set('checkOutTime', e.target.value)} /></label>
      </div>
      {nights > 0 && <p className="small" style={{ margin: 0 }}>共 <b>{nights} 晚</b></p>}
      <div className="row gap10">
        <label className="field flex1"><span>價格</span><input type="number" inputMode="decimal" value={f.price} onChange={(e) => set('price', e.target.value)} /></label>
        <label className="field w110"><span>幣別</span><select value={f.currency} onChange={(e) => set('currency', e.target.value)}>{currencies.map((c) => <option key={c}>{c}</option>)}</select></label>
      </div>
      <label className="field"><span>訂房編號</span><input value={f.bookingNo} onChange={(e) => set('bookingNo', e.target.value)} /></label>
      <label className="field"><span>Google 地圖連結（可不填，會用地址搜尋）</span><input value={f.mapUrl || ''} onChange={(e) => set('mapUrl', e.target.value)} placeholder="https://maps.app.goo.gl/…" /></label>
      <label className="field"><span>備註</span><input value={f.note} onChange={(e) => set('note', e.target.value)} /></label>
      {err && <p className="error">{err}</p>}
      <button className="btn primary wide" onClick={save}>儲存</button>
      {!isNew && <button className="btn ghost danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={16} />刪除這間住宿</button>}
      {confirmDel && <Confirm title="刪除住宿？" danger okText="刪除" message="刪除後無法復原。" onOk={remove} onCancel={() => setConfirmDel(false)} />}
    </Sheet>
  )
}

/* ---------- 花費總覽（詳細記帳在階段 5） ---------- */
export const CATS = [
  { id: 'shopping', label: '購物', color: 'var(--c1)' }, { id: 'food', label: '食', color: 'var(--c2)' },
  { id: 'transport', label: '交通', color: 'var(--c3)' }, { id: 'lodging', label: '住宿', color: 'var(--c4)' },
  { id: 'fun', label: '娛樂', color: 'var(--c5)' }, { id: 'other', label: '其他', color: 'var(--c6)' }
]
export function SpendCard({ trip, expenses }) {
  const firstCur = expenses?.[0]?.currency || 'JPY'
  const { toTWD } = useRates(trip, [firstCur])
  if (!expenses || expenses.length === 0) return null
  const cur = firstCur
  const twd = (n) => {
    if (cur === 'TWD') return null
    const v = toTWD(n, cur)
    return v == null ? null : <small className="twd">約 {money(v, 'TWD')}</small>
  }
  const same = expenses.filter((e) => (e.currency || 'JPY') === cur)
  const total = same.reduce((a, e) => a + (Number(e.amount) || 0), 0)
  const by = CATS.map((c) => ({ ...c, sum: same.filter((e) => (e.category || 'other') === c.id).reduce((a, e) => a + (Number(e.amount) || 0), 0) }))
    .filter((c) => c.sum > 0).sort((a, b) => b.sum - a.sum)
  return (
    <section className="card">
      <div className="row between" style={{ alignItems: 'baseline' }}>
        <h2 className="card-title" style={{ margin: 0 }}>旅途花費</h2>
        <span className="small muted">{same.length} 筆</span>
      </div>
      <div className="big-num">{money(total, cur)}{twd(total)}</div>
      <div className="bar">{by.map((c) => <span key={c.id} style={{ width: `${(c.sum / total) * 100}%`, background: c.color }} />)}</div>
      <div className="legend">
        {by.map((c) => (
          <div key={c.id}><span><i style={{ background: c.color }} />{c.label}</span><b>{money(c.sum, cur)}{twd(c.sum)}</b></div>
        ))}
      </div>
    </section>
  )
}

/* ---------- 全程地圖 ---------- */
function OverviewMap({ trip, items }) {
  const pts = (items || []).filter((x) => Number.isFinite(x.lat))
    .sort((a, b) => `${a.date}${a.time || '99'}`.localeCompare(`${b.date}${b.time || '99'}`))
  if (!pts.length) return null
  const points = pts.map((x) => ({ lat: x.lat, lng: x.lng, label: x.day || 1, title: `Day ${x.day || 1}・${x.title}` }))
  const c = byCode((trip.countries || [])[0])
  return (
    <section className="card map-card">
      <RouteMap groups={[{ points }]} center={c?.center} zoom={c?.zoom} height={190} interactive={false} />
      <div className="map-foot">
        <span className="small muted">{new Set(pts.map((x) => x.day)).size} 天・{pts.length} 個地點（數字是第幾天）</span>
        <a className="btn small ghost" href={`#/trip/${trip.id}/plan`}>看行程<Icon name="chevronRight" size={16} /></a>
      </div>
    </section>
  )
}
