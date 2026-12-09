import { useMemo, useState } from 'react'
import { collection, doc, addDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase.js'
import { byCode } from './countries.js'
import { Icon } from './icons.jsx'
import { Sheet, Confirm } from './ui.jsx'
import { useSub } from './home.jsx'
import { searchPlace } from './map.jsx'
import { fmtDate, addDays, daysBetween, money, compressImage } from './util.js'

const TYPES = [
  { id: 'sight', label: '景點', icon: 'camera' },
  { id: 'food', label: '美食', icon: 'food' },
  { id: 'shop', label: '逛街', icon: 'bag' },
  { id: 'transport', label: '交通', icon: 'train' },
  { id: 'fav', label: '收藏', icon: 'bookmark' },
  { id: 'howto', label: '指引', icon: 'list' }
]
const typeOf = (id) => TYPES.find((t) => t.id === id) || TYPES[0]

export function TripGuide({ trip, user }) {
  const guides = useSub(trip.id, 'guides')
  const [tab, setTab] = useState(() => sessionStorage.getItem(`guide_${trip.id}`) || 'sight')
  const [q, setQ] = useState('')
  const [tag, setTag] = useState('')
  const [editing, setEditing] = useState(null)
  const [adding, setAdding] = useState(null)
  const [viewing, setViewing] = useState(null)
  const pick = (t) => { setTab(t); setTag(''); try { sessionStorage.setItem(`guide_${trip.id}`, t) } catch { /* 忽略 */ } }

  const inTab = useMemo(() => (guides || []).filter((g) => (tab === 'fav' ? g.fav && g.type !== 'howto' : g.type === tab)), [guides, tab])
  const tags = useMemo(() => [...new Set(inTab.flatMap((g) => g.tags || []))], [inTab])
  const list = useMemo(() => {
    const k = q.trim().toLowerCase()
    return inTab
      .filter((g) => !tag || (g.tags || []).includes(tag))
      .filter((g) => !k || [g.name, g.area, g.address, g.note, ...(g.tags || [])].join(' ').toLowerCase().includes(k))
      .sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || (a.name || '').localeCompare(b.name || ''))
  }, [inTab, q, tag])

  const toggleFav = (g) => updateDoc(doc(db, 'trips', trip.id, 'guides', g.id), { fav: !g.fav })
  const newOne = () => setEditing({ type: tab === 'fav' ? 'sight' : tab })

  return (
    <>
      <header className="topbar" style={{ paddingBottom: 8 }}>
        <div>
          <a href={`#/trip/${trip.id}`} className="back"><Icon name="chevronLeft" size={18} />{trip.name}</a>
          <h1>旅行攻略</h1>
        </div>
        <button className="icon-btn dark" aria-label="新增" onClick={newOne}><Icon name="plus" /></button>
      </header>

      <nav className="type-tabs" aria-label="攻略分類">
        {TYPES.map((t) => (
          <button key={t.id} aria-current={tab === t.id ? 'true' : undefined} className={tab === t.id ? 'on' : ''} onClick={() => pick(t.id)}>
            <Icon name={t.icon} size={20} /><span>{t.label}</span>
          </button>
        ))}
      </nav>

      <main className="stack">
        <div className="searchbox">
          <Icon name="search" size={18} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜尋名稱、地區或標籤" aria-label="搜尋攻略" />
        </div>
        {tags.length > 0 && (
          <div className="chips scroll">
            <button className={`chip ${!tag ? 'on' : ''}`} onClick={() => setTag('')}>全部</button>
            {tags.map((t) => <button key={t} className={`chip ${tag === t ? 'on' : ''}`} aria-pressed={tag === t} onClick={() => setTag(tag === t ? '' : t)}>{t}</button>)}
          </div>
        )}

        {guides === null && <p className="small muted">讀取中…</p>}
        {guides && list.length === 0 && (
          <div className="card soon small">
            <p className="muted" style={{ margin: 0 }}>
              {q || tag ? '沒有符合的項目。' : tab === 'fav' ? '還沒有收藏。在卡片右上角按書籤就會出現在這裡。' : tab === 'howto' ? '還沒有指引。可以寫「入境怎麼走」「怎麼在售票機取票」這類一步一步的說明。' : `還沒有${typeOf(tab).label}。按右上角「+」新增。`}
            </p>
          </div>
        )}

        {tab === 'howto'
          ? list.map((g) => (
            <button key={g.id} className="card howto-card" onClick={() => setViewing(g)}>
              <div className="flex1" style={{ textAlign: 'left' }}>
                <div className="trip-name">{g.name}</div>
                <div className="small muted">{(g.steps || []).length} 個步驟{g.area ? `・${g.area}` : ''}</div>
              </div>
              <Icon name="chevronRight" size={18} />
            </button>
          ))
          : list.map((g) => <GuideCard key={g.id} g={g} trip={trip} onFav={() => toggleFav(g)} onEdit={() => setEditing(g)} onAdd={() => setAdding(g)} showType={tab === 'fav'} />)}
      </main>

      {editing && (editing.type === 'howto'
        ? <HowtoForm trip={trip} g={editing} user={user} onClose={() => setEditing(null)} />
        : <GuideForm trip={trip} g={editing} user={user} onClose={() => setEditing(null)} />)}
      {adding && <AddToPlan trip={trip} g={adding} user={user} onClose={() => setAdding(null)} />}
      {viewing && <HowtoView g={viewing} onEdit={() => { setEditing(viewing); setViewing(null) }} onClose={() => setViewing(null)} />}
    </>
  )
}

export function GuideCard({ g, trip, onFav, onEdit, onAdd, showType }) {
  const cur = g.priceCurrency || byCode((trip.countries || [])[0])?.currency || 'JPY'
  const mapHref = g.mapUrl || (Number.isFinite(g.lat) ? `https://www.google.com/maps/search/?api=1&query=${g.lat},${g.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${g.name} ${g.address || g.area || ''}`)}`)
  return (
    <article className="card guide-card">
      <div className="guide-head">
        {showType && <span className="tag">{typeOf(g.type).label}</span>}
        <h2 className="flex1">{g.name}</h2>
        <button className={`icon-btn plain ${g.fav ? 'faved' : ''}`} aria-label={g.fav ? '取消收藏' : '收藏'} aria-pressed={!!g.fav} onClick={onFav}><Icon name={g.fav ? 'bookmarkFill' : 'bookmark'} size={20} /></button>
      </div>
      <div className="guide-body">
        {g.photo && <img className="guide-photo" src={g.photo} alt={g.name} />}
        <dl className="guide-facts">
          <div><dt><Icon name="clock" size={15} />{g.type === 'food' || g.type === 'shop' ? '營業時間' : '開放時間'}</dt><dd>{g.open || g.close ? `${g.open || '?'} – ${g.close || '?'}` : '待確認'}</dd></div>
          <div><dt><Icon name="ticket" size={15} />{g.type === 'food' ? '每人價位' : g.type === 'transport' ? '費用' : '門票'}</dt><dd>{g.price ? money(g.price, cur) : g.free ? '免費' : '待確認'}</dd></div>
          <div><dt><Icon name="hourglass" size={15} />建議停留</dt><dd>{g.stay ? `${g.stay} 分鐘` : '—'}</dd></div>
        </dl>
      </div>
      {(g.area || (g.tags || []).length > 0) && (
        <div className="guide-tags">{g.area && <span className="tag"><Icon name="pin" size={11} /> {g.area}</span>}{(g.tags || []).map((t) => <span key={t} className="tag">{t}</span>)}</div>
      )}
      {g.note && <p className="small" style={{ margin: '8px 0 0', whiteSpace: 'pre-line' }}>{g.note}</p>}
      <div className="guide-actions">
        <a className="btn small" href={mapHref} target="_blank" rel="noopener noreferrer"><Icon name="pin" size={15} />地圖</a>
        {g.website ? <a className="btn small" href={g.website} target="_blank" rel="noopener noreferrer"><Icon name="globe" size={15} />官網</a> : null}
        <button className="btn small" onClick={onAdd}><Icon name="calendar" size={15} />加入行程</button>
        <button className="icon-btn plain" aria-label={`編輯 ${g.name}`} onClick={onEdit}><Icon name="edit" size={17} /></button>
      </div>
    </article>
  )
}

function GuideForm({ trip, g, user, onClose }) {
  const isNew = !g.id
  const cur = byCode((trip.countries || [])[0])?.currency || 'JPY'
  const [f, setF] = useState({ type: 'sight', name: '', photo: '', open: '', close: '', price: '', priceCurrency: cur, free: false, stay: '', area: '', address: '', website: '', mapUrl: '', lat: null, lng: null, placeName: '', tags: [], note: '', fav: false, ...g })
  const [tagText, setTagText] = useState((g.tags || []).join('、'))
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [err, setErr] = useState('')
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  const currencies = [...new Set(['TWD', ...(trip.countries || []).map((c) => byCode(c)?.currency).filter(Boolean), f.priceCurrency])]

  const pickPhoto = async (e) => { const file = e.target.files?.[0]; if (file) set('photo', await compressImage(file, 900, 0.72)) }
  const search = async () => {
    const qq = (f.address || f.name).trim()
    if (!qq) return setErr('先填名稱或地址')
    setBusy(true); setErr('')
    try { setResults(await searchPlace(qq, trip.countries || [])) } catch { setErr('搜尋失敗，請檢查網路') }
    setBusy(false)
  }
  const save = async () => {
    if (!f.name.trim()) return setErr('請填名稱')
    const { id, ...rest } = f
    const data = { ...rest, name: f.name.trim(), price: f.price === '' ? '' : Number(f.price), stay: f.stay ? Number(f.stay) : '', tags: tagText.split(/[、,，\s]+/).map((s) => s.trim()).filter(Boolean), updatedBy: user.email, updatedAt: serverTimestamp() }
    try {
      if (isNew) await addDoc(collection(db, 'trips', trip.id, 'guides'), { ...data, createdBy: user.email })
      else await updateDoc(doc(db, 'trips', trip.id, 'guides', g.id), data)
      onClose()
    } catch { setErr('儲存失敗。照片可能太大，換一張再試') }
  }
  const remove = async () => { await deleteDoc(doc(db, 'trips', trip.id, 'guides', g.id)); onClose() }

  return (
    <Sheet title={isNew ? '新增攻略' : '編輯攻略'} onClose={onClose}>
      <div className="seg wide">
        {TYPES.slice(0, 4).map((t) => <button key={t.id} type="button" className={f.type === t.id ? 'on' : ''} aria-pressed={f.type === t.id} onClick={() => set('type', t.id)}>{t.label}</button>)}
      </div>
      <label className="field"><span>名稱</span><input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="例如：名古屋城" /></label>
      <div className="field"><span>照片（可不放）</span>
        <div className="row gap10 center-y">
          {f.photo && <img src={f.photo} alt="照片預覽" className="cover-preview" />}
          <label className="btn small">{f.photo ? '換一張' : '選照片'}<input type="file" accept="image/*" hidden onChange={pickPhoto} /></label>
          {f.photo && <button type="button" className="btn small ghost" onClick={() => set('photo', '')}>移除</button>}
        </div>
      </div>
      <div className="row gap10">
        <label className="field flex1"><span>{f.type === 'food' || f.type === 'shop' ? '營業' : '開放'}時間・開始</span><input type="time" value={f.open} onChange={(e) => set('open', e.target.value)} /></label>
        <label className="field flex1"><span>結束</span><input type="time" value={f.close} onChange={(e) => set('close', e.target.value)} /></label>
      </div>
      <div className="row gap10">
        <label className="field flex1"><span>{f.type === 'food' ? '每人價位' : f.type === 'transport' ? '費用' : '門票'}</span><input type="number" inputMode="decimal" value={f.price} onChange={(e) => set('price', e.target.value)} disabled={f.free} /></label>
        <label className="field w110"><span>幣別</span><select value={f.priceCurrency} onChange={(e) => set('priceCurrency', e.target.value)}>{currencies.map((c) => <option key={c}>{c}</option>)}</select></label>
      </div>
      <label className="switch-label"><input type="checkbox" checked={!!f.free} onChange={(e) => setF((o) => ({ ...o, free: e.target.checked, price: e.target.checked ? '' : o.price }))} />免費</label>
      <label className="field"><span>建議停留（分鐘）</span><input type="number" inputMode="numeric" value={f.stay} onChange={(e) => set('stay', e.target.value)} placeholder="90" /></label>
      <div className="row gap10">
        <label className="field flex1"><span>地區</span><input value={f.area} onChange={(e) => set('area', e.target.value)} placeholder="名古屋市中區" /></label>
      </div>
      <label className="field"><span>地址</span><input value={f.address} onChange={(e) => set('address', e.target.value)} /></label>
      <div className="field"><span>地圖位置</span>
        <div className="row gap8 center-y">
          <div className="flex1 small">{Number.isFinite(f.lat) ? `已定位：${f.placeName || ''}` : <span className="muted">還沒有位置</span>}</div>
          <button type="button" className="btn small" disabled={busy} onClick={search}><Icon name="search" size={15} />{busy ? '搜尋中…' : '找位置'}</button>
        </div>
        {results && (
          <div className="results">
            {results.length === 0 && <p className="small muted" style={{ margin: 0 }}>找不到，試試改名稱或填地址。</p>}
            {results.map((r, i) => <button key={i} type="button" className="result" onClick={() => { setF((o) => ({ ...o, lat: r.lat, lng: r.lng, placeName: r.name, address: o.address || r.address })); setResults(null) }}><b>{r.name}</b><span>{r.address}</span></button>)}
          </div>
        )}
      </div>
      <label className="field"><span>官方網站</span><input type="url" inputMode="url" value={f.website} onChange={(e) => set('website', e.target.value)} placeholder="https://" /></label>
      <label className="field"><span>Google 地圖連結（可不填）</span><input value={f.mapUrl || ''} onChange={(e) => set('mapUrl', e.target.value)} placeholder="https://maps.app.goo.gl/…" /></label>
      <label className="field"><span>標籤（用頓號分開）</span><input value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="親子、雨天備案、必吃" /></label>
      <label className="field"><span>備註</span><textarea rows={3} value={f.note} onChange={(e) => set('note', e.target.value)} /></label>
      <p className="small muted" style={{ margin: 0 }}>開放時間和門票可能會變，出發前記得到官網確認。</p>
      {err && <p className="error">{err}</p>}
      <button className="btn primary wide" onClick={save}>儲存</button>
      {!isNew && <button className="btn ghost danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={16} />刪除</button>}
      {confirmDel && <Confirm title="刪除這筆攻略？" danger okText="刪除" message={`「${f.name}」會被刪除，已經加進行程的不會受影響。`} onOk={remove} onCancel={() => setConfirmDel(false)} />}
    </Sheet>
  )
}

function AddToPlan({ trip, g, user, onClose }) {
  const n = Math.max(1, daysBetween(trip.startDate, trip.endDate || trip.startDate) + 1)
  const dates = Array.from({ length: n }, (_, i) => addDays(trip.startDate, i))
  const [date, setDate] = useState(dates[0])
  const [time, setTime] = useState('')
  const [done, setDone] = useState(false)
  const catMap = { sight: 'sight', food: 'food', shop: 'shop', transport: 'transport' }
  const add = async () => {
    await addDoc(collection(db, 'trips', trip.id, 'items'), {
      date, day: dates.indexOf(date) + 1, time, title: g.name, category: catMap[g.type] || 'other', stay: g.stay || '',
      address: g.address || '', note: '', mapUrl: g.mapUrl || '', lat: Number.isFinite(g.lat) ? g.lat : null, lng: Number.isFinite(g.lng) ? g.lng : null,
      placeName: g.placeName || '', guideId: g.id, transport: null, order: Date.now() % 100000, updatedBy: user.email, updatedAt: serverTimestamp()
    })
    setDone(true)
  }
  return (
    <Sheet title="加入行程" onClose={onClose}>
      {done ? (
        <>
          <p style={{ margin: 0 }}>已把「{g.name}」加到 Day {dates.indexOf(date) + 1}（{fmtDate(date, true).slice(5)}）。</p>
          <div className="row gap10">
            <button className="btn flex1" onClick={onClose}>繼續看攻略</button>
            <a className="btn primary flex1" href={`#/trip/${trip.id}/plan`} onClick={() => { try { sessionStorage.setItem(`day_${trip.id}`, date) } catch { /* 忽略 */ } }}>去看行程</a>
          </div>
        </>
      ) : (
        <>
          <p className="small muted" style={{ margin: 0 }}>把「{g.name}」加到哪一天？</p>
          <div className="day-grid">
            {dates.map((d, i) => <button key={d} className={`chip ${d === date ? 'on' : ''}`} aria-pressed={d === date} onClick={() => setDate(d)}>Day {i + 1}・{fmtDate(d).slice(5)}</button>)}
          </div>
          <label className="field"><span>時間（可不填，之後再排）</span><input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
          <button className="btn primary wide" onClick={add}>加入 Day {dates.indexOf(date) + 1}</button>
        </>
      )}
    </Sheet>
  )
}

/* ---------- 操作指引 ---------- */
function HowtoView({ g, onEdit, onClose }) {
  const [zoom, setZoom] = useState(null)
  return (
    <Sheet title={g.name} onClose={onClose}>
      {g.area && <div className="small muted">{g.area}</div>}
      <ol className="steps">
        {(g.steps || []).map((s, i) => (
          <li key={i}>
            <span className="step-no">{String(i + 1).padStart(2, '0')}</span>
            <div className="flex1">
              {s.title && <b>{s.title}</b>}
              {s.text && <p>{s.text}</p>}
              {s.photo && <button className="step-photo" onClick={() => setZoom(s.photo)} aria-label="放大照片"><img src={s.photo} alt={`步驟 ${i + 1} 照片`} /></button>}
            </div>
          </li>
        ))}
      </ol>
      {g.note && <p className="small muted" style={{ whiteSpace: 'pre-line' }}>{g.note}</p>}
      <button className="btn wide" onClick={onEdit}><Icon name="edit" size={16} />編輯指引</button>
      {zoom && <div className="zoom" onClick={() => setZoom(null)} role="dialog" aria-label="照片"><img src={zoom} alt="放大的照片" /></div>}
    </Sheet>
  )
}

function HowtoForm({ trip, g, user, onClose }) {
  const isNew = !g.id
  const [f, setF] = useState({ type: 'howto', name: '', area: '', note: '', steps: [{ title: '', text: '', photo: '' }], ...g })
  const [confirmDel, setConfirmDel] = useState(false)
  const [err, setErr] = useState('')
  const setStep = (i, k, v) => setF((o) => ({ ...o, steps: o.steps.map((s, j) => (j === i ? { ...s, [k]: v } : s)) }))
  const move = (i, d) => setF((o) => { const a = [...o.steps]; const [x] = a.splice(i, 1); a.splice(i + d, 0, x); return { ...o, steps: a } })
  const size = JSON.stringify(f).length
  const save = async () => {
    if (!f.name.trim()) return setErr('請填標題')
    if (size > 900000) return setErr('照片太多或太大，請移除幾張再存')
    const { id, ...rest } = f
    const data = { ...rest, name: f.name.trim(), steps: f.steps.filter((s) => s.title || s.text || s.photo), updatedBy: user.email, updatedAt: serverTimestamp() }
    if (isNew) await addDoc(collection(db, 'trips', trip.id, 'guides'), data)
    else await updateDoc(doc(db, 'trips', trip.id, 'guides', g.id), data)
    onClose()
  }
  const remove = async () => { await deleteDoc(doc(db, 'trips', trip.id, 'guides', g.id)); onClose() }
  return (
    <Sheet title={isNew ? '新增指引' : '編輯指引'} onClose={onClose}>
      <label className="field"><span>標題</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="例如：在名古屋站取 JR 車票" /></label>
      <label className="field"><span>地點（可不填）</span><input value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} placeholder="JR 名古屋站" /></label>
      {f.steps.map((s, i) => (
        <fieldset className="box" key={i}>
          <legend>步驟 {i + 1}</legend>
          <input value={s.title} onChange={(e) => setStep(i, 'title', e.target.value)} placeholder="簡短標題，例如：選擇預約取票" aria-label={`步驟 ${i + 1} 標題`} />
          <textarea rows={3} value={s.text} onChange={(e) => setStep(i, 'text', e.target.value)} placeholder="說明" aria-label={`步驟 ${i + 1} 說明`} />
          <div className="row gap8 center-y">
            {s.photo && <img src={s.photo} alt="" className="cover-preview" />}
            <label className="btn small">{s.photo ? '換照片' : '加照片'}<input type="file" accept="image/*" hidden onChange={async (e) => { const file = e.target.files?.[0]; if (file) setStep(i, 'photo', await compressImage(file, 800, 0.65)) }} /></label>
            {s.photo && <button type="button" className="btn small ghost" onClick={() => setStep(i, 'photo', '')}>移除照片</button>}
            <span className="flex1" />
            <button type="button" className="icon-btn plain" aria-label="往上移" disabled={i === 0} onClick={() => move(i, -1)}><Icon name="chevronUp" size={18} /></button>
            <button type="button" className="icon-btn plain" aria-label="往下移" disabled={i === f.steps.length - 1} onClick={() => move(i, 1)}><Icon name="chevronDown" size={18} /></button>
            <button type="button" className="icon-btn plain" aria-label="刪除這個步驟" onClick={() => setF({ ...f, steps: f.steps.filter((_, j) => j !== i) })}><Icon name="trash" size={17} /></button>
          </div>
        </fieldset>
      ))}
      <button className="btn dashed" onClick={() => setF({ ...f, steps: [...f.steps, { title: '', text: '', photo: '' }] })}><Icon name="plus" size={16} />加一個步驟</button>
      <label className="field"><span>補充說明</span><textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      <p className="small muted" style={{ margin: 0 }}>容量：{Math.round(size / 1000)} KB／900 KB（照片越多越大）</p>
      {err && <p className="error">{err}</p>}
      <button className="btn primary wide" onClick={save}>儲存</button>
      {!isNew && <button className="btn ghost danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={16} />刪除這份指引</button>}
      {confirmDel && <Confirm title="刪除指引？" danger okText="刪除" message="刪除後無法復原。" onOk={remove} onCancel={() => setConfirmDel(false)} />}
    </Sheet>
  )
}
