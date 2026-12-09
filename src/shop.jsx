import { useMemo, useState } from 'react'
import { collection, doc, addDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase.js'
import { Icon } from './icons.jsx'
import { Sheet, Confirm } from './ui.jsx'
import { useSub } from './home.jsx'
import { useRates, RateCard } from './rates.jsx'
import { ExpenseForm } from './money.jsx'
import { money, compressImage, todayStr, tripStatus } from './util.js'

export function TripShop({ trip, user }) {
  const items = useSub(trip.id, 'shopping')
  const rates = useRates(trip)
  const cur = rates.curs[0] || 'TWD'
  const [filter, setFilter] = useState('all')
  const [editing, setEditing] = useState(null)
  const [toExpense, setToExpense] = useState(null)

  const all = items || []
  const bought = all.filter((x) => x.bought)
  const shown = useMemo(() => all
    .filter((x) => filter === 'all' || (filter === 'todo' ? !x.bought : x.bought))
    .sort((a, b) => (a.bought ? 1 : 0) - (b.bought ? 1 : 0) || (a.store || '').localeCompare(b.store || '') || (a.order ?? 0) - (b.order ?? 0)), [items, filter])
  const est = all.reduce((a, x) => a + (rates.toTWD((Number(x.price) || 0) * (Number(x.qty) || 1), x.currency || cur) || 0), 0)
  const spent = bought.reduce((a, x) => a + (rates.toTWD((Number(x.price) || 0) * (Number(x.qty) || 1), x.currency || cur) || 0), 0)

  const upd = (x, data) => updateDoc(doc(db, 'trips', trip.id, 'shopping', x.id), { ...data, updatedBy: user.email })
  const toggle = (x) => upd(x, { bought: !x.bought, boughtBy: !x.bought ? user.email : '' })
  const qty = (x, d) => upd(x, { qty: Math.max(1, (Number(x.qty) || 1) + d) })

  return (
    <>
      <header className="topbar" style={{ paddingBottom: 8 }}>
        <div>
          <a href={`#/trip/${trip.id}`} className="back"><Icon name="chevronLeft" size={18} />{trip.name}</a>
          <h1>購物清單</h1>
        </div>
        <button className="icon-btn dark" aria-label="新增想買的東西" onClick={() => setEditing({ currency: cur, qty: 1 })}><Icon name="plus" /></button>
      </header>
      <main className="stack">
        <RateCard trip={trip} rates={rates} user={user} />
        <section className="card shop-sum">
          <div><span className="small muted">已買</span><b>{bought.length} / {all.length}</b></div>
          <div><span className="small muted">預估總額</span><b>≈ {money(est, 'TWD')}</b></div>
          <div><span className="small muted">已買金額</span><b>≈ {money(spent, 'TWD')}</b></div>
        </section>
        <div className="seg wide">
          {[['all', '全部'], ['todo', '還沒買'], ['done', '已買']].map(([id, t]) => <button key={id} className={filter === id ? 'on' : ''} onClick={() => setFilter(id)}>{t}</button>)}
        </div>
        {items === null && <p className="small muted">讀取中…</p>}
        {items && shown.length === 0 && <div className="card soon small"><p className="muted" style={{ margin: 0 }}>{all.length ? '這裡沒有東西。' : '還沒有想買的東西，按右上角「+」新增。'}</p></div>}
        {shown.length > 0 && (
          <section className="card shop-list">
            {shown.map((x) => (
              <div key={x.id} className={`shop-row ${x.bought ? 'done' : ''}`}>
                <button className={`check ${x.bought ? 'on' : ''}`} role="checkbox" aria-checked={!!x.bought} aria-label={`${x.name} ${x.bought ? '已買' : '還沒買'}`} onClick={() => toggle(x)}>{x.bought && <Icon name="tick" size={16} />}</button>
                {x.photo && <img className="shop-thumb" src={x.photo} alt="" />}
                <button className="flex1 shop-main" onClick={() => setEditing(x)}>
                  <span className="shop-name">{x.name}</span>
                  <span className="small muted">{[x.store, x.price ? `${money(x.price, x.currency || cur)}${(Number(x.qty) || 1) > 1 ? ` × ${x.qty}` : ''}` : '', x.forWho].filter(Boolean).join('・')}</span>
                </button>
                <div className="stepper">
                  <button aria-label={`${x.name} 數量減一`} disabled={(Number(x.qty) || 1) <= 1} onClick={() => qty(x, -1)}><Icon name="minus" size={14} /></button>
                  <span aria-live="polite">{Number(x.qty) || 1}</span>
                  <button aria-label={`${x.name} 數量加一`} onClick={() => qty(x, 1)}><Icon name="plus" size={14} /></button>
                </div>
              </div>
            ))}
          </section>
        )}
      </main>
      {editing && <ShopForm trip={trip} x={editing} cur={cur} rates={rates} user={user} onClose={() => setEditing(null)}
        onExpense={(x) => { setEditing(null); setToExpense({ title: x.name, amount: (Number(x.price) || 0) * (Number(x.qty) || 1) || '', currency: x.currency || cur, category: 'shopping', method: 'card', date: tripStatus(trip).kind === 'ongoing' ? todayStr() : trip.startDate }) }} />}
      {toExpense && <ExpenseForm trip={trip} e={toExpense} rates={rates} user={user} onClose={() => setToExpense(null)} />}
    </>
  )
}

function ShopForm({ trip, x, cur, rates, user, onClose, onExpense }) {
  const isNew = !x.id
  const [f, setF] = useState({ name: '', qty: 1, price: '', currency: cur, store: '', forWho: '', photo: '', note: '', bought: false, ...x })
  const [confirmDel, setConfirmDel] = useState(false)
  const [err, setErr] = useState('')
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  const currencies = [...new Set([...rates.curs, 'TWD', f.currency])]
  const save = async () => {
    if (!f.name.trim()) { setErr('請填名稱'); return null }
    const { id, ...rest } = f
    const data = { ...rest, name: f.name.trim(), qty: Number(f.qty) || 1, price: f.price === '' ? '' : Number(f.price), updatedBy: user.email, updatedAt: serverTimestamp() }
    if (isNew) await addDoc(collection(db, 'trips', trip.id, 'shopping'), { ...data, order: Date.now() % 1e7, createdBy: user.email })
    else await updateDoc(doc(db, 'trips', trip.id, 'shopping', x.id), data)
    return data
  }
  const remove = async () => { await deleteDoc(doc(db, 'trips', trip.id, 'shopping', x.id)); onClose() }
  return (
    <Sheet title={isNew ? '新增想買的' : '編輯'} onClose={onClose}>
      <label className="field"><span>名稱</span><input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="例如：合利他命 EX PLUS" /></label>
      <div className="row gap10">
        <label className="field w90"><span>數量</span><input type="number" inputMode="numeric" min="1" value={f.qty} onChange={(e) => set('qty', e.target.value)} /></label>
        <label className="field flex1"><span>單價（預估）</span><input type="number" inputMode="decimal" value={f.price} onChange={(e) => set('price', e.target.value)} /></label>
        <label className="field w90"><span>幣別</span><select value={f.currency} onChange={(e) => set('currency', e.target.value)}>{currencies.map((c) => <option key={c}>{c}</option>)}</select></label>
      </div>
      {Number(f.price) > 0 && f.currency !== 'TWD' && <p className="small muted" style={{ margin: 0 }}>≈ {money(rates.toTWD(Number(f.price) * (Number(f.qty) || 1), f.currency) || 0, 'TWD')}</p>}
      <label className="field"><span>哪裡買</span><input value={f.store} onChange={(e) => set('store', e.target.value)} placeholder="例如：松本清、唐吉訶德" /></label>
      <label className="field"><span>幫誰買</span><input value={f.forWho} onChange={(e) => set('forWho', e.target.value)} placeholder="例如：阿嬤" /></label>
      <div className="field"><span>照片（可不放）</span>
        <div className="row gap10 center-y">
          {f.photo && <img src={f.photo} alt="照片預覽" className="cover-preview" />}
          <label className="btn small">{f.photo ? '換一張' : '選照片'}<input type="file" accept="image/*" hidden onChange={async (e) => { const file = e.target.files?.[0]; if (file) set('photo', await compressImage(file, 700, 0.7)) }} /></label>
          {f.photo && <button type="button" className="btn small ghost" onClick={() => set('photo', '')}>移除</button>}
        </div>
      </div>
      <label className="field"><span>備註</span><input value={f.note} onChange={(e) => set('note', e.target.value)} /></label>
      <label className="switch-label"><input type="checkbox" checked={!!f.bought} onChange={(e) => set('bought', e.target.checked)} />已經買了</label>
      {err && <p className="error">{err}</p>}
      <button className="btn primary wide" onClick={async () => { if (await save()) onClose() }}>儲存</button>
      <button className="btn wide" onClick={async () => { const d = await save(); if (d) onExpense({ ...f, ...d }) }}><Icon name="wallet" size={16} />儲存並記到帳上</button>
      {!isNew && <button className="btn ghost danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={16} />刪除</button>}
      {confirmDel && <Confirm title="刪除？" danger okText="刪除" message={`「${f.name}」會從清單刪除。`} onOk={remove} onCancel={() => setConfirmDel(false)} />}
    </Sheet>
  )
}
