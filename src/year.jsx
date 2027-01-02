import { useEffect, useMemo, useState } from 'react'
import { collection, doc, addDoc, updateDoc, deleteDoc, setDoc, getDocs, onSnapshot, query, where, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase.js'
import { Icon } from './icons.jsx'
import { Sheet, Confirm } from './ui.jsx'
import { fmtRange, tripLength, daysBetween, addDays, todayStr, getRate, compressImage } from './util.js'
import { searchPlace, RouteMap } from './map.jsx'
import { useFamilyPeople, tripPeople } from './family.js'
import { byCode } from './countries.js'
import { readTripFiles, ACCEPT } from './fileimport.js'
import { useCount, DAILY_LIMIT } from './ai.jsx'
import { YearMovie } from './movie.jsx'

/* ================= 年度紀錄 ================= */

const COST_PARTS = [['transport', '交通'], ['stay', '住宿'], ['food', '吃'], ['fun', '玩'], ['shop', '購物']]
// 只接受 http 開頭的連結
const cleanUrl = (u) => { const v = (u || '').trim(); return /^https?:\/\//i.test(v) ? v : v ? `https://${v}` : '' }
const nt = (n) => `NT$${Math.round(Number(n) || 0).toLocaleString('en-US')}`
const go = (path) => { location.hash = path }

// 某一年的年度紀錄（依出發日歸年）
function useYearLog(year) {
  const [list, setList] = useState(null)
  useEffect(() => {
    setList(null)
    const q = query(collection(db, 'yearlog'), where('startDate', '>=', `${year}-01-01`), where('startDate', '<=', `${year}-12-31`))
    return onSnapshot(q, (s) => setList(s.docs.map((d) => ({ id: d.id, ...d.data() }))), () => setList([]))
  }, [year])
  return list
}

/* ---------- 出國旅程：從「我們的旅行」自動帶入 ---------- */
// 整理一趟出國旅程的摘要：日期、國家、住宿、每天標題、花費（換成台幣）
async function summarizeTrip(t, fam) {
  const sub = (name) => getDocs(collection(db, 'trips', t.id, name)).then((q) => q.docs.map((d) => d.data())).catch(() => [])
  const [days, stays, items, exps, extra] = await Promise.all([sub('days'), sub('stays'), sub('items'), sub('expenses'), sub('extraCosts')])
  const base = byCode((t.countries || [])[0])?.currency || 'TWD'
  const cache = {}
  const rate = async (c) => {
    c = (c || base).toUpperCase()
    if (c === 'TWD') return 1
    if (t.rates?.[c]) return t.rates[c]
    if (!(c in cache)) cache[c] = await getRate(c, 'TWD').catch(() => null)
    return cache[c]
  }
  let cost = 0
  for (const e of exps) cost += (Number(e.amount) || 0) * ((await rate(e.currency)) || 0)
  if (t.includeExtra !== false) for (const e of extra) cost += (Number(e.amount) || 0) * ((await rate(e.currency || 'TWD')) || 0)
  const n = t.startDate ? Math.min(daysBetween(t.startDate, t.endDate || t.startDate) + 1, 60) : 0
  const plan = Array.from({ length: n }, (_, i) => {
    const d = addDays(t.startDate, i)
    const title = days.find((x) => x.date === d)?.title
    if (title) return title
    return items.filter((x) => x.date === d && x.title).slice(0, 4).map((x) => x.title).join('、')
  })
  // 地圖上的點：有位置的住宿；沒有的話每天取一個有位置的行程；再沒有就用國家中心
  let places = stays.filter((x) => Number.isFinite(x.lat)).map((x) => ({ name: x.name, lat: x.lat, lng: x.lng }))
  if (!places.length) {
    for (let i = 0; i < n; i++) {
      const it = items.find((x) => x.date === addDays(t.startDate, i) && Number.isFinite(x.lat))
      if (it) places.push({ name: it.title, lat: it.lat, lng: it.lng })
    }
  }
  const countries = (t.countries || []).map(byCode).filter(Boolean)
  if (!places.length) places = countries.map((c) => ({ name: c.name, lat: c.center[0], lng: c.center[1] }))
  return {
    id: `trip_${t.id}`, tripId: t.id, fromTrip: true, title: t.name, startDate: t.startDate, endDate: t.endDate || t.startDate,
    scope: 'overseas', countries: countries.map((c) => c.name), places, people: tripPeople(t, fam),
    stays: [...new Set(stays.map((x) => x.name).filter(Boolean))].map((name) => ({ name, url: '' })),
    plan, cost: Math.round(cost) || null, cover: t.cover || ''
  }
}

function useOverseas(year, fam) {
  const [list, setList] = useState(null)
  useEffect(() => {
    setList(null)
    let alive = true
    const q = query(collection(db, 'trips'), where('startDate', '>=', `${year}-01-01`), where('startDate', '<=', `${year}-12-31`))
    const off = onSnapshot(q, async (s) => {
      const out = await Promise.all(s.docs.map((d) => summarizeTrip({ id: d.id, ...d.data() }, fam)))
      if (alive) setList(out)
    }, () => alive && setList([]))
    return () => { alive = false; off() }
  }, [year, fam.join('|')])
  return list
}

// 出國旅程在年度紀錄的補充（心得、隱藏、照片），存在 yearlog/trip_<旅程id>
function useOverlays() {
  const [map, setMap] = useState({})
  useEffect(() => onSnapshot(query(collection(db, 'yearlog'), where('fromTrip', '==', true)),
    (s) => setMap(Object.fromEntries(s.docs.map((d) => [d.id, d.data()]))), () => {}), [])
  return map
}

// 一年的所有紀錄：自己記的 + 出國旅程（加上補充），新到舊
function useYearEntries(y) {
  const fam = useFamilyPeople()
  const own = useYearLog(y)
  const trips = useOverseas(y, fam)
  const overlays = useOverlays()
  const list = own && trips ? [...own.filter((x) => !x.fromTrip), ...trips.map((t) => ({ ...t, ...pick(overlays[t.id]) }))] : null
  const all = useMemo(() => (list || []).slice().sort((a, b) => (b.startDate || '').localeCompare(a.startDate || '')), [own, trips, overlays])
  return { loading: list === null, all, sorted: all.filter((x) => !x.hidden), hidden: all.filter((x) => x.hidden) }
}
const daysOf = (x) => (x.startDate ? daysBetween(x.startDate, x.endDate || x.startDate) + 1 : 0)

export function YearPage({ user, year }) {
  const y = Number(year) || Number(todayStr().slice(0, 4))
  const { loading, all, sorted, hidden } = useYearEntries(y)
  const list = loading ? null : all
  const [editing, setEditing] = useState(null)
  const [viewing, setViewing] = useState(null)
  const [showHidden, setShowHidden] = useState(false)
  const total = sorted.reduce((s, x) => s + (Number(x.cost) || 0), 0)
  const days = sorted.reduce((s, x) => s + daysOf(x), 0)
  const current = viewing && all.find((x) => x.id === viewing)

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <div className="eyebrow">全家的出遊紀錄</div>
          <h1>年度紀錄</h1>
        </div>
        <div className="row gap8">
          <button className="icon-btn" aria-label="設定" onClick={() => go('/settings')}><Icon name="gear" /></button>
          <button className="icon-btn dark" aria-label="新增一趟" onClick={() => setEditing({ startDate: y === Number(todayStr().slice(0, 4)) ? todayStr() : `${y}-01-01` })}><Icon name="plus" /></button>
        </div>
      </header>
      <HomeSwitch active="year" />

      <div className="year-switch">
        <button className="icon-btn plain" aria-label={`${y - 1} 年`} onClick={() => go(`/year/${y - 1}`)}><Icon name="chevronLeft" /></button>
        <div className="year-num">{y}</div>
        <button className="icon-btn plain" aria-label={`${y + 1} 年`} onClick={() => go(`/year/${y + 1}`)}><Icon name="chevronRight" /></button>
      </div>

      {list === null && <p className="small muted center-text">讀取中…</p>}
      {list && sorted.length === 0 && (
        <div className="empty">
          <p>{y} 年還沒有紀錄。</p>
          <button className="btn primary" onClick={() => setEditing({ startDate: `${y}-01-01` })}><Icon name="plus" size={16} />新增一趟</button>
        </div>
      )}
      {sorted.length > 0 && (
        <div className="stat-row year-stats">
          <div><b>{sorted.length}</b><span>趟</span></div>
          <div><b>{days}</b><span>天</span></div>
          <div><b>{nt(total)}</b><span>大約花費</span></div>
        </div>
      )}
      {sorted.length > 0 && <a className="btn primary review-btn top" href={`#/year/${y}/review`}><Icon name="chart" size={16} />{y} 整年回顧</a>}

      <main className="stack gap10">
        {sorted.map((x) => <YearCard key={x.id} x={x} onOpen={() => setViewing(x.id)} />)}
        {hidden.length > 0 && (
          <button className="link-btn small center-text" onClick={() => setShowHidden(!showHidden)}>{showHidden ? '收起' : `已隱藏 ${hidden.length} 趟出國旅程`}</button>
        )}
        {showHidden && hidden.map((x) => <YearCard key={x.id} x={x} onOpen={() => setViewing(x.id)} />)}
      </main>

      {current && <YearView x={current} user={user} onClose={() => setViewing(null)} onEdit={() => { setEditing(current); setViewing(null) }} />}
      {editing && <YearForm x={editing} user={user} onClose={() => setEditing(null)} onSaved={(id) => { setEditing(null); setViewing(id) }} />}
    </div>
  )
}

// 首頁上方的切換：出國旅程｜年度紀錄
export function HomeSwitch({ active }) {
  return (
    <div className="seg wide home-switch" role="tablist">
      <button role="tab" aria-selected={active === 'trips'} className={active === 'trips' ? 'on' : ''} onClick={() => go('/')}>出國旅程</button>
      <button role="tab" aria-selected={active === 'year'} className={active === 'year' ? 'on' : ''} onClick={() => go('/year')}>年度紀錄</button>
    </div>
  )
}

// 補充資料只取這幾個欄位，不會蓋掉旅程本身的資料
const pick = (o) => (o ? { note: o.note || '', hidden: !!o.hidden, albumUrl: o.albumUrl || '', photoCount: o.photoCount || 0, ...(o.cover ? { cover: o.cover } : {}) } : {})
function placeNames(x) { return x.fromTrip ? (x.countries || []).join('・') : (x.places || []).map((p) => p.name).join('・') }

function YearCard({ x, onOpen }) {
  return (
    <button className="card trip-card year-card" onClick={onOpen}>
      {x.cover ? <img className="trip-cover" src={x.cover} alt="" /> : <div className="trip-cover placeholder"><Icon name="pin" size={22} /></div>}
      <div className="trip-card-body">
        <div className="eyebrow">{x.fromTrip && <span className="tag strong">出國</span>}{x.fromTrip ? '' : x.scope === 'overseas' ? '國外' : '國內'}{placeNames(x) ? `${x.fromTrip ? '' : '・'}${placeNames(x)}` : ''}</div>
        <div className="trip-name">{x.title}</div>
        <div className="small muted">{fmtRange(x.startDate, x.endDate || x.startDate)}　{tripLength(x.startDate, x.endDate || x.startDate)}</div>
      </div>
      {Number(x.cost) > 0 && <div className="small year-cost">{nt(x.cost)}</div>}
    </button>
  )
}

/* ---------- 看一趟 ---------- */
function YearView({ x, user, onClose, onEdit }) {
  const n = x.startDate ? daysBetween(x.startDate, x.endDate || x.startDate) + 1 : 0
  const parts = COST_PARTS.filter(([k]) => Number(x.costParts?.[k]) > 0)
  const setHidden = (v) => setDoc(doc(db, 'yearlog', x.id), { fromTrip: true, tripId: x.tripId, hidden: v, updatedBy: user.email }, { merge: true })
  return (
    <Sheet title={x.title} onClose={onClose}>
      <div className="small muted">{x.scope === 'overseas' ? '國外' : '國內'}・{fmtRange(x.startDate, x.endDate || x.startDate)}　{tripLength(x.startDate, x.endDate || x.startDate)}</div>
      {x.fromTrip && <p className="small muted" style={{ margin: 0 }}>這趟是從「出國旅程」自動帶入的，日期、住宿、花費要到那趟旅程修改。</p>}
      {x.fromTrip && x.countries?.length > 0 && <div className="field"><span>國家</span><div>{x.countries.join('、')}</div></div>}
      {!x.fromTrip && x.places?.length > 0 && <div className="field"><span>地點</span><div className="chips">{x.places.map((p) => <span key={p.name} className="chip static"><Icon name="pin" size={14} /> {p.name}</span>)}</div></div>}
      {x.people?.length > 0 && <div className="field"><span>誰去</span><div>{x.people.join('、')}</div></div>}
      {(x.plan || []).some(Boolean) && (
        <div className="field"><span>行程</span>
          <ol className="year-plan">{(x.plan || []).slice(0, n || undefined).map((p, i) => p ? <li key={i}><b>第 {i + 1} 天</b>　{p}</li> : null)}</ol>
        </div>
      )}
      {x.stays?.length > 0 && (
        <div className="field"><span>住宿</span>
          {x.stays.map((s, i) => <div key={i}>{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.name || s.url}</a> : s.name}</div>)}
        </div>
      )}
      {Number(x.cost) > 0 && (
        <div className="field"><span>大約花費</span><div><b>{nt(x.cost)}</b>{parts.length > 0 && <span className="small muted">　{parts.map(([k, l]) => `${l} ${nt(x.costParts[k])}`).join('・')}</span>}</div></div>
      )}
      {x.note && <div className="field"><span>一句話心得</span><div>{x.note}</div></div>}
      <PhotoStrip x={x} user={user} />
      {x.albumUrl && <a className="btn" href={x.albumUrl} target="_blank" rel="noopener noreferrer"><Icon name="camera" size={16} />看完整相簿</a>}
      {x.fromTrip ? (
        <>
          <a className="btn primary" href={`#/trip/${x.tripId}`}><Icon name="calendar" size={16} />打開完整行程</a>
          <button className="btn" onClick={onEdit}><Icon name="edit" size={16} />寫心得、放相簿連結</button>
          <button className="btn danger-text" onClick={() => { setHidden(!x.hidden); onClose() }}>{x.hidden ? '放回年度紀錄' : '不要放在年度紀錄（隱藏）'}</button>
        </>
      ) : <button className="btn" onClick={onEdit}><Icon name="edit" size={16} />修改</button>}
    </Sheet>
  )
}

/* ---------- 新增／修改一趟 ---------- */
function YearForm({ x, user, onClose, onSaved }) {
  const fam = useFamilyPeople()
  const isNew = !x.id
  const [f, setF] = useState(() => ({
    title: x.title || '', startDate: x.startDate || todayStr(), endDate: x.endDate || x.startDate || todayStr(),
    scope: x.scope || 'domestic', people: x.people || null, places: x.places || [], plan: x.plan || [],
    stays: x.stays?.length ? x.stays : [{ name: '', url: '' }], cost: x.cost ?? '', costParts: x.costParts || {}, note: x.note || '', albumUrl: x.albumUrl || ''
  }))
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  const people = f.people || fam
  const [place, setPlace] = useState('')
  const [finding, setFinding] = useState(false)
  const [placeErr, setPlaceErr] = useState('')
  const [showParts, setShowParts] = useState(Object.values(f.costParts || {}).some((v) => Number(v) > 0))
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const n = f.startDate && f.endDate && f.endDate >= f.startDate ? Math.min(daysBetween(f.startDate, f.endDate) + 1, 31) : 1
  const [stage, setStage] = useState('')
  const [fileMsg, setFileMsg] = useState('')
  const counter = useCount()
  // 從檔案帶入：行程表、訂房確認信截圖…，自動填好日期、行程、住宿、花費
  const fromFile = async (e) => {
    const files = [...(e.target.files || [])]
    e.target.value = ''
    if (!files.length) return
    if (counter.get() >= DAILY_LIMIT) return setFileMsg('今天的 AI 次數用完了，明天再試，或直接手動填寫。')
    setFileMsg(''); setStage('讀取中…')
    try {
      const p = await readTripFiles(files, setStage)
      if (p.usedAI) counter.bump()
      const start = p.startDate || f.startDate, end = p.endDate || p.startDate || f.endDate
      const len = Math.min(daysBetween(start, end) + 1, 31)
      const plan = Array.from({ length: len }, (_, i) => {
        const d = addDays(start, i)
        return (p.days || []).find((x) => x.date === d)?.title || (p.items || []).filter((x) => x.date === d).slice(0, 4).map((x) => x.title).join('、')
      })
      const abroad = (p.countries || []).some((c) => c !== 'TW')
      // 花費換成台幣：外幣用今天的匯率；沒寫幣別的，國外用當地貨幣、國內當台幣；出發前的機票保險也算進去
      const local = abroad ? byCode(p.countries.find((c) => c !== 'TW'))?.currency || 'TWD' : 'TWD'
      const rates = {}
      let twd = 0
      for (const x of [...(p.expenses || []), ...(p.extraCosts || [])]) {
        const c = (x.currency || local).toUpperCase()
        if (c !== 'TWD' && !(c in rates)) rates[c] = await getRate(c, 'TWD').catch(() => null)
        twd += (Number(x.amount) || 0) * (c === 'TWD' ? 1 : rates[c] || 0)
      }
      twd = Math.round(twd)
      setF((o) => ({
        ...o, title: o.title || p.name || '', startDate: start, endDate: end, scope: abroad ? 'overseas' : o.scope,
        plan: plan.map((v, i) => o.plan[i] || v),
        stays: [...o.stays.filter((s) => s.name || s.url), ...(p.stays || []).filter((s) => !o.stays.some((x) => x.name === s.name)).map((s) => ({ name: s.name, url: '' }))].concat(o.stays.some((s) => s.name || s.url) || p.stays?.length ? [] : [{ name: '', url: '' }]),
        cost: o.cost === '' && twd ? twd : o.cost
      }))
      setFileMsg(`已帶入：${p.name ? `名稱、` : ''}日期、行程 ${plan.filter(Boolean).length} 天、住宿 ${(p.stays || []).length} 間${twd ? `、花費約 ${nt(twd)}（外幣用今天的匯率換算）` : ''}。地點請自己加，存檔前可以再修改。`)
    } catch (err) { setFileMsg(err?.message?.includes('次數') ? err.message : '沒有讀到內容，請換一個檔案，或直接手動填寫。') }
    setStage('')
  }
  const saveNote = async () => {
    setSaving(true)
    try {
      await setDoc(doc(db, 'yearlog', x.id), { fromTrip: true, tripId: x.tripId, note: f.note.trim(), albumUrl: cleanUrl(f.albumUrl), updatedBy: user.email, updatedAt: serverTimestamp() }, { merge: true })
      onSaved(x.id)
    } catch { setErr('儲存沒有成功，請檢查網路後再試一次'); setSaving(false) }
  }
  if (x.fromTrip) return (
    <Sheet title={x.title} onClose={onClose}>
      <p className="small muted" style={{ margin: 0 }}>日期、地點、住宿、花費會從「出國旅程」自動帶入，要修改請到那趟旅程。這裡的心得和相簿連結只會存在年度紀錄。</p>
      <label className="field"><span>一句話心得</span><input value={f.note} onChange={(e) => set('note', e.target.value)} placeholder="例如：第一次看到雪，大家都好開心" /></label>
      <label className="field"><span>Google 相簿連結（可不填）</span><input value={f.albumUrl} onChange={(e) => set('albumUrl', e.target.value)} placeholder="在 Google 相簿按「分享」→「建立連結」，貼在這裡" inputMode="url" /></label>
      {err && <p className="error">{err}</p>}
      <button className="btn primary" disabled={saving} onClick={saveNote}>{saving ? '儲存中…' : '儲存'}</button>
    </Sheet>
  )

  const addPlace = async () => {
    const q = place.trim()
    if (!q || f.places.some((p) => p.name === q)) return setPlace('')
    setFinding(true); setPlaceErr('')
    let hit = null
    try { hit = (await searchPlace(q, f.scope === 'domestic' ? ['tw'] : []))[0] } catch { /* 沒網路也先記名字 */ }
    setFinding(false)
    set('places', [...f.places, hit ? { name: q, lat: hit.lat, lng: hit.lng } : { name: q }])
    if (!hit) setPlaceErr(`找不到「${q}」在地圖上的位置，名字先記下來了，只是不會出現在地圖上。`)
    setPlace('')
  }
  const togglePerson = (p) => {
    const cur = people
    set('people', cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p])
  }
  const setPlan = (i, v) => { const a = [...f.plan]; while (a.length < n) a.push(''); a[i] = v; set('plan', a) }
  const setStay = (i, k, v) => set('stays', f.stays.map((s, j) => (j === i ? { ...s, [k]: v } : s)))
  const setPart = (k, v) => setF((o) => {
    const cp = { ...o.costParts, [k]: v }
    const sum = COST_PARTS.reduce((s, [kk]) => s + (Number(cp[kk]) || 0), 0)
    return { ...o, costParts: cp, cost: sum > 0 ? sum : o.cost }
  })

  const save = async () => {
    if (!f.title.trim()) return setErr('請填名稱')
    if (!f.startDate) return setErr('請選日期')
    setSaving(true); setErr('')
    const data = {
      title: f.title.trim(), startDate: f.startDate, endDate: f.endDate < f.startDate ? f.startDate : f.endDate,
      scope: f.scope, people: f.people && !(f.people.length === fam.length && fam.every((p) => f.people.includes(p))) ? f.people : null,
      places: f.places, plan: f.plan.slice(0, n).map((s) => s.trim()),
      stays: f.stays.filter((s) => s.name.trim() || s.url.trim()).map((s) => ({ name: s.name.trim(), url: s.url.trim() })),
      cost: f.cost === '' ? null : Number(f.cost) || 0,
      costParts: Object.fromEntries(COST_PARTS.map(([k]) => [k, Number(f.costParts[k]) || 0]).filter(([, v]) => v > 0)),
      note: f.note.trim(), albumUrl: cleanUrl(f.albumUrl), updatedBy: user.email, updatedAt: serverTimestamp()
    }
    try {
      if (isNew) {
        const ref = await addDoc(collection(db, 'yearlog'), { ...data, createdBy: user.email, createdAt: serverTimestamp() })
        onSaved(ref.id)
      } else {
        await updateDoc(doc(db, 'yearlog', x.id), data)
        onSaved(x.id)
      }
    } catch { setErr('儲存沒有成功，請檢查網路後再試一次'); setSaving(false) }
  }
  const remove = async () => {
    const ps = await getDocs(collection(db, 'yearlog', x.id, 'photos')).catch(() => null)
    if (ps) await Promise.all(ps.docs.map((d) => deleteDoc(d.ref)))
    await deleteDoc(doc(db, 'yearlog', x.id)); onClose()
  }

  return (
    <Sheet title={isNew ? '新增一趟' : '修改'} onClose={onClose}>
      <div className="from-file">
        <label className={`btn ${stage ? 'disabled' : ''}`}>
          <Icon name="doc" size={16} />{stage || '從檔案帶入（行程表、訂房確認、截圖…）'}
          <input type="file" accept={ACCEPT} multiple hidden disabled={!!stage} onChange={fromFile} />
        </label>
        {fileMsg && <p className="small muted" style={{ margin: '6px 0 0' }}>{fileMsg}</p>}
      </div>
      <label className="field"><span>名稱</span><input value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="例如：花蓮三天兩夜" /></label>
      <div className="row gap10">
        <label className="field flex1"><span>出發日</span><input type="date" value={f.startDate} onChange={(e) => { const v = e.target.value; setF((o) => ({ ...o, startDate: v, endDate: !o.endDate || o.endDate < v ? v : o.endDate })) }} /></label>
        <label className="field flex1"><span>回程日</span><input type="date" value={f.endDate} min={f.startDate} onChange={(e) => set('endDate', e.target.value)} /></label>
      </div>
      <div className="field"><span>國內或國外</span>
        <div className="seg">
          <button type="button" className={f.scope === 'domestic' ? 'on' : ''} onClick={() => set('scope', 'domestic')}>國內</button>
          <button type="button" className={f.scope === 'overseas' ? 'on' : ''} onClick={() => set('scope', 'overseas')}>國外</button>
        </div>
      </div>
      <div className="field"><span>地點（縣市或景點，可以加好幾個）</span>
        {f.places.length > 0 && <div className="chips">{f.places.map((p) => (
          <span key={p.name} className="chip on removable">{p.name}{p.lat == null && ' ⚠'}<button aria-label={`移除 ${p.name}`} onClick={() => set('places', f.places.filter((q) => q !== p))}><Icon name="close" size={14} /></button></span>
        ))}</div>}
        <div className="row gap8">
          <input className="flex1" value={place} onChange={(e) => setPlace(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); addPlace() } }} placeholder="例如：花蓮市、太魯閣" aria-label="新增地點" />
          <button type="button" className="btn" disabled={finding} onClick={addPlace}>{finding ? '找…' : '加入'}</button>
        </div>
        {placeErr && <span className="small muted">{placeErr}</span>}
      </div>
      {fam.length > 0 && (
        <div className="field"><span>誰去</span>
          <div className="chips">{fam.map((p) => <button type="button" key={p} className={`chip ${people.includes(p) ? 'on' : ''}`} aria-pressed={people.includes(p)} onClick={() => togglePerson(p)}>{p}</button>)}</div>
        </div>
      )}
      <div className="field"><span>行程（每天一行，簡單寫去了哪裡）</span>
        {Array.from({ length: n }, (_, i) => (
          <input key={i} value={f.plan[i] || ''} onChange={(e) => setPlan(i, e.target.value)} placeholder={`第 ${i + 1} 天（${addDays(f.startDate, i).slice(5).replace('-', '/')}）`} aria-label={`第 ${i + 1} 天行程`} />
        ))}
      </div>
      <div className="field"><span>住宿</span>
        {f.stays.map((s, i) => (
          <div key={i} className="stack gap6 stay-row">
            <div className="row gap8">
              <input className="flex1" value={s.name} onChange={(e) => setStay(i, 'name', e.target.value)} placeholder="住宿名稱" aria-label={`第 ${i + 1} 間住宿名稱`} />
              {f.stays.length > 1 && <button type="button" className="icon-btn plain" aria-label="移除這間住宿" onClick={() => set('stays', f.stays.filter((_, j) => j !== i))}><Icon name="close" size={16} /></button>}
            </div>
            <input value={s.url} onChange={(e) => setStay(i, 'url', e.target.value)} placeholder="訂房連結（可不填）" aria-label={`第 ${i + 1} 間住宿連結`} inputMode="url" />
          </div>
        ))}
        <button type="button" className="btn small" onClick={() => set('stays', [...f.stays, { name: '', url: '' }])}><Icon name="plus" size={14} />再加一間</button>
      </div>
      <div className="field"><span>大約花費（台幣）</span>
        <input type="number" inputMode="numeric" value={f.cost} onChange={(e) => set('cost', e.target.value)} placeholder="例如：18000" />
        {!showParts
          ? <button type="button" className="link-btn small" onClick={() => setShowParts(true)}>想分細一點？分成交通、住宿、吃、玩、購物</button>
          : <div className="cost-parts">{COST_PARTS.map(([k, l]) => (
            <label key={k} className="field"><span>{l}</span><input type="number" inputMode="numeric" value={f.costParts[k] ?? ''} onChange={(e) => setPart(k, e.target.value)} /></label>
          ))}<span className="small muted">有填分類的話，總額會自動加總。</span></div>}
      </div>
      <label className="field"><span>一句話心得（可不填）</span><input value={f.note} onChange={(e) => set('note', e.target.value)} placeholder="例如：太魯閣步道超美，下次還要去" /></label>
      <label className="field"><span>Google 相簿連結（可不填）</span><input value={f.albumUrl} onChange={(e) => set('albumUrl', e.target.value)} placeholder="在 Google 相簿按「分享」→「建立連結」，貼在這裡" inputMode="url" /></label>
      {isNew && <p className="small muted" style={{ margin: 0 }}>照片在儲存之後，打開這一趟就可以加。</p>}
      {err && <p className="error">{err}</p>}
      <button className="btn primary" disabled={saving} onClick={save}>{saving ? '儲存中…' : '儲存'}</button>
      {!isNew && <button className="btn danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={16} />刪除這一趟</button>}
      {confirmDel && <Confirm title="刪除這一趟？" message={`「${x.title}」的紀錄和照片都會被刪除，刪除後無法復原。`} okText="刪除" danger onOk={remove} onCancel={() => setConfirmDel(false)} />}
    </Sheet>
  )
}

/* ---------- 照片：每趟最多 6 張，自動縮小；第一張是封面 ---------- */
const MAX_PHOTOS = 6
function usePhotos(id) {
  const [list, setList] = useState(null)
  useEffect(() => onSnapshot(collection(db, 'yearlog', id, 'photos'),
    (s) => setList(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))),
    () => setList([])), [id])
  return list
}
// 卡片用的小封面（另外存一份很小的，列表才會快）
const thumb = (dataUrl) => new Promise((resolve) => {
  const img = new Image()
  img.onload = () => {
    const s = Math.min(1, 240 / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.round(img.width * s); c.height = Math.round(img.height * s)
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    resolve(c.toDataURL('image/jpeg', 0.7))
  }
  img.onerror = () => resolve('')
  img.src = dataUrl
})

function PhotoStrip({ x, user }) {
  const photos = usePhotos(x.id)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [open, setOpen] = useState(-1)
  const [del, setDel] = useState(null)
  const parent = doc(db, 'yearlog', x.id)
  const base = x.fromTrip ? { fromTrip: true, tripId: x.tripId } : {}
  // 封面和張數跟著照片更新
  const syncCover = async (list) => {
    const first = list[0]
    await setDoc(parent, { ...base, cover: first ? await thumb(first.data) : '', photoCount: list.length, updatedBy: user.email }, { merge: true })
  }
  const add = async (e) => {
    const files = [...(e.target.files || [])]
    e.target.value = ''
    if (!files.length || !photos) return
    const room = MAX_PHOTOS - photos.length
    const use = files.slice(0, room)
    setMsg(files.length > room ? `每趟最多 ${MAX_PHOTOS} 張，只加入了前 ${room} 張。` : '')
    let order = photos.length ? Math.max(...photos.map((p) => p.order ?? 0)) + 1 : 0
    const added = []
    let failed = 0
    for (let i = 0; i < use.length; i++) {
      setBusy(`處理第 ${i + 1}／${use.length} 張…`)
      try {
        const data = await compressImage(use[i], 1280, 0.72)
        const ref = await addDoc(collection(db, 'yearlog', x.id, 'photos'), { data, order, by: user.email, createdAt: serverTimestamp() })
        added.push({ id: ref.id, data, order }); order++
      } catch { failed++ }
    }
    if (failed) setMsg(`有 ${failed} 張讀不出來（可能是 HEIC 格式），請先轉成 JPG 再上傳。`)
    await syncCover([...photos, ...added])
    setBusy('')
  }
  const remove = async (p) => {
    setDel(null)
    await deleteDoc(doc(db, 'yearlog', x.id, 'photos', p.id))
    await syncCover(photos.filter((q) => q.id !== p.id))
  }
  const makeCover = async (p) => {
    const min = Math.min(...photos.map((q) => q.order ?? 0))
    await updateDoc(doc(db, 'yearlog', x.id, 'photos', p.id), { order: min - 1 })
    await syncCover([p, ...photos.filter((q) => q.id !== p.id)])
  }
  if (photos === null) return <div className="field"><span>照片</span><p className="small muted" style={{ margin: 0 }}>讀取中…</p></div>
  return (
    <div className="field"><span>照片（{photos.length}／{MAX_PHOTOS}，第一張是封面）</span>
      <div className="photo-grid">
        {photos.map((p, i) => (
          <div key={p.id} className="photo-cell">
            <button className="photo-btn" onClick={() => setOpen(i)} aria-label={`放大第 ${i + 1} 張照片`}><img src={p.data} alt="" /></button>
            {i === 0 && <span className="photo-badge">封面</span>}
            <button className="photo-x" aria-label={`刪除第 ${i + 1} 張照片`} onClick={() => setDel(p)}><Icon name="close" size={14} /></button>
          </div>
        ))}
        {photos.length < MAX_PHOTOS && (
          <label className={`photo-add ${busy ? 'disabled' : ''}`}>
            <Icon name="camera" size={22} /><span className="small">{busy || '加照片'}</span>
            <input type="file" accept="image/*" multiple hidden disabled={!!busy} onChange={add} />
          </label>
        )}
      </div>
      {msg && <span className="small muted">{msg}</span>}
      {open >= 0 && photos[open] && (
        <Lightbox photos={photos} index={open} setIndex={setOpen} onCover={makeCover} />
      )}
      {del && <Confirm title="刪除這張照片？" message="刪除後無法復原（Google 相簿裡的原圖不受影響）。" okText="刪除" danger onOk={() => remove(del)} onCancel={() => setDel(null)} />}
    </div>
  )
}

function Lightbox({ photos, index, setIndex, onCover, caption }) {
  const p = photos[index]
  useEffect(() => {
    const k = (e) => {
      if (e.key === 'Escape') setIndex(-1)
      if (e.key === 'ArrowRight') setIndex(Math.min(photos.length - 1, index + 1))
      if (e.key === 'ArrowLeft') setIndex(Math.max(0, index - 1))
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [index, photos.length])
  const [x0, setX0] = useState(null)
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label="照片" onClick={(e) => e.target === e.currentTarget && setIndex(-1)}
      onTouchStart={(e) => setX0(e.touches[0].clientX)}
      onTouchEnd={(e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (dx < -50) setIndex(Math.min(photos.length - 1, index + 1)); if (dx > 50) setIndex(Math.max(0, index - 1)); setX0(null) }}>
      <img src={p.data} alt="" />
      <div className="lightbox-bar">
        <button className="icon-btn" aria-label="上一張" disabled={index === 0} onClick={() => setIndex(index - 1)}><Icon name="chevronLeft" /></button>
        <span className="small">{caption ? `${caption}　` : ''}{index + 1} / {photos.length}</span>
        {index > 0 && onCover && <button className="btn small" onClick={() => { onCover(p); setIndex(0) }}>設為封面</button>}
        <button className="icon-btn" aria-label="下一張" disabled={index === photos.length - 1} onClick={() => setIndex(index + 1)}><Icon name="chevronRight" /></button>
        <button className="icon-btn" aria-label="關閉" onClick={() => setIndex(-1)}><Icon name="close" /></button>
      </div>
    </div>
  )
}

/* ---------- 整年回顧 ---------- */
export function YearReview({ year }) {
  const y = Number(year) || Number(todayStr().slice(0, 4))
  const { loading, sorted } = useYearEntries(y)
  const asc = sorted.slice().reverse()
  const [photos, setPhotos] = useState(null)
  const [open, setOpen] = useState(-1)
  const [movie, setMovie] = useState(false)
  // 照片牆：把每一趟的照片讀進來
  useEffect(() => {
    if (loading) return
    let alive = true
    Promise.all(asc.filter((x) => x.photoCount > 0).map((x) =>
      getDocs(collection(db, 'yearlog', x.id, 'photos')).then((q) => q.docs.map((d) => ({ id: d.id, ...d.data(), eid: x.id, trip: x.title, start: x.startDate }))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))).catch(() => [])
    )).then((r) => alive && setPhotos(r.flat()))
    return () => { alive = false }
  }, [loading, asc.map((x) => `${x.id}:${x.photoCount || 0}`).join(',')])

  if (loading) return <div className="page"><p className="small muted center-text">讀取中…</p></div>
  const dom = asc.filter((x) => x.scope !== 'overseas')
  const abroad = asc.filter((x) => x.scope === 'overseas')
  const days = asc.reduce((s, x) => s + daysOf(x), 0)
  const nights = asc.reduce((s, x) => s + Math.max(0, daysOf(x) - 1), 0)
  const cost = asc.reduce((s, x) => s + (Number(x.cost) || 0), 0)
  const countries = [...new Set(abroad.flatMap((x) => x.countries?.length ? x.countries : (x.places || []).map((p) => p.name)))]
  const spots = [...new Set(dom.flatMap((x) => (x.places || []).map((p) => p.name)))]
  const months = Array.from({ length: 12 }, (_, i) => asc.filter((x) => Number((x.startDate || '').slice(5, 7)) === i + 1))
  const busiest = Math.max(...months.map((m) => m.length))
  const points = asc.flatMap((x) => (x.places || []).filter((p) => Number.isFinite(p.lat)).map((p) => ({
    lat: p.lat, lng: p.lng, label: Number(x.startDate.slice(5, 7)), title: `${x.title}・${p.name}`, cls: x.scope === 'overseas' ? 'abroad' : ''
  })))
  const notes = asc.filter((x) => x.note)

  return (
    <div className="page review-page">
      <div className="row between center-y no-print">
        <a className="back-link" href={`#/year/${y}`}><Icon name="chevronLeft" size={18} />{y} 年度紀錄</a>
        {asc.length > 0 && <button className="btn small" onClick={() => window.print()}><Icon name="doc" size={14} />列印／存成 PDF</button>}
      </div>
      <header className="review-title">
        <div className="eyebrow">全家的出遊紀錄</div>
        <h1>{y} 整年回顧</h1>
      </header>
      {asc.length > 0 && (
        <button className="btn primary movie-btn no-print" disabled={!photos} onClick={() => setMovie(true)}>
          <Icon name="film" size={18} />{photos ? '播放回顧影片' : '照片讀取中…'}
        </button>
      )}
      {movie && photos && <YearMovie year={y} entries={asc} photos={photos} onClose={() => setMovie(false)} />}

      {asc.length === 0 ? (
        <div className="empty"><p>{y} 年還沒有紀錄。</p><a className="btn" href={`#/year/${y}`}>回到 {y} 年</a></div>
      ) : (
        <main className="stack">
          <section className="card">
            <div className="review-total"><span className="small muted">這一年大約花了</span><b>{nt(cost)}</b></div>
            <div className="stat-row four">
              <div><b>{asc.length}</b><span>趟（國內 {dom.length}・國外 {abroad.length}）</span></div>
              <div><b>{days}</b><span>天</span></div>
              <div><b>{nights}</b><span>晚</span></div>
              <div><b>{countries.length + spots.length}</b><span>個地方</span></div>
            </div>
            {(countries.length > 0 || spots.length > 0) && (
              <p className="small muted" style={{ margin: '8px 0 0' }}>
                {countries.length > 0 && <>國外：{countries.join('、')}</>}{countries.length > 0 && spots.length > 0 && <br />}
                {spots.length > 0 && <>國內：{spots.join('、')}</>}
              </p>
            )}
          </section>

          <section className="card">
            <h2 className="card-title">每月時間軸</h2>
            <ol className="month-line">
              {months.map((m, i) => (
                <li key={i} className={m.length ? '' : 'empty-month'}>
                  <span className="month-num">{i + 1} 月</span>
                  <span className="month-bar"><i style={{ width: busiest ? `${(m.length / busiest) * 100}%` : 0 }} /></span>
                  <span className="month-trips">{m.length ? m.map((x) => (
                    <span key={x.id} className={`month-chip ${x.scope === 'overseas' ? 'abroad' : ''}`}>{x.title}<small>　{(x.startDate || '').slice(5).replace('-', '/')}・{daysOf(x)} 天</small></span>
                  )) : <span className="muted small">—</span>}</span>
                </li>
              ))}
            </ol>
          </section>

          {points.length > 0 && (
            <section className="card">
              <h2 className="card-title">去過的地方</h2>
              <RouteMap groups={[{ points, line: false }]} center={[23.7, 121]} zoom={6} height={300} />
              <p className="small muted" style={{ margin: '8px 0 0' }}>點上的數字是月份；黑色是國內、白色是國外。</p>
            </section>
          )}

          {photos && photos.length > 0 && (
            <section className="card">
              <h2 className="card-title">照片牆</h2>
              <div className="photo-wall">
                {photos.map((p, i) => (
                  <button key={p.id} className="photo-btn" onClick={() => setOpen(i)} aria-label={`放大 ${p.trip} 的照片`}><img src={p.data} alt={p.trip} loading="lazy" /></button>
                ))}
              </div>
              {open >= 0 && photos[open] && <Lightbox photos={photos} index={open} setIndex={setOpen} caption={photos[open].trip} />}
            </section>
          )}

          {notes.length > 0 && (
            <section className="card">
              <h2 className="card-title">一句話心得</h2>
              <ul className="note-list">{notes.map((x) => <li key={x.id}><b>{x.title}</b><span>{x.note}</span></li>)}</ul>
            </section>
          )}

          <div className="row gap10 no-print">
            <a className="btn flex1" href={`#/year/${y}`}>回到 {y} 年列表</a>
            <a className="btn primary flex1" href={`#/year/${y + 1}`}>接著記 {y + 1} 年<Icon name="chevronRight" size={16} /></a>
          </div>
        </main>
      )}
    </div>
  )
}
