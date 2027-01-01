import { useEffect, useMemo, useRef, useState } from 'react'
import { collection, doc, addDoc, updateDoc, deleteDoc, setDoc, writeBatch, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase.js'
import { byCode } from './countries.js'
import { Icon } from './icons.jsx'
import { Sheet, Confirm } from './ui.jsx'
import { useSub } from './home.jsx'
import { RouteMap, searchPlace } from './map.jsx'
import { useBookingLinks, BookingView } from './bookings.jsx'
import { fmtDate, addDays, daysBetween, todayStr, tripStatus, money } from './util.js'

export const CATEGORIES = [
  { id: 'sight', label: '景點', icon: 'camera' },
  { id: 'food', label: '美食', icon: 'food' },
  { id: 'shop', label: '逛街', icon: 'bag' },
  { id: 'transport', label: '交通', icon: 'train' },
  { id: 'stay', label: '住宿', icon: 'bed' },
  { id: 'other', label: '其他', icon: 'pin' }
]
export const MODES = [
  { id: 'walk', label: '步行', icon: 'walk', g: 'walking' },
  { id: 'train', label: '電車', icon: 'train', g: 'transit' },
  { id: 'bus', label: '公車', icon: 'bus', g: 'transit' },
  { id: 'taxi', label: '計程車', icon: 'car', g: 'driving' },
  { id: 'car', label: '開車', icon: 'car', g: 'driving' },
  { id: 'ferry', label: '渡輪', icon: 'ship', g: 'transit' },
  { id: 'plane', label: '飛機', icon: 'plane', g: 'transit' },
  { id: 'other', label: '其他', icon: 'dots', g: 'transit' }
]
const catOf = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[5]
const modeOf = (id) => MODES.find((m) => m.id === id)

export const sortItems = (list) => [...list].sort((a, b) => {
  const ta = a.time || '99:99', tb = b.time || '99:99'
  return ta === tb ? (a.order ?? 0) - (b.order ?? 0) : ta.localeCompare(tb)
})

function tripDates(trip) {
  const n = Math.max(1, daysBetween(trip.startDate, trip.endDate || trip.startDate) + 1)
  return Array.from({ length: n }, (_, i) => addDays(trip.startDate, i))
}

function navUrl(from, to, mode, countryName) {
  const p = (x) => (Number.isFinite(x.lat) && Number.isFinite(x.lng) ? `${x.lat},${x.lng}` : `${x.title} ${countryName || ''}`.trim())
  const g = modeOf(mode)?.g || 'transit'
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(p(from))}&destination=${encodeURIComponent(p(to))}&travelmode=${g}`
}

export function TripPlan({ trip, user }) {
  const dates = tripDates(trip)
  const items = useSub(trip.id, 'items')
  const days = useSub(trip.id, 'days')
  const expenses = useSub(trip.id, 'expenses')
  const key = `day_${trip.id}`
  const [sel, setSel] = useState(() => {
    const saved = sessionStorage.getItem(key)
    if (saved && dates.includes(saved)) return saved
    return tripStatus(trip).kind === 'ongoing' ? todayStr() : dates[0]
  })
  useEffect(() => { try { sessionStorage.setItem(key, sel) } catch { /* 忽略 */ } }, [sel])
  const date = dates.includes(sel) ? sel : dates[0]
  const dayNo = dates.indexOf(date) + 1
  const [showAll, setShowAll] = useState(false)
  const [editing, setEditing] = useState(null)
  const [editTitle, setEditTitle] = useState(false)
  const [locating, setLocating] = useState(false)
  const chipsRef = useRef(null)
  const links = useBookingLinks(trip.id)
  const [viewBooking, setViewBooking] = useState(null)

  useEffect(() => {
    const el = chipsRef.current?.querySelector('[aria-current="true"]')
    el?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [date])

  const dayDoc = (days || []).find((d) => d.date === date)
  const list = useMemo(() => sortItems((items || []).filter((x) => x.date === date)), [items, date])
  const country = byCode((trip.countries || [])[0])
  const daySpend = (expenses || []).filter((e) => e.date === date)
  const spendCur = daySpend[0]?.currency || country?.currency || 'JPY'
  const missing = list.filter((x) => !Number.isFinite(x.lat))

  const groups = showAll
    ? dates.map((d) => ({ dim: d !== date, points: sortItems((items || []).filter((x) => x.date === d)).filter((x) => Number.isFinite(x.lat)).map((x, i) => ({ lat: x.lat, lng: x.lng, label: i + 1, title: x.title })) }))
    : [{ points: list.map((x, i) => ({ lat: x.lat, lng: x.lng, label: i + 1, title: x.title })) }]

  const addDay = async () => {
    await updateDoc(doc(db, 'trips', trip.id), { endDate: addDays(trip.endDate || trip.startDate, 1), updatedAt: serverTimestamp(), updatedBy: user.email })
    setSel(addDays(trip.endDate || trip.startDate, 1))
  }

  const reorder = async (from, to) => {
    if (from === to) return
    const arr = [...list]
    const [moved] = arr.splice(from, 1)
    arr.splice(to, 0, moved)
    const times = list.map((x) => x.time || '')
    const b = writeBatch(db)
    arr.forEach((x, i) => b.update(doc(db, 'trips', trip.id, 'items', x.id), { order: i, time: times[i] }))
    await b.commit()
  }

  return (
    <>
      <header className="topbar" style={{ paddingBottom: 8 }}>
        <div>
          <a href={`#/trip/${trip.id}`} className="back"><Icon name="chevronLeft" size={18} />{trip.name}</a>
          <h1>每日行程</h1>
        </div>
        <button className="icon-btn dark" aria-label="新增一站" onClick={() => setEditing({ date, time: '' })}><Icon name="plus" /></button>
      </header>

      <nav className="day-chips" aria-label="選擇日期" ref={chipsRef}>
        {dates.map((d, i) => (
          <button key={d} aria-current={d === date ? 'true' : undefined} className={d === date ? 'on' : ''} onClick={() => setSel(d)}>
            <b>Day {i + 1}</b><span>{fmtDate(d, true).slice(5).replace('（', ' ').replace('）', '')}</span>
          </button>
        ))}
        <button className="add" onClick={addDay} aria-label="增加一天"><Icon name="plus" size={18} /><span>增加日期</span></button>
      </nav>

      <main className="stack">
        <div className="day-head">
          <div className="flex1">
            <div className="small muted">{fmtDate(date, true)}　Day {dayNo}</div>
            <h2>{dayDoc?.title || '未命名的一天'}</h2>
          </div>
          <button className="icon-btn plain" aria-label="修改這天的標題" onClick={() => setEditTitle(true)}><Icon name="edit" size={18} /></button>
        </div>

        <section className="card map-card">
          <RouteMap groups={groups} center={country?.center} zoom={country?.zoom} />
          <div className="map-foot">
            <label className="switch-label"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />顯示全部行程</label>
            {missing.length > 0 && <button className="btn small" onClick={() => setLocating(true)}><Icon name="pin" size={15} />{missing.length} 站還沒有位置</button>}
          </div>
        </section>

        {items === null && <p className="small muted">讀取中…</p>}
        {items && list.length === 0 && <div className="card soon small"><p className="muted" style={{ margin: 0 }}>這天還沒有行程，按右上角「+」新增第一站。</p></div>}
        <Timeline list={list} trip={trip} country={country} onEdit={setEditing} onReorder={reorder} links={links} onBooking={setViewBooking} />

        {daySpend.length > 0 && (
          <section className="card row between center-y">
            <div><div className="small muted">今日花費</div><div style={{ fontSize: 22, fontWeight: 700 }}>{money(daySpend.reduce((a, e) => a + (Number(e.amount) || 0), 0), spendCur)}</div></div>
            <div className="small muted" style={{ textAlign: 'right' }}>
              <div>刷卡 {money(daySpend.filter((e) => e.method === 'card').reduce((a, e) => a + (Number(e.amount) || 0), 0), spendCur)}</div>
              <div>現金 {money(daySpend.filter((e) => e.method !== 'card').reduce((a, e) => a + (Number(e.amount) || 0), 0), spendCur)}</div>
            </div>
          </section>
        )}
        <button className="btn dashed" onClick={() => setEditing({ date, time: '' })}><Icon name="plus" size={16} />新增一站</button>
      </main>

      {editing && <ItemForm trip={trip} item={editing} dates={dates} user={user} onClose={() => setEditing(null)} />}
      {editTitle && <DayTitleSheet trip={trip} date={date} dayNo={dayNo} dayDoc={dayDoc} onClose={() => setEditTitle(false)} />}
      {viewBooking && <BookingView b={viewBooking} onClose={() => setViewBooking(null)} />}
      {locating && <AutoLocate trip={trip} list={missing} onClose={() => setLocating(false)} />}
    </>
  )
}

/* ---------- 時間軸（可拖拉排序） ---------- */
export function Timeline({ list, trip, country, onEdit, onReorder, links, onBooking }) {
  const refs = useRef([])
  const [drag, setDrag] = useState(null) // { from, to, dy, heights }

  const start = (e, i) => {
    e.preventDefault()
    const rects = refs.current.slice(0, list.length).map((el) => el.getBoundingClientRect())
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ from: i, to: i, dy: 0, y0: e.clientY, rects })
  }
  const move = (e) => {
    if (!drag) return
    const dy = e.clientY - drag.y0
    const r = drag.rects[drag.from]
    const mid = r.top + r.height / 2 + dy
    // 其他站中，中心點在拖曳中心點上方的數量 = 新位置
    const to = drag.rects.filter((rc, j) => j !== drag.from && rc.top + rc.height / 2 < mid).length
    setDrag({ ...drag, dy, to })
  }
  const end = () => {
    if (!drag) return
    const { from, to } = drag
    setDrag(null)
    onReorder(from, to)
  }
  const shiftOf = (i) => {
    if (!drag || i === drag.from) return 0
    const h = drag.rects[drag.from].height
    if (drag.from < drag.to && i > drag.from && i <= drag.to) return -h
    if (drag.to < drag.from && i >= drag.to && i < drag.from) return h
    return 0
  }

  return (
    <section className="timeline">
      {list.map((x, i) => {
        const cat = catOf(x.category)
        const t = x.transport
        const prev = list[i - 1]
        const mode = t ? modeOf(t.mode) : null
        const dragging = drag && drag.from === i
        return (
          <div key={x.id} ref={(el) => { refs.current[i] = el }} className={`tl-block${dragging ? ' dragging' : ''}`}
            style={{ transform: `translateY(${dragging ? drag.dy : shiftOf(i)}px)` }}>
            {i > 0 && (
              <div className="tl-move">
                <div className="tl-time" />
                <button className="tl-move-info" onClick={() => onEdit({ ...x, _focusTransport: true })} aria-label={`編輯到 ${x.title} 的交通`}>
                  {mode ? <Icon name={mode.icon} size={14} /> : <Icon name="dots" size={14} />}
                  <span>{mode ? [mode.label, t.minutes ? `${t.minutes} 分` : '', t.cost ? money(t.cost, t.currency || country?.currency || 'JPY') : '', t.note].filter(Boolean).join('　') : '交通方式未填'}</span>
                </button>
                <a className="tl-nav" href={navUrl(prev, x, t?.mode, country?.name)} target="_blank" rel="noopener noreferrer" aria-label={`導航：${prev.title} 到 ${x.title}`}><Icon name="nav" size={14} />導航</a>
              </div>
            )}
            <article className="tl-row">
              <div className="tl-time">{x.time || '—'}</div>
              <div className="tl-card">
                <span className="tl-num">{i + 1}</span>
                <button className="tl-body" onClick={() => onEdit(x)}>
                  <span className="tl-title">{x.title}</span>
                  <span className="tl-sub"><Icon name={cat.icon} size={13} />{[cat.label, x.stay ? `停留 ${x.stay} 分` : '', x.note].filter(Boolean).join('・')}</span>
                </button>
                {links?.get(x.id)?.length ? <button className="tl-icon" onClick={() => onBooking(links.get(x.id)[0])} aria-label={`查看 ${x.title} 的預約單`}><Icon name="doc" size={16} /></button> : null}
                {x.mapUrl || Number.isFinite(x.lat)
                  ? <a className="tl-icon" href={x.mapUrl || `https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lng}`} target="_blank" rel="noopener noreferrer" aria-label={`在 Google 地圖開啟 ${x.title}`}><Icon name="pin" size={16} /></a>
                  : null}
                <span className="tl-grip" onPointerDown={(e) => start(e, i)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
                  role="button" tabIndex={0} aria-label={`按住拖拉，調整 ${x.title} 的順序`}><Icon name="grip" size={18} /></span>
              </div>
            </article>
          </div>
        )
      })}
    </section>
  )
}

/* ---------- 新增 / 編輯一站 ---------- */
function ItemForm({ trip, item, dates, user, onClose }) {
  const isNew = !item.id
  const country = byCode((trip.countries || [])[0])
  const [f, setF] = useState({ date: dates[0], time: '', title: '', category: item?.id ? 'other' : 'sight', stay: '', address: '', note: '', mapUrl: '', lat: null, lng: null, placeName: '', ...item })
  const [t, setT] = useState({ mode: '', minutes: '', cost: '', currency: country?.currency || 'JPY', note: '', ...(item.transport || {}) })
  const [results, setResults] = useState(null)
  const [searching, setSearching] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [err, setErr] = useState('')
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  const tRef = useRef(null)
  useEffect(() => { if (item._focusTransport) tRef.current?.scrollIntoView({ block: 'center' }) }, [])

  const search = async () => {
    const q = (f.address || f.title).trim()
    if (!q) return setErr('先填名稱或地址，再找位置')
    setSearching(true); setErr('')
    try { setResults(await searchPlace(q, trip.countries || [])) } catch { setErr('搜尋失敗，請檢查網路') }
    setSearching(false)
  }
  const save = async () => {
    if (!f.title.trim()) return setErr('請填名稱')
    const { id, _focusTransport, transport, ...rest } = f
    const data = {
      ...rest, title: f.title.trim(), day: dates.indexOf(f.date) + 1, stay: f.stay ? Number(f.stay) : '',
      transport: t.mode ? { ...t, minutes: t.minutes ? Number(t.minutes) : '', cost: t.cost ? Number(t.cost) : '' } : null,
      updatedBy: user.email, updatedAt: serverTimestamp()
    }
    if (isNew) await addDoc(collection(db, 'trips', trip.id, 'items'), { ...data, order: Date.now() % 100000 })
    else await updateDoc(doc(db, 'trips', trip.id, 'items', item.id), data)
    onClose()
  }
  const remove = async () => { await deleteDoc(doc(db, 'trips', trip.id, 'items', item.id)); onClose() }

  return (
    <Sheet title={isNew ? '新增一站' : '編輯行程'} onClose={onClose}>
      <div className="row gap10">
        <label className="field flex1"><span>日期</span>
          <select value={f.date} onChange={(e) => set('date', e.target.value)}>{dates.map((d, i) => <option key={d} value={d}>Day {i + 1}・{fmtDate(d, true).slice(5)}</option>)}</select>
        </label>
        <label className="field w110"><span>時間</span><input type="time" value={f.time} onChange={(e) => set('time', e.target.value)} /></label>
      </div>
      <label className="field"><span>名稱</span><input value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="例如：名古屋城" /></label>
      <div className="field"><span>類別</span>
        <div className="chips">{CATEGORIES.map((c) => <button key={c.id} type="button" className={`chip ${f.category === c.id ? 'on' : ''}`} aria-pressed={f.category === c.id} onClick={() => set('category', c.id)}><Icon name={c.icon} size={14} /> {c.label}</button>)}</div>
      </div>
      <div className="row gap10">
        <label className="field flex1"><span>停留時間（分鐘）</span><input type="number" inputMode="numeric" value={f.stay} onChange={(e) => set('stay', e.target.value)} placeholder="60" /></label>
      </div>
      <label className="field"><span>地址（可不填）</span><input value={f.address} onChange={(e) => set('address', e.target.value)} /></label>
      <div className="field"><span>地圖位置</span>
        <div className="row gap8 center-y">
          <div className="flex1 small">{Number.isFinite(f.lat) ? <>已定位：{f.placeName || `${Number(f.lat).toFixed(4)}, ${Number(f.lng).toFixed(4)}`}</> : <span className="muted">還沒有位置，地圖上不會顯示</span>}</div>
          <button type="button" className="btn small" disabled={searching} onClick={search}><Icon name="search" size={15} />{searching ? '搜尋中…' : '找位置'}</button>
        </div>
        {results && (
          <div className="results">
            {results.length === 0 && <p className="small muted" style={{ margin: 0 }}>找不到，試試改名稱、加上城市，或填地址。</p>}
            {results.map((r, i) => (
              <button key={i} type="button" className="result" onClick={() => { setF((o) => ({ ...o, lat: r.lat, lng: r.lng, placeName: r.name })); setResults(null) }}>
                <b>{r.name}</b><span>{r.address}</span>
              </button>
            ))}
          </div>
        )}
        {Number.isFinite(f.lat) && <button type="button" className="btn small ghost" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} onClick={() => setF((o) => ({ ...o, lat: null, lng: null, placeName: '' }))}>清除位置</button>}
      </div>
      <label className="field"><span>Google 地圖連結（可不填）</span><input value={f.mapUrl || ''} onChange={(e) => set('mapUrl', e.target.value)} placeholder="https://maps.app.goo.gl/…" /></label>
      <label className="field"><span>備註</span><input value={f.note} onChange={(e) => set('note', e.target.value)} /></label>

      <fieldset className="box" ref={tRef}>
        <legend>怎麼到這一站（從上一站出發）</legend>
        <div className="chips">
          {MODES.map((m) => <button key={m.id} type="button" className={`chip ${t.mode === m.id ? 'on' : ''}`} aria-pressed={t.mode === m.id} onClick={() => setT({ ...t, mode: t.mode === m.id ? '' : m.id })}><Icon name={m.icon} size={14} /> {m.label}</button>)}
        </div>
        {t.mode && (
          <>
            <div className="row gap10">
              <label className="field flex1"><span>要多久（分鐘）</span><input type="number" inputMode="numeric" value={t.minutes} onChange={(e) => setT({ ...t, minutes: e.target.value })} /></label>
              <label className="field flex1"><span>車資（{t.currency}）</span><input type="number" inputMode="decimal" value={t.cost} onChange={(e) => setT({ ...t, cost: e.target.value })} /></label>
            </div>
            <label className="field"><span>班次或說明</span><input value={t.note} onChange={(e) => setT({ ...t, note: e.target.value })} placeholder="例如：JR 東海道線 12:05 發車，2 號月台" /></label>
          </>
        )}
      </fieldset>

      {err && <p className="error">{err}</p>}
      <button className="btn primary wide" onClick={save}>儲存</button>
      {!isNew && <button className="btn ghost danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={16} />刪除這一站</button>}
      {confirmDel && <Confirm title="刪除這一站？" danger okText="刪除" message={`「${f.title}」會被刪除，無法復原。`} onOk={remove} onCancel={() => setConfirmDel(false)} />}
    </Sheet>
  )
}

function DayTitleSheet({ trip, date, dayNo, dayDoc, onClose }) {
  const [title, setTitle] = useState(dayDoc?.title || '')
  const save = async () => {
    if (dayDoc) await updateDoc(doc(db, 'trips', trip.id, 'days', dayDoc.id), { title: title.trim() })
    else await setDoc(doc(collection(db, 'trips', trip.id, 'days')), { day: dayNo, date, title: title.trim() })
    onClose()
  }
  return (
    <Sheet title={`Day ${dayNo} 的標題`} onClose={onClose}>
      <label className="field"><span>{fmtDate(date, true)}</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：丸龜、金刀比羅宮" autoFocus /></label>
      <button className="btn primary wide" onClick={save}>儲存</button>
    </Sheet>
  )
}

/* ---------- 一次幫整天找位置 ---------- */
function AutoLocate({ trip, list, onClose }) {
  const [rows, setRows] = useState(list.map((x) => ({ item: x, status: 'wait', pick: null, ok: false })))
  const [done, setDone] = useState(false)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    let stop = false
    ;(async () => {
      for (let i = 0; i < list.length && !stop; i++) {
        let r = []
        try { r = await searchPlace(list[i].address || list[i].title, trip.countries || []) } catch { r = [] }
        if (stop) return
        setRows((old) => old.map((row, j) => (j === i ? { ...row, status: r.length ? 'found' : 'none', pick: r[0] || null, ok: !!r.length } : row)))
      }
      setDone(true)
    })()
    return () => { stop = true }
  }, [])
  const save = async () => {
    setSaving(true)
    const b = writeBatch(db)
    rows.filter((r) => r.ok && r.pick).forEach((r) => b.update(doc(db, 'trips', trip.id, 'items', r.item.id), { lat: r.pick.lat, lng: r.pick.lng, placeName: r.pick.name }))
    await b.commit()
    onClose()
  }
  const n = rows.filter((r) => r.ok).length
  return (
    <Sheet title="幫這天找位置" onClose={onClose}>
      <p className="small muted" style={{ margin: 0 }}>用名稱自動搜尋，結果不一定準。請看一下，取消勾選不對的；不對的之後可以在該站「找位置」手動選。</p>
      <ul className="locate-list">
        {rows.map((r, i) => (
          <li key={r.item.id}>
            <label className="row gap10" style={{ alignItems: 'flex-start' }}>
              <input type="checkbox" disabled={r.status !== 'found'} checked={r.ok} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, ok: e.target.checked } : x)))} />
              <span className="flex1">
                <b>{r.item.title}</b>
                <span className="small muted" style={{ display: 'block' }}>
                  {r.status === 'wait' ? '搜尋中…' : r.status === 'none' ? '找不到' : r.pick.address}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <button className="btn primary wide" disabled={!done || saving || n === 0} onClick={save}>{done ? `儲存勾選的 ${n} 站` : '搜尋中…'}</button>
    </Sheet>
  )
}
