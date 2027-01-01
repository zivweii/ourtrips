import { useFamilyPeople, tripPeople, saveFamilyPeople } from './family.js'
import { useMemo, useState, useEffect } from 'react'
import { collection, doc, addDoc, updateDoc, deleteDoc, serverTimestamp, writeBatch } from 'firebase/firestore'
import { db } from './firebase.js'
import { byCode } from './countries.js'
import { Icon } from './icons.jsx'
import { Sheet, Confirm } from './ui.jsx'
import { useSub, CATS } from './home.jsx'
import { useRates, RateCard, tripCurrencies } from './rates.jsx'
import { fmtDate, addDays, daysBetween, todayStr, tripStatus, money, compressImage } from './util.js'

const catOf = (id) => CATS.find((c) => c.id === id) || CATS[5]
const CAT_ICON = { shopping: 'bag', food: 'food', transport: 'train', lodging: 'bed', fun: 'ticket', other: 'dots' }
const UNSET = '未指定'

export function TripMoney({ trip, user }) {
  const expenses = useSub(trip.id, 'expenses')
  const extra = useSub(trip.id, 'extraCosts')
  const rates = useRates(trip, (expenses || []).map((e) => e.currency))
  const [editing, setEditing] = useState(null)
  const [settings, setSettings] = useState(false)
  const [view, setView] = useState('cat')
  const [filter, setFilter] = useState('')
  const fam = useFamilyPeople()
  const people = tripPeople(trip, fam)
  const baseCur = rates.curs[0] || 'TWD'
  const includeExtra = trip.includeExtra !== false

  const list = useMemo(() => (expenses || []).map((e) => ({ ...e, twd: rates.toTWD(e.amount, e.currency || baseCur) })), [expenses, rates.manual, rates.auto])
  const extraTWD = includeExtra ? (extra || []).reduce((a, x) => a + (rates.toTWD(x.amount, x.currency) || 0), 0) : 0
  const totalTWD = list.reduce((a, e) => a + (e.twd || 0), 0) + extraTWD
  const totalForeign = list.filter((e) => (e.currency || baseCur) === baseCur).reduce((a, e) => a + (Number(e.amount) || 0), 0)

  const groups = useMemo(() => {
    const key = { day: (e) => e.date || '', cat: (e) => e.category || 'other', payer: (e) => e.paidBy || UNSET, method: (e) => (e.method === 'card' ? (e.cardName || '信用卡') : '現金') }[view]
    const m = new Map()
    list.forEach((e) => { const k = key(e); m.set(k, (m.get(k) || 0) + (e.twd || 0)) })
    if (view === 'cat' && extraTWD) m.set('_extra', extraTWD)
    let arr = [...m.entries()].map(([k, v]) => ({ k, v }))
    arr = view === 'day' ? arr.sort((a, b) => a.k.localeCompare(b.k)) : arr.sort((a, b) => b.v - a.v)
    return arr
  }, [list, view, extraTWD])
  const maxV = Math.max(1, ...groups.map((g) => g.v))
  const label = (k) => view === 'cat' ? (k === '_extra' ? '機票、保險等' : catOf(k).label) : view === 'day' ? (k ? `Day ${daysBetween(trip.startDate, k) + 1}・${fmtDate(k).slice(5)}` : '未填日期') : k

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase()
    return list.filter((e) => !f || [e.title, e.paidBy, e.cardName, catOf(e.category).label, e.note].join(' ').toLowerCase().includes(f))
  }, [list, filter])
  const byDate = useMemo(() => {
    const m = new Map()
    ;[...shown].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (a.order ?? 0) - (b.order ?? 0)).forEach((e) => {
      const k = e.date || ''
      if (!m.has(k)) m.set(k, [])
      m.get(k).push(e)
    })
    return [...m.entries()]
  }, [shown])

  const newExpense = () => setEditing({
    date: tripStatus(trip).kind === 'ongoing' ? todayStr() : trip.startDate, currency: baseCur, category: 'food', method: 'cash',
    paidBy: (people.find((p) => p === user.displayName) || '')
  })

  return (
    <>
      <header className="topbar" style={{ paddingBottom: 8 }}>
        <div>
          <a href={`#/trip/${trip.id}`} className="back"><Icon name="chevronLeft" size={18} />{trip.name}</a>
          <h1>記帳</h1>
        </div>
        <div className="row gap8">
          <button className="icon-btn" aria-label="記帳設定" onClick={() => setSettings(true)}><Icon name="gear" /></button>
          <button className="icon-btn dark" aria-label="記一筆" onClick={newExpense}><Icon name="plus" /></button>
        </div>
      </header>
      <main className="stack">
        <section className="card">
          <div className="small muted">總花費（換算台幣{includeExtra && extraTWD ? '，含機票、保險' : ''}）</div>
          <div className="big-num" style={{ margin: '2px 0 0' }}>≈ {money(totalTWD, 'TWD')}</div>
          {baseCur !== 'TWD' && <div className="small muted">當地花費 {money(totalForeign, baseCur)}・{list.length} 筆</div>}
          <div className="seg wide" style={{ margin: '14px 0 10px' }}>
            {[['cat', '類別'], ['day', '每天'], ['payer', '付款人'], ['method', '付款方式']].map(([id, t]) => <button key={id} className={view === id ? 'on' : ''} onClick={() => setView(id)}>{t}</button>)}
          </div>
          <div className="hbars">
            {groups.map((g) => (
              <div key={g.k} className="hbar">
                <span className="hbar-label">{label(g.k)}</span>
                <span className="hbar-track"><i style={{ width: `${(g.v / maxV) * 100}%` }} /></span>
                <b>{money(g.v, 'TWD')}</b>
              </div>
            ))}
            {groups.length === 0 && <p className="small muted" style={{ margin: 0 }}>還沒有花費。</p>}
          </div>
        </section>

        {trip.splitEnabled && <SplitCard trip={trip} list={list} people={people} />}
        <RateCard trip={trip} rates={rates} user={user} />

        <div className="searchbox"><Icon name="search" size={18} /><input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="搜尋項目、付款人、卡片" aria-label="搜尋花費" /></div>
        {expenses === null && <p className="small muted">讀取中…</p>}
        {byDate.map(([d, rows]) => (
          <section key={d} className="card exp-day">
            <div className="row between center-y exp-day-head">
              <b>{d ? `Day ${daysBetween(trip.startDate, d) + 1}・${fmtDate(d, true).slice(5)}` : '未填日期'}</b>
              <span className="small muted">≈ {money(rows.reduce((a, e) => a + (e.twd || 0), 0), 'TWD')}</span>
            </div>
            {rows.map((e) => (
              <button key={e.id} className="exp-row" onClick={() => setEditing(e)}>
                <span className="exp-icon"><Icon name={CAT_ICON[e.category] || 'dots'} size={16} /></span>
                <span className="flex1 exp-main">
                  <span className="exp-title">{e.title || catOf(e.category).label}</span>
                  <span className="small muted">{[catOf(e.category).label, e.paidBy, e.method === 'card' ? (e.cardName || '刷卡') : '現金'].filter(Boolean).join('・')}</span>
                </span>
                <span className="exp-amt">
                  <b>{money(e.amount, e.currency || baseCur)}</b>
                  {(e.currency || baseCur) !== 'TWD' && e.twd != null && <span className="small muted">≈ {money(e.twd, 'TWD')}</span>}
                </span>
              </button>
            ))}
          </section>
        ))}
        {includeExtra && (extra || []).length > 0 && (
          <section className="card exp-day">
            <div className="exp-day-head"><b>出發前的花費</b></div>
            {extra.map((x) => (
              <div key={x.id} className="exp-row static">
                <span className="exp-icon"><Icon name="plane" size={16} /></span>
                <span className="flex1 exp-title">{x.title}</span>
                <span className="exp-amt"><b>{money(x.amount, x.currency)}</b></span>
              </div>
            ))}
          </section>
        )}
      </main>
      {editing && <ExpenseForm trip={trip} e={editing} rates={rates} user={user} onClose={() => setEditing(null)} />}
      {settings && <MoneySettings trip={trip} user={user} expenses={expenses || []} onClose={() => setSettings(false)} />}
    </>
  )
}

/* ---------- 記一筆 / 修改 ---------- */
export function ExpenseForm({ trip, e, rates, user, onClose }) {
  const isNew = !e.id
  const n = Math.max(1, daysBetween(trip.startDate, trip.endDate || trip.startDate) + 1)
  const dates = Array.from({ length: n }, (_, i) => addDays(trip.startDate, i))
  const fam = useFamilyPeople()
  const people = tripPeople(trip, fam)
  const cards = trip.cards || []
  const [f, setF] = useState({ title: '', amount: '', currency: rates.curs[0] || 'TWD', category: 'food', method: 'cash', cardName: '', paidBy: '', date: dates[0], note: '', photo: '', ...e })
  const [confirmDel, setConfirmDel] = useState(false)
  const [err, setErr] = useState('')
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  const currencies = [...new Set([...rates.curs, 'TWD', f.currency, 'USD', 'EUR', 'JPY', 'KRW', 'HKD', 'SGD', 'THB', 'CNY'])].filter(Boolean)
  const twd = rates.toTWD(f.amount, f.currency)
  const save = async () => {
    if (!(Number(f.amount) > 0)) return setErr('請填金額')
    const { id, twd: _t, ...rest } = f
    const data = { ...rest, amount: Number(f.amount), title: f.title.trim(), day: dates.indexOf(f.date) + 1, cardName: f.method === 'card' ? f.cardName : '', updatedBy: user.email, updatedAt: serverTimestamp() }
    try {
      if (isNew) await addDoc(collection(db, 'trips', trip.id, 'expenses'), { ...data, createdBy: user.email, order: Date.now() % 1e7 })
      else await updateDoc(doc(db, 'trips', trip.id, 'expenses', e.id), data)
      onClose()
    } catch { setErr('儲存失敗，請檢查網路') }
  }
  const remove = async () => { await deleteDoc(doc(db, 'trips', trip.id, 'expenses', e.id)); onClose() }
  return (
    <Sheet title={isNew ? '記一筆' : '修改花費'} onClose={onClose}>
      <div className="row gap10">
        <label className="field flex1"><span>金額</span><input type="number" inputMode="decimal" value={f.amount} onChange={(ev) => set('amount', ev.target.value)} placeholder="0" autoFocus={isNew} style={{ fontSize: 22, fontWeight: 600 }} /></label>
        <label className="field w110"><span>幣別</span><select value={f.currency} onChange={(ev) => set('currency', ev.target.value)}>{currencies.map((c) => <option key={c}>{c}</option>)}</select></label>
      </div>
      {f.currency !== 'TWD' && Number(f.amount) > 0 && <p className="small muted" style={{ margin: 0 }}>≈ {twd == null ? '（還沒有匯率）' : money(twd, 'TWD')}</p>}
      <label className="field"><span>項目</span><input value={f.title} onChange={(ev) => set('title', ev.target.value)} placeholder="例如：午餐、JR 車票" /></label>
      <div className="field"><span>類別</span>
        <div className="chips">{CATS.map((c) => <button key={c.id} type="button" className={`chip ${f.category === c.id ? 'on' : ''}`} aria-pressed={f.category === c.id} onClick={() => set('category', c.id)}><Icon name={CAT_ICON[c.id]} size={14} /> {c.label}</button>)}</div>
      </div>
      <div className="field"><span>誰付的</span>
        {people.length === 0
          ? <p className="small muted" style={{ margin: 0 }}>到首頁右上角齒輪「設定」的「家庭成員」加入家人，就能選誰付的。</p>
          : <div className="chips">{people.map((p) => <button key={p} type="button" className={`chip ${f.paidBy === p ? 'on' : ''}`} aria-pressed={f.paidBy === p} onClick={() => set('paidBy', f.paidBy === p ? '' : p)}>{p}</button>)}</div>}
      </div>
      <div className="field"><span>付款方式</span>
        <div className="chips">
          <button type="button" className={`chip ${f.method === 'cash' ? 'on' : ''}`} aria-pressed={f.method === 'cash'} onClick={() => set('method', 'cash')}>現金</button>
          <button type="button" className={`chip ${f.method === 'card' && !f.cardName ? 'on' : ''}`} aria-pressed={f.method === 'card' && !f.cardName} onClick={() => setF({ ...f, method: 'card', cardName: '' })}>刷卡</button>
          {cards.map((c) => <button key={c} type="button" className={`chip ${f.method === 'card' && f.cardName === c ? 'on' : ''}`} aria-pressed={f.method === 'card' && f.cardName === c} onClick={() => setF({ ...f, method: 'card', cardName: c })}>{c}</button>)}
        </div>
      </div>
      <label className="field"><span>日期</span>
        <select value={f.date} onChange={(ev) => set('date', ev.target.value)}>{dates.map((d, i) => <option key={d} value={d}>Day {i + 1}・{fmtDate(d, true).slice(5)}</option>)}</select>
      </label>
      <div className="field"><span>收據照片（可不放）</span>
        <div className="row gap10 center-y">
          {f.photo && <img src={f.photo} alt="收據" className="cover-preview" />}
          <label className="btn small">{f.photo ? '換一張' : '拍照或選照片'}<input type="file" accept="image/*" hidden onChange={async (ev) => { const file = ev.target.files?.[0]; if (file) set('photo', await compressImage(file, 1000, 0.6)) }} /></label>
          {f.photo && <button type="button" className="btn small ghost" onClick={() => set('photo', '')}>移除</button>}
        </div>
      </div>
      <label className="field"><span>備註</span><input value={f.note} onChange={(ev) => set('note', ev.target.value)} /></label>
      {err && <p className="error">{err}</p>}
      <button className="btn primary wide" onClick={save}>儲存</button>
      {!isNew && <button className="btn ghost danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={16} />刪除這筆</button>}
      {confirmDel && <Confirm title="刪除這筆花費？" danger okText="刪除" message="刪除後無法復原。" onOk={remove} onCancel={() => setConfirmDel(false)} />}
    </Sheet>
  )
}

/* ---------- 記帳設定：成員、卡片、分帳 ---------- */
function MoneySettings({ trip, user, expenses, onClose }) {
  const fam = useFamilyPeople()
  const own = Array.isArray(trip.people) && trip.people.length ? trip.people : null
  const [people, setPeople] = useState(own || fam)            // 這趟同行的人
  const [extra, setExtra] = useState((own || []).filter((x) => !fam.includes(x))) // 這趟額外的人（例如朋友）
  useEffect(() => { if (!own) setPeople(fam) }, [fam.join('|')])
  const [cards, setCards] = useState(trip.cards || [])
  const [split, setSplit] = useState(!!trip.splitEnabled)
  const [splitWith, setSplitWith] = useState(trip.splitWith || own || fam)
  const [incl, setIncl] = useState(trip.includeExtra !== false)
  const [p, setP] = useState('')
  const [c, setC] = useState('')
  const allNames = [...new Set([...fam, ...extra, ...people])]
  const sameAsFam = fam.length > 0 && people.length === fam.length && fam.every((x) => people.includes(x))
  const toggleP = (x) => { if (people.includes(x)) setPeople(people.filter((y) => y !== x)); else { setPeople([...people, x]); setSplitWith([...splitWith, x]) } }
  const makeFamily = async () => { await saveFamilyPeople(people) }
  const save = async () => {
    await updateDoc(doc(db, 'trips', trip.id), {
      // 跟全家固定成員一樣 → 存成「跟著全家」，之後全家名單改了這趟也會跟著變
      people: sameAsFam ? null : people, cards, splitEnabled: split, splitWith: splitWith.filter((x) => people.includes(x)), includeExtra: incl, updatedBy: user.email
    })
    onClose()
  }
  const addP = () => { const v = p.trim(); if (v && !allNames.includes(v)) { setExtra([...extra, v]); setPeople([...people, v]); setSplitWith([...splitWith, v]) } setP('') }
  const addC = () => { const v = c.trim(); if (v && !cards.includes(v)) setCards([...cards, v]); setC('') }
  return (
    <Sheet title="記帳設定" onClose={onClose}>
      <div className="field"><span>這趟同行的人（點一下取消或加回）</span>
        {allNames.length === 0
          ? <p className="small muted" style={{ margin: 0 }}>還沒有全家固定成員，到首頁右上角齒輪「設定」的「家庭成員」加入，以後每趟旅程都會自動帶入。</p>
          : <div className="chips">{allNames.map((x) => <button key={x} type="button" className={`chip ${people.includes(x) ? 'on' : ''}`} aria-pressed={people.includes(x)} onClick={() => toggleP(x)}>{x}{!fam.includes(x) && <span className="tag">這趟</span>}</button>)}</div>}
        {fam.length === 0 && people.length > 0 && (
          <button type="button" className="btn small" onClick={makeFamily}>把「{people.join('、')}」設為全家固定成員</button>
        )}
        <div className="row gap8"><input className="flex1" value={p} onChange={(e) => setP(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addP()} placeholder="只有這趟的人，例如：朋友小明" aria-label="新增這趟的成員" /><button className="btn" onClick={addP}>加入</button></div>
        <span className="small muted">固定的家人請到首頁右上角齒輪「設定」修改。</span>
      </div>
      <div className="field"><span>信用卡暱稱（不要填卡號）</span>
        <div className="chips">{cards.map((x) => <span key={x} className="chip on removable">{x}<button aria-label={`移除 ${x}`} onClick={() => setCards(cards.filter((y) => y !== x))}><Icon name="close" size={14} /></button></span>)}</div>
        <div className="row gap8"><input className="flex1" value={c} onChange={(e) => setC(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addC()} placeholder="例如：國泰 CUBE" aria-label="新增信用卡暱稱" /><button className="btn" onClick={addC}>加入</button></div>
      </div>
      <label className="switch-label"><input type="checkbox" checked={incl} onChange={(e) => setIncl(e.target.checked)} />總花費包含機票、保險等出發前的花費</label>
      <label className="switch-label"><input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} />開啟分帳結算</label>
      {split && (
        <div className="field"><span>一起平分的人</span>
          {people.length === 0 ? <p className="small muted" style={{ margin: 0 }}>先在上面加入成員。</p> : (
            <div className="chips">{people.map((x) => <button key={x} type="button" className={`chip ${splitWith.includes(x) ? 'on' : ''}`} aria-pressed={splitWith.includes(x)} onClick={() => setSplitWith(splitWith.includes(x) ? splitWith.filter((y) => y !== x) : [...splitWith, x])}>{x}</button>)}</div>
          )}
        </div>
      )}
      <CurrencyFix trip={trip} user={user} expenses={expenses} />
      <button className="btn primary wide" onClick={save}>儲存</button>
    </Sheet>
  )
}

/* ---------- 修正幣別：把不是這趟旅程貨幣的花費，一次改成正確的幣別 ---------- */
function CurrencyFix({ trip, user, expenses }) {
  const curs = tripCurrencies(trip)
  const ok = new Set([...curs, 'TWD'])
  const wrong = Object.entries(expenses.reduce((m, e) => { const c = e.currency || '?'; if (!ok.has(c)) m[c] = (m[c] || 0) + 1; return m }, {}))
  const [to, setTo] = useState(curs[0] || 'TWD')
  const [ask, setAsk] = useState(null)
  const [done, setDone] = useState('')
  if (!wrong.length && !done) return null
  const run = async (from) => {
    const list = expenses.filter((e) => (e.currency || '?') === from)
    for (let i = 0; i < list.length; i += 400) {
      const b = writeBatch(db)
      list.slice(i, i + 400).forEach((e) => b.update(doc(db, 'trips', trip.id, 'expenses', e.id), { currency: to, updatedBy: user.email }))
      await b.commit()
    }
    setAsk(null)
    setDone(`已把 ${list.length} 筆從 ${from} 改成 ${to}。`)
  }
  return (
    <div className="field fix-box"><span>修正幣別</span>
      {wrong.map(([c, n]) => (
        <div key={c} className="stack gap8">
          <p className="small" style={{ margin: 0 }}>有 <b>{n} 筆</b>花費標成 <b>{c}</b>，但這趟旅程的貨幣是 {curs.join('、') || 'TWD'}。如果其實是當地貨幣，可以一次改過來（金額數字不變）。</p>
          <div className="row gap8 center-y">
            <span className="small">改成</span>
            <select value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 110 }}>{[...curs, 'TWD'].map((x) => <option key={x}>{x}</option>)}</select>
            <button className="btn small" onClick={() => setAsk(c)}>把 {n} 筆改成 {to}</button>
          </div>
        </div>
      ))}
      {done && <p className="ai-done" style={{ fontSize: 13 }}><Icon name="tick" size={15} />{done}</p>}
      {ask && <Confirm title="修正幣別？" okText="修改" message={`把 ${wrong.find(([c]) => c === ask)?.[1]} 筆花費的幣別從 ${ask} 改成 ${to}，金額數字不變。`} onOk={() => run(ask)} onCancel={() => setAsk(null)} />}
    </div>
  )
}

/* ---------- 分帳：誰要給誰多少 ---------- */
export function settle(list, members) {
  const paid = Object.fromEntries(members.map((m) => [m, 0]))
  let total = 0
  list.forEach((e) => { if (e.twd != null && members.includes(e.paidBy)) { paid[e.paidBy] += e.twd; total += e.twd } })
  const share = members.length ? total / members.length : 0
  const bal = members.map((m) => ({ m, v: paid[m] - share }))
  const debt = bal.filter((b) => b.v < -0.5).map((b) => ({ ...b, v: -b.v })).sort((a, b) => b.v - a.v)
  const cred = bal.filter((b) => b.v > 0.5).sort((a, b) => b.v - a.v)
  const moves = []
  let i = 0, j = 0
  while (i < debt.length && j < cred.length) {
    const x = Math.min(debt[i].v, cred[j].v)
    moves.push({ from: debt[i].m, to: cred[j].m, amount: x })
    debt[i].v -= x; cred[j].v -= x
    if (debt[i].v < 0.5) i++
    if (cred[j].v < 0.5) j++
  }
  return { paid, total, share, moves }
}

function SplitCard({ trip, list, people }) {
  const members = (trip.splitWith || people).filter((x) => people.includes(x))
  if (members.length < 2) return <section className="card"><h2 className="card-title">分帳結算</h2><p className="small muted" style={{ margin: 0 }}>到右上角齒輪「設定」選至少兩位一起平分的人。</p></section>
  const s = settle(list, members)
  const unassigned = list.filter((e) => !members.includes(e.paidBy)).length
  return (
    <section className="card">
      <h2 className="card-title">分帳結算</h2>
      <div className="small muted">{members.length} 人平分 {money(s.total, 'TWD')}，每人 {money(s.share, 'TWD')}</div>
      <div className="split-paid">{members.map((m) => <div key={m}><span>{m} 付了</span><b>{money(s.paid[m], 'TWD')}</b></div>)}</div>
      {s.moves.length === 0 ? <p className="small" style={{ margin: '8px 0 0' }}>大家付的一樣多，不用找錢。</p> : (
        <ul className="moves">{s.moves.map((mv, i) => <li key={i}><b>{mv.from}</b> 給 <b>{mv.to}</b><span className="flex1" /><b>{money(mv.amount, 'TWD')}</b></li>)}</ul>
      )}
      {unassigned > 0 && <p className="small muted" style={{ margin: '8px 0 0' }}>有 {unassigned} 筆沒有選「誰付的」，沒有算進分帳。</p>}
    </section>
  )
}
