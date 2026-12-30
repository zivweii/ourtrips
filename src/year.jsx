import { useEffect, useMemo, useState } from 'react'
import { collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot, query, where, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase.js'
import { Icon } from './icons.jsx'
import { Sheet, Confirm } from './ui.jsx'
import { fmtRange, tripLength, daysBetween, addDays, todayStr } from './util.js'
import { searchPlace } from './map.jsx'
import { useFamilyPeople } from './family.js'

/* ================= 年度紀錄 ================= */

const COST_PARTS = [['transport', '交通'], ['stay', '住宿'], ['food', '吃'], ['fun', '玩'], ['shop', '購物']]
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

export function YearPage({ user, year }) {
  const y = Number(year) || Number(todayStr().slice(0, 4))
  const list = useYearLog(y)
  const [editing, setEditing] = useState(null)
  const [viewing, setViewing] = useState(null)
  const sorted = useMemo(() => (list || []).slice().sort((a, b) => (b.startDate || '').localeCompare(a.startDate || '')), [list])
  const total = sorted.reduce((s, x) => s + (Number(x.cost) || 0), 0)
  const days = sorted.reduce((s, x) => s + (x.startDate ? daysBetween(x.startDate, x.endDate || x.startDate) + 1 : 0), 0)
  const current = viewing && sorted.find((x) => x.id === viewing)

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

      <main className="stack gap10">
        {sorted.map((x) => <YearCard key={x.id} x={x} onOpen={() => setViewing(x.id)} />)}
      </main>

      {current && <YearView x={current} onClose={() => setViewing(null)} onEdit={() => { setEditing(current); setViewing(null) }} />}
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

function placeNames(x) { return (x.places || []).map((p) => p.name).join('・') }

function YearCard({ x, onOpen }) {
  return (
    <button className="card trip-card year-card" onClick={onOpen}>
      {x.cover ? <img className="trip-cover" src={x.cover} alt="" /> : <div className="trip-cover placeholder"><Icon name="pin" size={22} /></div>}
      <div className="trip-card-body">
        <div className="eyebrow">{x.scope === 'overseas' ? '國外' : '國內'}{placeNames(x) ? `・${placeNames(x)}` : ''}</div>
        <div className="trip-name">{x.title}</div>
        <div className="small muted">{fmtRange(x.startDate, x.endDate || x.startDate)}　{tripLength(x.startDate, x.endDate || x.startDate)}</div>
      </div>
      {Number(x.cost) > 0 && <div className="small year-cost">{nt(x.cost)}</div>}
    </button>
  )
}

/* ---------- 看一趟 ---------- */
function YearView({ x, onClose, onEdit }) {
  const n = x.startDate ? daysBetween(x.startDate, x.endDate || x.startDate) + 1 : 0
  const parts = COST_PARTS.filter(([k]) => Number(x.costParts?.[k]) > 0)
  return (
    <Sheet title={x.title} onClose={onClose}>
      <div className="small muted">{x.scope === 'overseas' ? '國外' : '國內'}・{fmtRange(x.startDate, x.endDate || x.startDate)}　{tripLength(x.startDate, x.endDate || x.startDate)}</div>
      {x.places?.length > 0 && <div className="field"><span>地點</span><div className="chips">{x.places.map((p) => <span key={p.name} className="chip static"><Icon name="pin" size={14} /> {p.name}</span>)}</div></div>}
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
      <button className="btn" onClick={onEdit}><Icon name="edit" size={16} />修改</button>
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
    stays: x.stays?.length ? x.stays : [{ name: '', url: '' }], cost: x.cost ?? '', costParts: x.costParts || {}, note: x.note || ''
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
      note: f.note.trim(), updatedBy: user.email, updatedAt: serverTimestamp()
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
  const remove = async () => { await deleteDoc(doc(db, 'yearlog', x.id)); onClose() }

  return (
    <Sheet title={isNew ? '新增一趟' : '修改'} onClose={onClose}>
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
      {err && <p className="error">{err}</p>}
      <button className="btn primary" disabled={saving} onClick={save}>{saving ? '儲存中…' : '儲存'}</button>
      {!isNew && <button className="btn danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={16} />刪除這一趟</button>}
      {confirmDel && <Confirm title="刪除這一趟？" message={`「${x.title}」的紀錄會被刪除，刪除後無法復原。`} okText="刪除" danger onOk={remove} onCancel={() => setConfirmDel(false)} />}
    </Sheet>
  )
}
