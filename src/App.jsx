import { useEffect, useMemo, useState } from 'react'
import { onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut } from 'firebase/auth'
import {
  collection, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy,
  serverTimestamp, getDocs, writeBatch, arrayUnion, arrayRemove, getCountFromServer
} from 'firebase/firestore'
import { auth, db, provider } from './firebase.js'
import { COUNTRIES, byCode } from './countries.js'
import { fmtDate, fmtRange, tripLength, tripStatus, money, compressImage, getRate, localTime, tzDiff } from './util.js'
import { Icon } from './icons.jsx'
import { Splash, Sheet, Confirm } from './ui.jsx'
import { HomeExtras } from './home.jsx'
import { TripPlan } from './plan.jsx'
import { TripGuide } from './guide.jsx'
import { TripPrep } from './prep.jsx'
import { TripMore } from './bookings.jsx'
import { PrintView } from './extras.jsx'
import { TripMoney } from './money.jsx'
import { TripShop } from './shop.jsx'
import { saveFamilyPeople } from './family.js'
import { YearPage, YearReview, HomeSwitch } from './year.jsx'
import { importTrip, SUBCOLLECTIONS, shiftParsed, findOutside, shiftTripDates, daysBetween } from './seed.js'
import { readTripFiles, ACCEPT } from './fileimport.js'
import { useCount, friendly, DAILY_LIMIT } from './ai.jsx'

/* ---------- 簡單的網址切換（#/、#/trip/ID、#/settings） ---------- */
function useRoute() {
  const [hash, setHash] = useState(location.hash || '#/')
  useEffect(() => {
    const on = () => setHash(location.hash || '#/')
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  return parts
}
const go = (path) => { location.hash = path }

/* ---------- 主程式 ---------- */
export default function App() {
  const [user, setUser] = useState(undefined)
  const [access, setAccess] = useState('checking') // checking | ok | denied
  const route = useRoute()

  useEffect(() => onAuthStateChanged(auth, setUser), [])

  useEffect(() => {
    if (!user) { setAccess('checking'); return }
    let cancelled = false
    ;(async () => {
      const ref = doc(db, 'config', 'family')
      try {
        const snap = await getDoc(ref)
        // 第一次使用：只有管理者讀得到「還不存在的名單」，於是建立名單
        if (!snap.exists()) await setDoc(ref, { owner: user.email, emails: [user.email] })
        if (!cancelled) setAccess('ok')
      } catch (e) {
        if (!cancelled) setAccess(e.code === 'permission-denied' ? 'denied' : 'ok')
      }
    })()
    return () => { cancelled = true }
  }, [user])

  if (user === undefined) return <Splash />
  if (!user) return <Login />
  if (access === 'checking') return <Splash />
  if (access === 'denied') return <NoAccess user={user} />

  if (route[0] === 'settings') return <Settings user={user} />
  if (route[0] === 'year' && route[2] === 'review') return <YearReview year={route[1]} />
  if (route[0] === 'year') return <YearPage user={user} year={route[1]} />
  if (route[0] === 'trip' && route[1]) return <TripView id={route[1]} tab={route[2] || 'home'} user={user} />
  return <TripList user={user} />
}

/* ---------- 登入 ---------- */
function Login() {
  const [err, setErr] = useState('')
  const login = async () => {
    setErr('')
    try {
      await signInWithPopup(auth, provider)
    } catch (e) {
      if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(auth, provider)
      } else if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') {
        setErr('登入沒有成功，請再試一次。')
      }
    }
  }
  return (
    <div className="center-screen login">
      <div className="login-mark"><Icon name="pin" size={34} /></div>
      <h1>我們的旅行</h1>
      <p className="muted">家人專用的旅遊記錄</p>
      <button className="btn primary wide" onClick={login}><Icon name="google" size={18} />用 Google 帳號登入</button>
      {err && <p className="error">{err}</p>}
    </div>
  )
}

function NoAccess({ user }) {
  return (
    <div className="center-screen login">
      <div className="login-mark muted-mark"><Icon name="lock" size={30} /></div>
      <h1>沒有權限</h1>
      <p className="muted">這個帳號（{user.email}）不在家人名單上。<br />請請管理者把你的 Gmail 加進名單。</p>
      <button className="btn wide" onClick={() => signOut(auth)}>換一個帳號</button>
    </div>
  )
}

/* ---------- 旅程列表 ---------- */
function useTrips() {
  const [trips, setTrips] = useState(null)
  useEffect(() => onSnapshot(query(collection(db, 'trips'), orderBy('startDate', 'desc')),
    (s) => setTrips(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
    () => setTrips([])), [])
  return trips
}

function TripList({ user }) {
  const trips = useTrips()
  const [editing, setEditing] = useState(null)
  const groups = useMemo(() => {
    const g = { ongoing: [], upcoming: [], past: [] }
    ;(trips || []).forEach((t) => g[tripStatus(t).kind].push(t))
    g.upcoming.reverse()
    return g
  }, [trips])

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <div className="eyebrow">嗨，{(user.displayName || '').split(' ')[0] || '你好'}</div>
          <h1>我們的旅行</h1>
        </div>
        <div className="row gap8">
          <button className="icon-btn" aria-label="設定" onClick={() => go('/settings')}><Icon name="gear" /></button>
          <button className="icon-btn dark" aria-label="新增旅程" onClick={() => setEditing({})}><Icon name="plus" /></button>
        </div>
      </header>
      <HomeSwitch active="trips" />

      {trips === null && <Splash />}
      {trips && trips.length === 0 && (
        <div className="empty">
          <p>還沒有旅程。</p>
          <button className="btn primary" onClick={() => setEditing({})}><Icon name="plus" size={16} />新增第一趟旅程</button>
        </div>
      )}

      <main className="stack">
        {groups.ongoing.length > 0 && <TripGroup title="旅途中" list={groups.ongoing} />}
        {groups.upcoming.length > 0 && <TripGroup title="即將出發" list={groups.upcoming} />}
        {groups.past.length > 0 && <TripGroup title="已結束" list={groups.past} />}
      </main>

      {editing && <TripForm trip={editing} user={user} onClose={() => setEditing(null)} />}
    </div>
  )
}

function TripGroup({ title, list }) {
  return (
    <section className="stack gap10">
      <h2 className="section-title">{title}</h2>
      {list.map((t) => <TripCard key={t.id} trip={t} />)}
    </section>
  )
}

function TripCard({ trip }) {
  const st = tripStatus(trip)
  const names = (trip.countries || []).map((c) => byCode(c)?.name).filter(Boolean).join('・')
  return (
    <a className="card trip-card" href={`#/trip/${trip.id}`}>
      {trip.cover ? <img className="trip-cover" src={trip.cover} alt="" /> : <div className="trip-cover placeholder"><Icon name="pin" size={22} /></div>}
      <div className="trip-card-body">
        <div className="eyebrow">{names}</div>
        <div className="trip-name">{trip.name}</div>
        <div className="small muted">{fmtRange(trip.startDate, trip.endDate)}　{tripLength(trip.startDate, trip.endDate)}</div>
      </div>
      <span className={`badge ${st.kind}`}>{st.label}</span>
    </a>
  )
}

/* ---------- 新增 / 編輯旅程 ---------- */
export function TripForm({ trip, user, onClose }) {
  const isNew = !trip.id
  const [f, setF] = useState({
    name: trip.name || '', countries: trip.countries || [], startDate: trip.startDate || '',
    endDate: trip.endDate || '', travelers: trip.travelers || 3, cover: trip.cover || ''
  })
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [parsed, setParsed] = useState(null)
  const [withData, setWithData] = useState(true)
  const [reading, setReading] = useState('')
  const [fileNames, setFileNames] = useState('')
  const [align, setAlign] = useState(true)        // 檔案日期對齊這趟旅程
  const [moveAlong, setMoveAlong] = useState(true) // 改日期時行程一起移
  const [outside, setOutside] = useState(null)     // 日期不在旅程內的資料
  const [fixing, setFixing] = useState(false)
  const counter = useCount()
  useEffect(() => {
    if (isNew || !trip.startDate) return
    let alive = true
    findOutside(trip.id, trip.startDate, trip.endDate || trip.startDate).then((r) => alive && setOutside(r)).catch(() => {})
    return () => { alive = false }
  }, [trip.id, trip.startDate, trip.endDate])
  const fixOutside = async () => {
    if (!outside || !f.startDate) return
    setFixing(true)
    try {
      const n = daysBetween(outside.min, f.startDate)
      const s = trip.startDate, e = trip.endDate || trip.startDate
      await shiftTripDates(trip.id, n, (d) => d < s || d > e, f.startDate)
      setOutside(null)
    } catch { setErr('移動失敗，請檢查網路後再試一次') }
    setFixing(false)
  }
  // 編輯現有旅程時，檔案的日期跟旅程不同 → 預設對齊旅程出發日
  const fileShift = !isNew && parsed?.startDate && trip.startDate && parsed.startDate !== trip.startDate ? daysBetween(parsed.startDate, trip.startDate) : 0
  const dateMoved = !isNew && trip.startDate && f.startDate && f.startDate !== trip.startDate ? daysBetween(trip.startDate, f.startDate) : 0
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))

  // 從檔案帶入：讀完自動填好欄位，行程等資料存檔時一起加入
  const pickFiles = async (e) => {
    const files = [...(e.target.files || [])]
    e.target.value = ''
    if (!files.length) return
    const needsAI = !(files.length === 1 && /\.xlsx?$/i.test(files[0].name))
    if (needsAI && counter.get() >= DAILY_LIMIT) return setErr(`今天的 AI 次數用完了（每天 ${DAILY_LIMIT} 次），明天再試，或改用 Excel。`)
    setErr(''); setParsed(null); setFileNames(files.map((x) => x.name).join('、'))
    setReading('讀取中…')
    try {
      const p = await readTripFiles(files, setReading)
      if (p.usedAI) counter.bump()
      const has = p.items.length || p.stays.length || p.flights.length || p.expenses.length
      if (!has && !p.startDate) { setErr('沒有讀到旅程資料，換一個比較清楚的檔案或照片試試。'); setReading(''); return }
      setF((o) => ({
        ...o,
        name: o.name.trim() ? o.name : (p.name || files[0].name.replace(/\.[^.]+$/, '')),
        countries: p.countries?.length ? [...new Set([...o.countries, ...p.countries])] : o.countries,
        startDate: !isNew && trip.startDate ? o.startDate : p.startDate && (!o.startDate || p.startDate < o.startDate) ? p.startDate : o.startDate,
        endDate: !isNew && trip.startDate ? o.endDate : p.endDate && (!o.endDate || p.endDate > o.endDate) ? p.endDate : o.endDate,
        travelers: p.travelers || o.travelers
      }))
      setParsed(has ? p : null)
      setWithData(true)
    } catch (ex) {
      setErr(ex?.message && !/^\[|firebase|fetch/i.test(ex.message) ? ex.message : friendly(ex))
    }
    setReading('')
  }
  const toggleCountry = (code) => set('countries', f.countries.includes(code) ? f.countries.filter((c) => c !== code) : [...f.countries, code])

  const pickCover = async (e) => {
    const file = e.target.files?.[0]
    if (file) set('cover', await compressImage(file, 900, 0.7))
  }

  const save = async () => {
    if (!f.name.trim()) return setErr('請填旅程名稱')
    if (!f.countries.length) return setErr('請至少選一個國家')
    if (!f.startDate) return setErr('請選出發日')
    const endDate = f.endDate && f.endDate >= f.startDate ? f.endDate : f.startDate
    setSaving(true)
    const data = { ...f, name: f.name.trim(), endDate, travelers: Number(f.travelers) || 1, updatedAt: serverTimestamp(), updatedBy: user.email }
    try {
      let id = trip.id
      if (isNew) {
        const ref = await addDoc(collection(db, 'trips'), { ...data, createdAt: serverTimestamp(), createdBy: user.email })
        id = ref.id
      } else {
        // 出發日改了 → 原本在旅程期間內的行程、住宿、航班一起移
        if (dateMoved && moveAlong) {
          const s = trip.startDate, e = trip.endDate || trip.startDate
          await shiftTripDates(trip.id, dateMoved, (d) => d >= s && d <= e, f.startDate)
        }
        await updateDoc(doc(db, 'trips', trip.id), data)
      }
      if (parsed && withData) {
        // 檔案日期對齊（再加上這次改日期的位移）
        const n = (fileShift && align ? fileShift : 0) + (fileShift && align && moveAlong ? dateMoved : 0)
        await importTrip(n ? shiftParsed(parsed, n) : parsed, { targetId: id, countries: data.countries }, user.email)
      }
      onClose()
      if (isNew) go(`/trip/${id}`)
    } catch {
      setErr('儲存失敗，請檢查網路後再試一次')
      setSaving(false)
    }
  }

  return (
    <Sheet title={isNew ? '新增旅程' : '編輯旅程'} onClose={onClose}>
      <div className="from-file">
        <label className={`btn wide ${reading ? 'disabled' : ''}`}>
          <Icon name="doc" size={16} />{reading ? reading : '從檔案帶入（Excel、PDF、照片…）'}
          <input type="file" accept={ACCEPT} multiple hidden disabled={!!reading} onChange={pickFiles} />
        </label>
        {!parsed && !reading && <span className="small muted">選行程表、訂房確認、機票或截圖，可一次選多個。讀完會自動填好下面的欄位。</span>}
        {parsed && (
          <div className="from-file-result">
            <div className="small muted ellipsis">{fileNames}{parsed.usedAI ? '（AI 整理）' : ''}</div>
            <label className="switch-label" style={{ minHeight: 36 }}>
              <input type="checkbox" checked={withData} onChange={(e) => setWithData(e.target.checked)} />
              存檔時{isNew ? '一併' : '加入'}：行程 {parsed.items.length}、住宿 {parsed.stays.length}、航班 {parsed.flights.length}、花費 {parsed.expenses.length}
            </label>
            {withData && fileShift !== 0 && (
              <label className="switch-label" style={{ minHeight: 36 }}>
                <input type="checkbox" checked={align} onChange={(e) => setAlign(e.target.checked)} />
                檔案的日期是 {fmtDate(parsed.startDate)} 開始，跟這趟旅程不同，改成從 {fmtDate(trip.startDate)} 開始排
              </label>
            )}
            {parsed.usedAI && (
              <details className="small">
                <summary className="muted">看讀到的內容</summary>
                <p style={{ whiteSpace: 'pre-line', margin: '6px 0 0' }}>
                  {[...parsed.flights.map((x) => `航班｜${x.date} ${x.from} ${x.dep} → ${x.to} ${x.arr}`),
                    ...parsed.stays.map((x) => `住宿｜${x.checkIn}${x.checkOut ? `～${x.checkOut}` : ''} ${x.name}`),
                    ...parsed.items.map((x) => `行程｜${x.date} ${x.time} ${x.title}`),
                    ...parsed.expenses.map((x) => `花費｜${x.date} ${x.title} ${x.amount} ${x.currency}`)].join('\n')}
                </p>
              </details>
            )}
          </div>
        )}
      </div>
      <label className="field"><span>旅程名稱</span>
        <input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="例如：名古屋 2026 冬天" />
      </label>
      <div className="field"><span>國家（可選多個）</span>
        <div className="chips">
          {COUNTRIES.map((c) => (
            <button key={c.code} type="button" className={`chip ${f.countries.includes(c.code) ? 'on' : ''}`} aria-pressed={f.countries.includes(c.code)} onClick={() => toggleCountry(c.code)}>{c.name}</button>
          ))}
        </div>
      </div>
      <div className="row gap10">
        <label className="field flex1"><span>出發日</span><input type="date" value={f.startDate} onChange={(e) => set('startDate', e.target.value)} /></label>
        <label className="field flex1"><span>回程日</span><input type="date" value={f.endDate} min={f.startDate} onChange={(e) => set('endDate', e.target.value)} /></label>
      </div>
      {dateMoved !== 0 && (
        <label className="switch-label" style={{ minHeight: 36 }}>
          <input type="checkbox" checked={moveAlong} onChange={(e) => setMoveAlong(e.target.checked)} />
          <span className="small">行程、住宿、航班的日期一起{dateMoved > 0 ? '往後' : '往前'}移 {Math.abs(dateMoved)} 天</span>
        </label>
      )}
      {outside && dateMoved === 0 && (
        <div className="fix-box">
          <p className="small" style={{ margin: 0 }}>有 {outside.total} 筆資料（其中行程 {outside.count} 筆）的日期是 {fmtDate(outside.min)}～{fmtDate(outside.max)}，不在這趟旅程的日期內，所以行程頁看不到。</p>
          <button type="button" className="btn small" disabled={fixing} onClick={fixOutside}>{fixing ? '移動中…' : `把它們移到 ${fmtDate(f.startDate)} 開始`}</button>
        </div>
      )}
      <label className="field"><span>人數</span>
        <input type="number" min="1" max="20" inputMode="numeric" value={f.travelers} onChange={(e) => set('travelers', e.target.value)} />
      </label>
      <div className="field"><span>封面照片（可不放）</span>
        <div className="row gap10 center-y">
          {f.cover && <img src={f.cover} alt="封面預覽" className="cover-preview" />}
          <label className="btn small">{f.cover ? '換一張' : '選照片'}<input type="file" accept="image/*" hidden onChange={pickCover} /></label>
          {f.cover && <button type="button" className="btn small ghost" onClick={() => set('cover', '')}>移除</button>}
        </div>
      </div>
      {err && <p className="error">{err}</p>}
      <button className="btn primary wide" disabled={saving || !!reading} onClick={save}>{saving ? '儲存中…' : '儲存'}</button>
    </Sheet>
  )
}

/* ---------- 單一旅程 ---------- */
const TABS = [
  { id: 'home', label: '首頁', icon: 'home' },
  { id: 'plan', label: '行程', icon: 'calendar', phase: 3 },
  { id: 'guide', label: '攻略', icon: 'book', phase: 4 },
  { id: 'shop', label: '購物', icon: 'bag', phase: 5 },
  { id: 'money', label: '記帳', icon: 'wallet', phase: 5 },
  { id: 'prep', label: '準備', icon: 'check', phase: 6 },
  { id: 'more', label: '更多', icon: 'dots', phase: 7 }
]

function TripView({ id, tab, user }) {
  const [trip, setTrip] = useState(undefined)
  useEffect(() => onSnapshot(doc(db, 'trips', id), (s) => setTrip(s.exists() ? { id: s.id, ...s.data() } : null), () => setTrip(null)), [id])

  if (trip === undefined) return <Splash />
  if (trip === null) return (
    <div className="center-screen"><p>找不到這趟旅程，可能已被刪除。</p><button className="btn" onClick={() => go('/')}>回旅程列表</button></div>
  )
  if (tab === 'print') return <PrintView trip={trip} />
  const current = TABS.find((t) => t.id === tab) || TABS[0]
  return (
    <div className="page with-nav">
      {current.id === 'home' ? <TripHome trip={trip} user={user} /> : current.id === 'plan' ? <TripPlan trip={trip} user={user} /> : current.id === 'guide' ? <TripGuide trip={trip} user={user} /> : current.id === 'prep' ? <TripPrep trip={trip} user={user} /> : current.id === 'more' ? <TripMore trip={trip} user={user} /> : current.id === 'money' ? <TripMoney trip={trip} user={user} /> : current.id === 'shop' ? <TripShop trip={trip} user={user} /> : <ComingSoon trip={trip} tab={current} />}
      <nav className="bottom-nav" aria-label="主選單">
        {TABS.map((t) => (
          <a key={t.id} href={`#/trip/${id}/${t.id}`} aria-current={t.id === current.id ? 'page' : undefined} className={t.id === current.id ? 'on' : ''}>
            <Icon name={t.icon} size={22} /><span>{t.label}</span>
          </a>
        ))}
      </nav>
    </div>
  )
}

function ComingSoon({ trip, tab }) {
  return (
    <>
      <TripHeader trip={trip} />
      <div className="card soon">
        <Icon name={tab.icon} size={28} />
        <h2>{tab.label}</h2>
        <p className="muted">這個功能會在「階段 {tab.phase}」完成。<br />四國的資料已經匯入，到時候會直接顯示。</p>
      </div>
    </>
  )
}

function TripHeader({ trip, right }) {
  const st = tripStatus(trip)
  const names = (trip.countries || []).map((c) => byCode(c)?.name).filter(Boolean).join('・')
  return (
    <header className="trip-header">
      <div className="row between center-y">
        <a href="#/" className="back"><Icon name="chevronLeft" size={18} />所有旅程</a>
        <span className={`badge ${st.kind}`}>{st.label}</span>
      </div>
      {trip.cover && <img className="hero-cover" src={trip.cover} alt="" />}
      <div className="eyebrow">{names}</div>
      <div className="row between center-y">
        <h1>{trip.name}</h1>
        {right}
      </div>
      <div className="small">{fmtRange(trip.startDate, trip.endDate)}　{tripLength(trip.startDate, trip.endDate)}　{trip.travelers} 人</div>
    </header>
  )
}

function TripHome({ trip, user }) {
  const [editing, setEditing] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [counts, setCounts] = useState(null)

  useEffect(() => {
    let alive = true
    Promise.all(['items', 'expenses', 'stays'].map((c) => getCountFromServer(collection(db, 'trips', trip.id, c)).then((r) => r.data().count).catch(() => null)))
      .then((r) => alive && setCounts({ items: r[0], expenses: r[1], stays: r[2] }))
    return () => { alive = false }
  }, [trip.id])

  const remove = async () => {
    for (const sub of SUBCOLLECTIONS) {
      const snap = await getDocs(collection(db, 'trips', trip.id, sub))
      for (let i = 0; i < snap.docs.length; i += 400) {
        const b = writeBatch(db)
        snap.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref))
        await b.commit()
      }
    }
    await deleteDoc(doc(db, 'trips', trip.id))
    go('/')
  }

  return (
    <>
      <TripHeader trip={trip} right={<button className="icon-btn" aria-label="編輯旅程" onClick={() => setEditing(true)}><Icon name="edit" /></button>} />
      <main className="stack">
        <HomeExtras trip={trip} user={user} />
        {(trip.countries || []).map((code) => <CountryCard key={code} code={code} />)}

        {counts && (counts.items || counts.expenses || counts.stays) ? (
          <section className="card">
            <h2 className="card-title">已匯入的資料</h2>
            <div className="stat-row">
              <div><b>{counts.items ?? '–'}</b><span>行程</span></div>
              <div><b>{counts.stays ?? '–'}</b><span>住宿</span></div>
              <div><b>{counts.expenses ?? '–'}</b><span>花費</span></div>
            </div>
          </section>
        ) : null}

        <button className="btn ghost danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={16} />刪除這趟旅程</button>
      </main>
      {editing && <TripForm trip={trip} user={user} onClose={() => setEditing(false)} />}
      {confirmDel && (
        <Confirm title="刪除旅程？" danger okText="刪除"
          message={`「${trip.name}」和裡面所有的行程、花費都會刪掉，全家人都看不到，而且無法復原。`}
          onOk={remove} onCancel={() => setConfirmDel(false)} />
      )}
    </>
  )
}

function CountryCard({ code }) {
  const c = byCode(code)
  const [rate, setRate] = useState(undefined)
  const [, tick] = useState(0)
  useEffect(() => { if (c) getRate(c.currency, 'TWD').then(setRate) }, [code])
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30000); return () => clearInterval(t) }, [])
  if (!c) return null
  const sample = c.currency === 'JPY' || c.currency === 'KRW' || c.currency === 'VND' || c.currency === 'IDR' ? (c.currency === 'JPY' ? 1000 : c.currency === 'KRW' ? 10000 : 100000) : 100
  return (
    <section className="card">
      <div className="row between center-y">
        <h2 className="card-title">{c.name}</h2>
        <span className="small muted">當地 {localTime(c.tz)}</span>
      </div>
      <dl className="info-list">
        <div><dt>貨幣</dt><dd>{c.currencyName}（{c.currency}）</dd></div>
        {c.currency !== 'TWD' && (
          <div><dt>匯率</dt><dd>{rate === undefined ? '讀取中…' : rate ? `${money(sample, c.currency)} ≈ ${money(sample * rate, 'TWD')}` : '暫時抓不到，連上網路後會自動更新'}</dd></div>
        )}
        <div><dt>時差</dt><dd>{tzDiff(c.tz)}{c.tzNote ? `（${c.tzNote}）` : ''}</dd></div>
        <div><dt>緊急電話</dt><dd>{c.emergency}</dd></div>
        <div><dt>交通卡</dt><dd>{c.transit.join('、')}</dd></div>
      </dl>
    </section>
  )
}

/* ---------- 設定：家人名單、匯入資料 ---------- */
function Settings({ user }) {
  const [fam, setFam] = useState(null)
  const [email, setEmail] = useState('')
  const [msg, setMsg] = useState('')
  const [importing, setImporting] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(null)
  const [pname, setPname] = useState('')
  const ref = doc(db, 'config', 'family')
  const people = fam?.people || []
  const addPerson = async () => { const v = pname.trim(); if (v && !people.includes(v)) await saveFamilyPeople([...people, v]); setPname('') }
  const removePerson = (x) => saveFamilyPeople(people.filter((y) => y !== x))
  const movePerson = (i, d) => { const a = [...people]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; saveFamilyPeople(a) }
  useEffect(() => onSnapshot(ref, (s) => setFam(s.data() || { emails: [] })), [])

  const add = async () => {
    const e = email.trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return setMsg('Email 格式不對')
    await updateDoc(ref, { emails: arrayUnion(e) })
    setEmail('')
    setMsg(`已加入 ${e}，對方現在可以登入了`)
  }
  const remove = async (e) => {
    await updateDoc(ref, { emails: arrayRemove(e) })
    setConfirmRemove(null)
  }
  return (
    <div className="page">
      <header className="topbar">
        <div>
          <a href="#/" className="back"><Icon name="chevronLeft" size={18} />所有旅程</a>
          <h1>設定</h1>
        </div>
      </header>
      <main className="stack">
        <section className="card">
          <h2 className="card-title">家人名單</h2>
          <p className="small muted">只有名單上的 Gmail 能登入。</p>
          <ul className="member-list">
            {(fam?.emails || []).map((e) => (
              <li key={e}>
                <span className="avatar">{e[0].toUpperCase()}</span>
                <span className="flex1 ellipsis">{e}{e === fam?.owner && <span className="tag">管理者</span>}{e === user.email && <span className="tag">你</span>}</span>
                {e !== fam?.owner && <button className="icon-btn plain" aria-label={`移除 ${e}`} onClick={() => setConfirmRemove(e)}><Icon name="close" size={18} /></button>}
              </li>
            ))}
          </ul>
          <div className="row gap8">
            <input className="flex1" type="email" inputMode="email" autoCapitalize="none" placeholder="家人的 Gmail" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="家人的 Gmail" />
            <button className="btn primary" onClick={add}>加入</button>
          </div>
          {msg && <p className="small">{msg}</p>}
        </section>

        <section className="card">
          <h2 className="card-title">家庭成員</h2>
          <p className="small muted">設定一次，每趟旅程都會自動帶入，記帳時選「誰付的」、待辦分配給誰、每人的行李清單都會用到。用暱稱就可以。</p>
          <div className="chips">{people.map((x, i) => (
            <span key={x} className="chip on removable">
              {i > 0 && <button aria-label={`${x} 往前`} onClick={() => movePerson(i, -1)}><Icon name="chevronLeft" size={14} /></button>}
              {x}
              <button aria-label={`移除 ${x}`} onClick={() => removePerson(x)}><Icon name="close" size={14} /></button>
            </span>
          ))}</div>
          <div className="row gap8">
            <input className="flex1" value={pname} onChange={(e) => setPname(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addPerson()} placeholder="例如：爸爸" aria-label="新增家庭成員" />
            <button className="btn primary" onClick={addPerson}>加入</button>
          </div>
          <p className="small muted" style={{ margin: 0 }}>某一趟有人沒去或多帶朋友，可以在那趟的「記帳」齒輪裡調整，不影響這裡。</p>
        </section>

        <section className="card">
          <h2 className="card-title">匯入檔案</h2>
          <p className="small muted">可以選 Excel、PDF、照片或截圖、Word、文字檔，也可以一次選多個（例如好幾張訂房截圖）。「行程表＋消費紀錄」格式的 Excel 會直接讀；其他檔案由 AI 讀取整理，匯入前會先給你看。</p>
          <label className="btn">選擇檔案<input type="file" accept={ACCEPT} multiple hidden onChange={(e) => { const fs = [...(e.target.files || [])]; if (fs.length) setImporting(fs); e.target.value = '' }} /></label>
        </section>

        <section className="card">
          <h2 className="card-title">帳號</h2>
          <p className="small">{user.email}</p>
          <button className="btn" onClick={() => signOut(auth)}>登出</button>
        </section>
        <p className="small muted center-text">我們的旅行・版本 1.9.5</p>
      </main>
      {importing && <ImportSheet files={importing} user={user} onClose={() => setImporting(null)} />}
      {confirmRemove && (
        <Confirm title="移除家人？" danger okText="移除" message={`${confirmRemove} 之後就不能登入了。資料不會被刪除。`}
          onOk={() => remove(confirmRemove)} onCancel={() => setConfirmRemove(null)} />
      )}
    </div>
  )
}

function ImportSheet({ files, user, onClose }) {
  const trips = useTrips()
  const counter = useCount()
  const [parsed, setParsed] = useState(null)
  const [stage, setStage] = useState('')
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const first = files[0]?.name.replace(/\.[^.]+$/, '') || ''
  const [meta, setMeta] = useState({ name: first, countries: ['JP'], travelers: 3, targetId: '' })
  useEffect(() => {
    let alive = true
    const needsAI = !(files.length === 1 && /\.xlsx?$/i.test(files[0].name))
    if (needsAI && counter.get() >= DAILY_LIMIT) { setErr(`今天的 AI 次數用完了（每天 ${DAILY_LIMIT} 次），明天再試，或改用 Excel。`); return }
    readTripFiles(files, (s) => alive && setStage(s))
      .then((p) => {
        if (!alive) return
        if (p.usedAI) counter.bump()
        if (!p.items.length && !p.stays.length && !p.flights.length && !p.expenses.length) { setErr('沒有讀到行程、住宿、航班或花費。換一個比較清楚的檔案或照片試試。'); return }
        setParsed(p)
        setMeta((m) => ({ ...m, name: p.name || m.name, countries: p.countries?.length ? p.countries : m.countries, travelers: p.travelers || m.travelers }))
      })
      .catch((e) => alive && setErr(e?.message && !/^\[|firebase|fetch/i.test(e.message) ? e.message : friendly(e)))
    return () => { alive = false }
  }, [files])
  const toggle = (code) => setMeta((m) => ({ ...m, countries: m.countries.includes(code) ? m.countries.filter((c) => c !== code) : [...m.countries, code] }))
  const run = async () => {
    if (!meta.targetId && (!meta.name.trim() || !meta.countries.length)) return setErr('請填旅程名稱並選國家')
    setSaving(true)
    try {
      const target = (trips || []).find((t) => t.id === meta.targetId)
      const id = await importTrip(parsed, { ...meta, name: meta.name.trim(), travelers: Number(meta.travelers) || 1, countries: target ? target.countries : meta.countries }, user.email)
      onClose()
      go(`/trip/${id}`)
    } catch {
      setErr('匯入失敗，請檢查網路後再試一次')
      setSaving(false)
    }
  }
  return (
    <Sheet title="匯入檔案" onClose={onClose}>
      <div className="small muted">{files.map((f) => f.name).join('、')}</div>
      {!parsed && !err && <div className="row gap10 center-y"><div className="spinner" aria-hidden="true" /><span className="small">{stage || '讀取中…'}</span></div>}
      {parsed && (
        <>
          <div className="card">
            <div style={{ fontWeight: 600, marginBottom: 8 }}>{parsed.startDate ? `${fmtRange(parsed.startDate, parsed.endDate)}　${parsed.days.length} 天` : '沒有讀到日期'}{parsed.usedAI && <span className="tag">AI 整理</span>}</div>
            <div className="stat-row four">
              <div><b>{parsed.items.length}</b><span>行程</span></div>
              <div><b>{parsed.stays.length}</b><span>住宿</span></div>
              <div><b>{parsed.flights.length}</b><span>航班</span></div>
              <div><b>{parsed.expenses.length}</b><span>花費</span></div>
            </div>
            {parsed.usedAI && (
              <details className="small">
                <summary className="muted">看 AI 讀到的內容</summary>
                <p style={{ whiteSpace: 'pre-line', margin: '6px 0 0' }}>
                  {[...parsed.flights.map((f) => `航班｜${f.date} ${f.from} ${f.dep} → ${f.to} ${f.arr}`),
                    ...parsed.stays.map((s) => `住宿｜${s.checkIn}${s.checkOut ? `～${s.checkOut}` : ''} ${s.name}`),
                    ...parsed.items.map((x) => `行程｜${x.date} ${x.time} ${x.title}`),
                    ...parsed.expenses.map((e) => `花費｜${e.date} ${e.title} ${e.amount} ${e.currency}`)].join('\n')}
                </p>
              </details>
            )}
          </div>
          <div className="field"><span>匯入到</span>
            <select value={meta.targetId} onChange={(e) => setMeta({ ...meta, targetId: e.target.value })}>
              <option value="">建立新旅程</option>
              {(trips || []).map((t) => <option key={t.id} value={t.id}>加到「{t.name}」</option>)}
            </select>
          </div>
          {!meta.targetId && (
            <>
              <label className="field"><span>旅程名稱</span><input value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} /></label>
              <div className="field"><span>國家</span>
                <div className="chips">{COUNTRIES.map((c) => <button key={c.code} type="button" className={`chip ${meta.countries.includes(c.code) ? 'on' : ''}`} aria-pressed={meta.countries.includes(c.code)} onClick={() => toggle(c.code)}>{c.name}</button>)}</div>
              </div>
              <label className="field"><span>人數</span><input type="number" min="1" inputMode="numeric" value={meta.travelers} onChange={(e) => setMeta({ ...meta, travelers: e.target.value })} /></label>
            </>
          )}
          {parsed.usedAI && <p className="small muted" style={{ margin: 0 }}>AI 可能讀錯，匯入後可以再修改或刪除。</p>}
        </>
      )}
      {err && <p className="error">{err}</p>}
      {parsed && <button className="btn primary wide" disabled={saving} onClick={run}>{saving ? '匯入中…' : '匯入'}</button>}
    </Sheet>
  )
}
