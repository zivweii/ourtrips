import { useMemo, useState } from 'react'
import { collection, doc, addDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase.js'
import { Icon } from './icons.jsx'
import { Sheet, Confirm } from './ui.jsx'
import { useSub } from './home.jsx'
import { sortItems } from './plan.jsx'
import { fmtDate, compressImage, addDays, daysBetween } from './util.js'
import { AiHelper } from './ai.jsx'

export const BOOKING_TYPES = [
  { id: 'flight', label: '機票', icon: 'plane' },
  { id: 'stay', label: '住宿', icon: 'bed' },
  { id: 'train', label: '車票', icon: 'train' },
  { id: 'ticket', label: '門票', icon: 'ticket' },
  { id: 'restaurant', label: '餐廳', icon: 'food' },
  { id: 'car', label: '租車', icon: 'car' },
  { id: 'insurance', label: '保險', icon: 'shield' },
  { id: 'other', label: '其他', icon: 'doc' }
]
const typeOf = (id) => BOOKING_TYPES.find((t) => t.id === id) || BOOKING_TYPES[7]
const MAX_BYTES = 900000

/* ---------- 「更多」分頁 ---------- */
export function TripMore({ trip, user }) {
  return (
    <>
      <header className="topbar" style={{ paddingBottom: 8 }}>
        <div>
          <a href={`#/trip/${trip.id}`} className="back"><Icon name="chevronLeft" size={18} />{trip.name}</a>
          <h1>更多</h1>
        </div>
      </header>
      <main className="stack">
        <Bookings trip={trip} user={user} />
        <AiHelper trip={trip} user={user} />
        <section className="card soon small" style={{ padding: '20px' }}>
          <p className="muted" style={{ margin: 0 }}>匯出 PDF、旅程回顧、常用語會在階段 9 加在這裡。</p>
        </section>
      </main>
    </>
  )
}

function Bookings({ trip, user }) {
  const bookings = useSub(trip.id, 'bookings')
  const [type, setType] = useState('all')
  const [editing, setEditing] = useState(null)
  const [viewing, setViewing] = useState(null)
  const list = useMemo(() => (bookings || []).filter((b) => type === 'all' || b.type === type)
    .sort((a, b) => `${a.date || '9999'}${a.time || ''}`.localeCompare(`${b.date || '9999'}${b.time || ''}`)), [bookings, type])
  const used = [...new Set((bookings || []).map((b) => b.type))]
  return (
    <>
      <div className="row between center-y" style={{ padding: '0 4px' }}>
        <h2 style={{ fontSize: 20 }}>預約單</h2>
        <button className="btn small primary" onClick={() => setEditing({ type: type === 'all' ? 'stay' : type })}><Icon name="plus" size={16} />新增</button>
      </div>
      {used.length > 1 && (
        <div className="chips scroll">
          <button className={`chip ${type === 'all' ? 'on' : ''}`} onClick={() => setType('all')}>全部 {bookings.length}</button>
          {BOOKING_TYPES.filter((t) => used.includes(t.id)).map((t) => <button key={t.id} className={`chip ${type === t.id ? 'on' : ''}`} aria-pressed={type === t.id} onClick={() => setType(t.id)}>{t.label}</button>)}
        </div>
      )}
      {bookings === null && <p className="small muted">讀取中…</p>}
      {bookings && list.length === 0 && (
        <div className="card soon small"><p className="muted" style={{ margin: 0 }}>還沒有預約單。把訂房確認、車票、門票的截圖放進來，入境或取票時沒網路也拿得出來。</p></div>
      )}
      {list.map((b) => (
        <button key={b.id} className="card booking-card" onClick={() => setViewing(b)}>
          {b.photos?.[0] ? <img src={b.photos[0]} alt="" className="booking-thumb" /> : <span className="booking-thumb empty"><Icon name={typeOf(b.type).icon} size={22} /></span>}
          <span className="flex1 booking-main">
            <span className="small muted">{typeOf(b.type).label}{b.date ? `・${fmtDate(b.date, true).slice(5)}` : ''}{b.time ? ` ${b.time}` : ''}</span>
            <b>{b.title}</b>
            {b.bookingNo && <span className="small">編號 {b.bookingNo}</span>}
          </span>
          {(b.photos || []).length > 1 && <span className="tag">{b.photos.length} 張</span>}
          <Icon name="chevronRight" size={18} />
        </button>
      ))}
      {editing && <BookingForm trip={trip} b={editing} user={user} onClose={() => setEditing(null)} />}
      {viewing && <BookingView b={viewing} onEdit={() => { setEditing(viewing); setViewing(null) }} onClose={() => setViewing(null)} />}
    </>
  )
}

/* 給行程頁、首頁用：依綁定對象找預約單 */
export function useBookingLinks(tripId) {
  const bookings = useSub(tripId, 'bookings')
  return useMemo(() => {
    const m = new Map()
    ;(bookings || []).forEach((b) => { if (b.linkId) m.set(b.linkId, [...(m.get(b.linkId) || []), b]) })
    return m
  }, [bookings])
}

/* ---------- 看預約單（大圖） ---------- */
export function BookingView({ b, onEdit, onClose }) {
  const [zoom, setZoom] = useState(null)
  return (
    <Sheet title={b.title} onClose={onClose}>
      <div className="small muted">{typeOf(b.type).label}{b.date ? `・${fmtDate(b.date, true)}` : ''}{b.time ? ` ${b.time}` : ''}</div>
      {b.bookingNo && (
        <div className="booking-no">
          <span>訂單編號</span>
          <b>{b.bookingNo}</b>
        </div>
      )}
      {(b.photos || []).map((p, i) => (
        <button key={i} className="booking-photo" onClick={() => setZoom(p)} aria-label={`放大第 ${i + 1} 張截圖`}><img src={p} alt={`${b.title} 截圖 ${i + 1}`} /></button>
      ))}
      {b.driveUrl && <a className="btn wide" href={b.driveUrl} target="_blank" rel="noopener noreferrer"><Icon name="doc" size={16} />打開 Google 雲端原檔</a>}
      {b.note && <p className="small" style={{ margin: 0, whiteSpace: 'pre-line' }}>{b.note}</p>}
      {onEdit && <button className="btn ghost" onClick={onEdit}><Icon name="edit" size={16} />編輯</button>}
      {zoom && <div className="zoom" onClick={() => setZoom(null)} role="dialog" aria-label="截圖"><img src={zoom} alt="放大的截圖" style={{ touchAction: 'pinch-zoom' }} /></div>}
    </Sheet>
  )
}

/* ---------- 新增 / 編輯預約單 ---------- */
function BookingForm({ trip, b, user, onClose }) {
  const isNew = !b.id
  const items = useSub(trip.id, 'items')
  const stays = useSub(trip.id, 'stays')
  const [f, setF] = useState({ type: 'stay', title: '', date: '', time: '', bookingNo: '', photos: [], driveUrl: '', note: '', linkId: '', linkKind: '', ...b })
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [err, setErr] = useState('')
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  const size = JSON.stringify(f.photos || []).length

  const addPhotos = async (e) => {
    const files = [...(e.target.files || [])]
    e.target.value = ''
    if (!files.length) return
    setBusy(true); setErr('')
    const out = []
    for (const file of files) out.push(await compressImage(file, 1400, 0.72))
    setBusy(false)
    const next = [...(f.photos || []), ...out]
    if (JSON.stringify(next).length > MAX_BYTES) setErr('截圖太多或太大，一張預約單最多大約 3 張。其他可以放在 Google 雲端，貼連結。')
    set('photos', next)
  }

  const n = Math.max(1, daysBetween(trip.startDate, trip.endDate || trip.startDate) + 1)
  const dates = Array.from({ length: n }, (_, i) => addDays(trip.startDate, i))
  const itemOpts = sortItems((items || []).filter((x) => !f.date || x.date === f.date))
  const linkOpts = [
    ...(stays || []).map((s) => ({ id: s.id, kind: 'stay', label: `住宿：${s.name}${s.checkIn || s.date ? `（${fmtDate(s.checkIn || s.date).slice(5)}）` : ''}` })),
    ...itemOpts.map((x) => ({ id: x.id, kind: 'item', label: `行程：Day ${dates.indexOf(x.date) + 1} ${x.time || ''} ${x.title}` }))
  ]

  const save = async () => {
    if (!f.title.trim()) return setErr('請填名稱')
    if (size > MAX_BYTES) return setErr('截圖太大，請刪掉一兩張再存')
    if (f.driveUrl && !/^https?:\/\//.test(f.driveUrl.trim())) return setErr('雲端連結要以 https:// 開頭')
    const { id, ...rest } = f
    const link = linkOpts.find((o) => o.id === f.linkId)
    const data = { ...rest, title: f.title.trim(), driveUrl: f.driveUrl.trim(), linkKind: link ? link.kind : '', linkId: link ? link.id : '', updatedBy: user.email, updatedAt: serverTimestamp() }
    try {
      if (isNew) await addDoc(collection(db, 'trips', trip.id, 'bookings'), { ...data, createdBy: user.email })
      else await updateDoc(doc(db, 'trips', trip.id, 'bookings', b.id), data)
      onClose()
    } catch { setErr('儲存失敗，請檢查網路，或減少截圖再試') }
  }
  const remove = async () => { await deleteDoc(doc(db, 'trips', trip.id, 'bookings', b.id)); onClose() }

  return (
    <Sheet title={isNew ? '新增預約單' : '編輯預約單'} onClose={onClose}>
      <div className="field"><span>類型</span>
        <div className="chips">{BOOKING_TYPES.map((t) => <button key={t.id} type="button" className={`chip ${f.type === t.id ? 'on' : ''}`} aria-pressed={f.type === t.id} onClick={() => set('type', t.id)}><Icon name={t.icon} size={14} /> {t.label}</button>)}</div>
      </div>
      <label className="field"><span>名稱</span><input value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="例如：Hyper Inn 高松 訂房確認" /></label>
      <div className="row gap10">
        <label className="field flex1"><span>日期</span><input type="date" value={f.date} onChange={(e) => set('date', e.target.value)} /></label>
        <label className="field w110"><span>時間</span><input type="time" value={f.time} onChange={(e) => set('time', e.target.value)} /></label>
      </div>
      <label className="field"><span>訂單編號</span><input value={f.bookingNo} onChange={(e) => set('bookingNo', e.target.value)} placeholder="例如：1234567890" /></label>
      <div className="field"><span>截圖（會自動縮小）</span>
        <div className="photo-grid">
          {(f.photos || []).map((p, i) => (
            <div key={i} className="photo-cell">
              <img src={p} alt={`截圖 ${i + 1}`} />
              <button type="button" className="photo-del" aria-label={`移除第 ${i + 1} 張`} onClick={() => set('photos', f.photos.filter((_, j) => j !== i))}><Icon name="close" size={14} /></button>
            </div>
          ))}
          <label className="photo-cell add"><Icon name="plus" size={20} /><span>{busy ? '處理中…' : '加截圖'}</span><input type="file" accept="image/*" multiple hidden onChange={addPhotos} /></label>
        </div>
        <span className="small muted">容量 {Math.round(size / 1000)} KB／{MAX_BYTES / 1000} KB</span>
      </div>
      <label className="field"><span>Google 雲端原檔連結（可不填）</span><input type="url" inputMode="url" value={f.driveUrl} onChange={(e) => set('driveUrl', e.target.value)} placeholder="https://drive.google.com/…" /></label>
      <details className="small">
        <summary className="muted">怎麼拿到 Google 雲端連結？</summary>
        <ol style={{ margin: '4px 0 0', paddingLeft: 20 }}>
          <li>在 Google 雲端硬碟找到 PDF，按「⋮」→「分享」→「複製連結」。</li>
          <li>如果家人也要能打開：在「一般存取權」選「知道連結的使用者」。</li>
          <li>回到這裡貼上。</li>
        </ol>
      </details>
      <label className="field"><span>綁到行程或住宿（可不選）</span>
        <select value={f.linkId} onChange={(e) => set('linkId', e.target.value)}>
          <option value="">不綁定</option>
          {linkOpts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </label>
      {f.date && <span className="small muted" style={{ marginTop: -8 }}>只列出 {fmtDate(f.date).slice(5)} 的行程；改日期可以看其他天。</span>}
      <label className="field"><span>備註</span><textarea rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></label>
      {err && <p className="error">{err}</p>}
      <button className="btn primary wide" disabled={busy} onClick={save}>儲存</button>
      {!isNew && <button className="btn ghost danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={16} />刪除這張預約單</button>}
      {confirmDel && <Confirm title="刪除預約單？" danger okText="刪除" message={`「${f.title}」和截圖會被刪除。Google 雲端上的原檔不受影響。`} onOk={remove} onCancel={() => setConfirmDel(false)} />}
    </Sheet>
  )
}
