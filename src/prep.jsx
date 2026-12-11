import { useFamilyPeople, tripPeople } from './family.js'
import { useDragSort } from './dragsort.js'
import { useEffect, useMemo, useState } from 'react'
import { collection, doc, addDoc, updateDoc, deleteDoc, writeBatch, onSnapshot, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase.js'
import { Icon } from './icons.jsx'
import { Sheet, Confirm } from './ui.jsx'
import { useSub } from './home.jsx'
import { BUILTIN, PACK_CATS } from './templates.js'
import { fmtDate, todayStr, daysBetween } from './util.js'

const SHARED = '共用'

function useTemplates() {
  const [list, setList] = useState([])
  useEffect(() => onSnapshot(collection(db, 'templates'), (s) => setList(s.docs.map((d) => ({ id: d.id, custom: true, ...d.data() }))), () => setList([])), [])
  return list
}

export function TripPrep({ trip, user }) {
  const [tab, setTab] = useState(() => sessionStorage.getItem(`prep_${trip.id}`) || 'todo')
  const pick = (t) => { setTab(t); try { sessionStorage.setItem(`prep_${trip.id}`, t) } catch { /* 忽略 */ } }
  const todos = useSub(trip.id, 'todos')
  const packing = useSub(trip.id, 'packing')
  const fam = useFamilyPeople()
  const people = tripPeople(trip, fam)
  return (
    <>
      <header className="topbar" style={{ paddingBottom: 8 }}>
        <div>
          <a href={`#/trip/${trip.id}`} className="back"><Icon name="chevronLeft" size={18} />{trip.name}</a>
          <h1>旅行準備</h1>
        </div>
      </header>
      <div className="seg wide" role="tablist" style={{ marginBottom: 14 }}>
        {[['todo', '待辦'], ['pack', '行李'], ['tpl', '常用清單']].map(([id, t]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => pick(id)}>{t}</button>
        ))}
      </div>
      {tab === 'todo' && <Todos trip={trip} todos={todos} people={people} user={user} />}
      {tab === 'pack' && <Packing trip={trip} packing={packing} people={people} user={user} />}
      {tab === 'tpl' && <Templates trip={trip} packing={packing} todos={todos} people={people} user={user} goTo={pick} />}
    </>
  )
}

/* ---------- 待辦 ---------- */
function Todos({ trip, todos, people, user }) {
  const [text, setText] = useState('')
  const [editing, setEditing] = useState(null)
  const [showDone, setShowDone] = useState(false)
  const col = collection(db, 'trips', trip.id, 'todos')
  // 順序：按照拖拉排好的順序（新加的排最後）
  const pending = (todos || []).filter((t) => !t.done).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const done = (todos || []).filter((t) => t.done)
  const add = async (e) => {
    e.preventDefault()
    const v = text.trim()
    if (!v) return
    setText('')
    await addDoc(col, { text: v, due: '', assignee: '', done: false, order: Date.now() % 1e7, createdBy: user.email })
  }
  const toggle = (t) => updateDoc(doc(col, t.id), { done: !t.done, doneBy: !t.done ? user.email : '' })
  const reorder = async (from, to) => {
    const a = [...pending]
    const [m] = a.splice(from, 1)
    a.splice(to, 0, m)
    const b = writeBatch(db)
    a.forEach((t, i) => { if (t.order !== (i + 1) * 10) b.update(doc(col, t.id), { order: (i + 1) * 10 }) })
    await b.commit()
  }
  const ds = useDragSort(pending.length, reorder)
  const today = todayStr()
  const dueLabel = (d) => {
    if (!d) return ''
    const n = daysBetween(today, d)
    return n < 0 ? `過期 ${-n} 天` : n === 0 ? '今天' : n === 1 ? '明天' : fmtDate(d).slice(5)
  }

  return (
    <main className="stack">
      <form className="quick-add" onSubmit={add}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="新增待辦，例如：辦網卡" aria-label="新增待辦" />
        <button className="icon-btn dark" aria-label="加入"><Icon name="plus" /></button>
      </form>
      {todos === null && <p className="small muted">讀取中…</p>}
      {todos && pending.length === 0 && <div className="card soon small"><p className="muted" style={{ margin: 0 }}>{done.length ? '全部完成了！' : '還沒有待辦。也可以到「常用清單」套用「出國」範本，一次加入常見的出發前待辦。'}</p></div>}
      {pending.length > 0 && (
        <section className="card list-card">
          {pending.map((t, i) => {
            const rp = ds.rowProps(i)
            return (
            <div key={t.id} ref={rp.ref} style={rp.style} className={`shop-row sortable ${rp.className}`}>
              <button className="check" role="checkbox" aria-checked="false" aria-label={`完成：${t.text}`} onClick={() => toggle(t)} />
              <button className="flex1 row-body" onClick={() => setEditing(t)}>
                <span className="shop-name">{t.text}</span>
                {(t.due || t.assignee) && (
                  <span className="small muted">
                    {t.due && <span className={daysBetween(today, t.due) < 0 ? 'overdue' : ''}>{dueLabel(t.due)}</span>}
                    {t.due && t.assignee ? '・' : ''}{t.assignee}
                  </span>
                )}
              </button>
              {pending.length > 1 && (
                <span className="row-grip" {...ds.handleProps(i)} role="button" tabIndex={0} aria-label={`按住拖拉，調整「${t.text}」的順序`}><Icon name="grip" size={18} /></span>
              )}
            </div>
            )
          })}
        </section>
      )}
      {done.length > 0 && (
        <section className="card list-card">
          <button className="row between center-y collapse-head" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>
            <span className="small muted">已完成 {done.length}</span><Icon name={showDone ? 'chevronUp' : 'chevronDown'} size={18} />
          </button>
          {showDone && done.map((t) => (
            <div key={t.id} className="shop-row done">
              <button className="check on" role="checkbox" aria-checked="true" aria-label={`取消完成：${t.text}`} onClick={() => toggle(t)}><Icon name="tick" size={16} /></button>
              <button className="flex1 row-body" onClick={() => setEditing(t)}><span className="shop-name">{t.text}</span>{t.assignee && <span className="small muted">{t.assignee}</span>}</button>
            </div>
          ))}
        </section>
      )}
      {editing && <TodoForm trip={trip} t={editing} people={people} onClose={() => setEditing(null)} />}
    </main>
  )
}

function TodoForm({ trip, t, people, onClose }) {
  const [f, setF] = useState({ text: '', due: '', assignee: '', note: '', ...t })
  const [confirmDel, setConfirmDel] = useState(false)
  const ref = doc(db, 'trips', trip.id, 'todos', t.id)
  const save = async () => { if (!f.text.trim()) return; await updateDoc(ref, { text: f.text.trim(), due: f.due, assignee: f.assignee, note: f.note || '' }); onClose() }
  return (
    <Sheet title="編輯待辦" onClose={onClose}>
      <label className="field"><span>事項</span><input value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></label>
      <label className="field"><span>期限（可不填）</span><input type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></label>
      <div className="field"><span>指派給</span>
        {people.length === 0
          ? <p className="small muted" style={{ margin: 0 }}>還沒有成員。可以到「記帳」右上角齒輪的「成員」加入家人。</p>
          : <div className="chips">{people.map((p) => <button key={p} type="button" className={`chip ${f.assignee === p ? 'on' : ''}`} aria-pressed={f.assignee === p} onClick={() => setF({ ...f, assignee: f.assignee === p ? '' : p })}>{p}</button>)}</div>}
      </div>
      <label className="field"><span>備註</span><input value={f.note || ''} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      <button className="btn primary wide" onClick={save}>儲存</button>
      <button className="btn ghost danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={16} />刪除</button>
      {confirmDel && <Confirm title="刪除待辦？" danger okText="刪除" message={`「${f.text}」會被刪除。`} onOk={async () => { await deleteDoc(ref); onClose() }} onCancel={() => setConfirmDel(false)} />}
    </Sheet>
  )
}

/* ---------- 行李 ---------- */
function Packing({ trip, packing, people, user }) {
  const owners = [SHARED, ...people]
  const [owner, setOwner] = useState(() => sessionStorage.getItem(`packowner_${trip.id}`) || 'all')
  const pickOwner = (o) => { setOwner(o); try { sessionStorage.setItem(`packowner_${trip.id}`, o) } catch { /* 忽略 */ } }
  const [name, setName] = useState('')
  const [cat, setCat] = useState('衣物')
  const [editing, setEditing] = useState(null)
  const col = collection(db, 'trips', trip.id, 'packing')
  const shown = (packing || []).filter((x) => owner === 'all' || (x.owner || SHARED) === owner)
  const packed = shown.filter((x) => x.packed).length
  const cats = [...PACK_CATS, ...new Set(shown.map((x) => x.category).filter((c) => c && !PACK_CATS.includes(c)))]
  const add = async (e) => {
    e.preventDefault()
    const v = name.trim()
    if (!v) return
    setName('')
    await addDoc(col, { name: v, category: cat, qty: 1, owner: owner === 'all' ? SHARED : owner, packed: false, order: Date.now() % 1e7, createdBy: user.email })
  }
  const toggle = (x) => updateDoc(doc(col, x.id), { packed: !x.packed })

  return (
    <main className="stack">
      <div className="chips scroll">
        {['all', ...owners].map((o) => <button key={o} className={`chip ${owner === o ? 'on' : ''}`} aria-pressed={owner === o} onClick={() => pickOwner(o)}>{o === 'all' ? '全部' : o}</button>)}
      </div>
      {people.length === 0 && <p className="small muted" style={{ margin: 0 }}>想每人各一份？到首頁右上角齒輪「設定」的「家庭成員」加入家人，這裡就會出現每個人的分頁。</p>}

      {shown.length > 0 && (
        <section className="card">
          <div className="row between center-y"><b>打包進度</b><span className="small muted">{packed} / {shown.length}</span></div>
          <div className="progress"><i style={{ width: `${(packed / shown.length) * 100}%` }} /></div>
        </section>
      )}

      <form className="quick-add" onSubmit={add}>
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="分類" style={{ width: 92, flex: 'none' }}>{PACK_CATS.map((c) => <option key={c}>{c}</option>)}</select>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`加到「${owner === 'all' ? SHARED : owner}」的行李`} aria-label="新增行李" />
        <button className="icon-btn dark" aria-label="加入"><Icon name="plus" /></button>
      </form>

      {packing === null && <p className="small muted">讀取中…</p>}
      {packing && shown.length === 0 && <div className="card soon small"><p className="muted" style={{ margin: 0 }}>還沒有行李。可以到「常用清單」一鍵套用範本，例如「基本旅行」「冬季旅行」。</p></div>}

      {cats.map((c) => {
        const rows = shown.filter((x) => (x.category || '其他') === c)
        if (!rows.length) return null
        return <PackCat key={c} cat={c} rows={rows} col={col} owner={owner} toggle={toggle} onEdit={setEditing} />
      })}
      {editing && <PackForm trip={trip} x={editing} owners={owners} onClose={() => setEditing(null)} />}
    </main>
  )
}

/* 一個分類的行李：還沒打包的可以拖拉排序，打包好的排在最下面 */
function PackCat({ cat, rows, col, owner, toggle, onEdit }) {
  const todo = rows.filter((x) => !x.packed).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const done = rows.filter((x) => x.packed).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const reorder = async (from, to) => {
    const a = [...todo]
    const [m] = a.splice(from, 1)
    a.splice(to, 0, m)
    const b = writeBatch(db)
    a.forEach((x, i) => { if (x.order !== (i + 1) * 10) b.update(doc(col, x.id), { order: (i + 1) * 10 }) })
    await b.commit()
  }
  const ds = useDragSort(todo.length, reorder)
  const row = (x, i) => {
    const rp = x.packed ? null : ds.rowProps(i)
    return (
      <div key={x.id} ref={rp?.ref} style={rp?.style} className={`shop-row ${x.packed ? 'done' : 'sortable'} ${rp?.className || ''}`}>
        <button className={`check ${x.packed ? 'on' : ''}`} role="checkbox" aria-checked={!!x.packed} aria-label={`${x.name} ${x.packed ? '已打包' : '還沒打包'}`} onClick={() => toggle(x)}>{x.packed && <Icon name="tick" size={16} />}</button>
        <button className="flex1 row-body" onClick={() => onEdit(x)}>
          <span className="shop-name">{x.name}{x.qty > 1 ? ` ×${x.qty}` : ''}</span>
          {owner === 'all' && <span className="small muted">{x.owner || SHARED}</span>}
        </button>
        {!x.packed && todo.length > 1 && (
          <span className="row-grip" {...ds.handleProps(i)} role="button" tabIndex={0} aria-label={`按住拖拉，調整「${x.name}」的順序`}><Icon name="grip" size={18} /></span>
        )}
      </div>
    )
  }
  return (
    <section className="card list-card">
      <div className="row between center-y cat-head"><b>{cat}</b><span className="small muted">{done.length}/{rows.length}</span></div>
      {todo.map((x, i) => row(x, i))}
      {done.map((x) => row(x, -1))}
    </section>
  )
}

function PackForm({ trip, x, owners, onClose }) {
  const [f, setF] = useState({ name: '', category: '其他', qty: 1, owner: SHARED, note: '', ...x })
  const [confirmDel, setConfirmDel] = useState(false)
  const ref = doc(db, 'trips', trip.id, 'packing', x.id)
  const save = async () => { if (!f.name.trim()) return; await updateDoc(ref, { name: f.name.trim(), category: f.category, qty: Number(f.qty) || 1, owner: f.owner, note: f.note || '' }); onClose() }
  return (
    <Sheet title="編輯行李" onClose={onClose}>
      <label className="field"><span>名稱</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <div className="row gap10">
        <label className="field flex1"><span>分類</span><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{[...new Set([...PACK_CATS, f.category])].map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="field w90"><span>數量</span><input type="number" min="1" inputMode="numeric" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></label>
      </div>
      <div className="field"><span>誰的</span><div className="chips">{owners.map((o) => <button key={o} type="button" className={`chip ${f.owner === o ? 'on' : ''}`} aria-pressed={f.owner === o} onClick={() => setF({ ...f, owner: o })}>{o}</button>)}</div></div>
      <label className="field"><span>備註</span><input value={f.note || ''} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      <button className="btn primary wide" onClick={save}>儲存</button>
      <button className="btn ghost danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={16} />刪除</button>
      {confirmDel && <Confirm title="刪除這樣行李？" danger okText="刪除" message={`「${f.name}」會被刪除。`} onOk={async () => { await deleteDoc(ref); onClose() }} onCancel={() => setConfirmDel(false)} />}
    </Sheet>
  )
}

/* ---------- 常用清單範本 ---------- */
function Templates({ trip, packing, todos, people, user, goTo }) {
  const custom = useTemplates()
  const [applying, setApplying] = useState(null)
  const [saving, setSaving] = useState(false)
  const [del, setDel] = useState(null)
  const all = [...custom, ...BUILTIN]
  return (
    <main className="stack">
      <p className="small muted" style={{ margin: 0 }}>按「套用」把範本加進這趟旅程的行李或待辦。重複的東西不會加兩次。</p>
      {all.map((t) => (
        <section key={t.id} className="card tpl-card">
          <div className="flex1">
            <div className="trip-name">{t.name}{t.custom && <span className="tag">我們的</span>}</div>
            <div className="small muted">{t.desc ? `${t.desc}・` : ''}行李 {(t.items || []).length} 樣{(t.todos || []).length ? `・待辦 ${t.todos.length} 項` : ''}</div>
          </div>
          {t.custom && <button className="icon-btn plain" aria-label={`刪除範本 ${t.name}`} onClick={() => setDel(t)}><Icon name="trash" size={17} /></button>}
          <button className="btn small" onClick={() => setApplying(t)}>套用</button>
        </section>
      ))}
      <button className="btn dashed" onClick={() => setSaving(true)}><Icon name="plus" size={16} />把目前的行李存成範本</button>
      {applying && <ApplySheet trip={trip} t={applying} packing={packing} todos={todos} people={people} user={user} onClose={() => setApplying(null)} goTo={goTo} />}
      {saving && <SaveTemplate packing={packing} todos={todos} people={people} user={user} onClose={() => setSaving(false)} />}
      {del && <Confirm title="刪除範本？" danger okText="刪除" message={`範本「${del.name}」會被刪除，已經套用到旅程的東西不受影響。`} onOk={async () => { await deleteDoc(doc(db, 'templates', del.id)); setDel(null) }} onCancel={() => setDel(null)} />}
    </main>
  )
}

function ApplySheet({ trip, t, packing, todos, people, user, onClose, goTo }) {
  const owners = [SHARED, ...people]
  const [owner, setOwner] = useState(SHARED)
  const [withItems, setWithItems] = useState((t.items || []).length > 0)
  const [withTodos, setWithTodos] = useState((t.todos || []).length > 0)
  const [result, setResult] = useState(null)
  const apply = async () => {
    const have = new Set((packing || []).filter((x) => (x.owner || SHARED) === owner).map((x) => x.name))
    const haveTodo = new Set((todos || []).map((x) => x.text))
    const items = withItems ? (t.items || []).filter((x) => !have.has(x.name)) : []
    const tds = withTodos ? (t.todos || []).filter((x) => !haveTodo.has(x)) : []
    const b = writeBatch(db)
    const base = Date.now() % 1e7
    items.forEach((x, i) => b.set(doc(collection(db, 'trips', trip.id, 'packing')), { name: x.name, category: x.category || '其他', qty: x.qty || 1, owner, packed: false, order: base + i, createdBy: user.email }))
    tds.forEach((x, i) => b.set(doc(collection(db, 'trips', trip.id, 'todos')), { text: x, due: '', assignee: '', done: false, order: base + i, createdBy: user.email }))
    await b.commit()
    setResult({ items: items.length, todos: tds.length, skipped: (withItems ? (t.items || []).length - items.length : 0) + (withTodos ? (t.todos || []).length - tds.length : 0) })
  }
  return (
    <Sheet title={`套用「${t.name}」`} onClose={onClose}>
      {result ? (
        <>
          <p style={{ margin: 0 }}>已加入行李 {result.items} 樣、待辦 {result.todos} 項。{result.skipped ? `有 ${result.skipped} 樣原本就有，沒有重複加。` : ''}</p>
          <div className="row gap10">
            <button className="btn flex1" onClick={onClose}>關閉</button>
            <button className="btn primary flex1" onClick={() => { onClose(); goTo(result.items ? 'pack' : 'todo') }}>去看{result.items ? '行李' : '待辦'}</button>
          </div>
        </>
      ) : (
        <>
          {(t.items || []).length > 0 && <label className="switch-label"><input type="checkbox" checked={withItems} onChange={(e) => setWithItems(e.target.checked)} />加入行李（{t.items.length} 樣）</label>}
          {withItems && (
            <div className="field"><span>加到誰的行李</span>
              <div className="chips">{owners.map((o) => <button key={o} type="button" className={`chip ${owner === o ? 'on' : ''}`} aria-pressed={owner === o} onClick={() => setOwner(o)}>{o}</button>)}</div>
            </div>
          )}
          {(t.todos || []).length > 0 && <label className="switch-label"><input type="checkbox" checked={withTodos} onChange={(e) => setWithTodos(e.target.checked)} />加入待辦（{t.todos.length} 項）</label>}
          <details className="small">
            <summary className="muted">看範本內容</summary>
            <p style={{ whiteSpace: 'pre-line' }}>{(t.items || []).map((x) => `${x.category}｜${x.name}${x.qty > 1 ? ` ×${x.qty}` : ''}`).join('\n')}{(t.todos || []).length ? `\n\n待辦：\n${t.todos.join('\n')}` : ''}</p>
          </details>
          <button className="btn primary wide" disabled={!withItems && !withTodos} onClick={apply}>套用</button>
        </>
      )}
    </Sheet>
  )
}

function SaveTemplate({ packing, todos, people, user, onClose }) {
  const owners = [SHARED, ...people]
  const [name, setName] = useState('')
  const [owner, setOwner] = useState('all')
  const [withTodos, setWithTodos] = useState(false)
  const [err, setErr] = useState('')
  const items = (packing || []).filter((x) => owner === 'all' || (x.owner || SHARED) === owner)
  const uniq = [...new Map(items.map((x) => [x.name, { name: x.name, category: x.category || '其他', qty: Number(x.qty) || 1 }])).values()]
  const save = async () => {
    if (!name.trim()) return setErr('請幫範本取個名字')
    if (!uniq.length && !withTodos) return setErr('目前沒有行李可以存')
    await addDoc(collection(db, 'templates'), { name: name.trim(), desc: '', items: uniq, todos: withTodos ? [...new Set((todos || []).map((x) => x.text))] : [], createdBy: user.email, createdAt: serverTimestamp() })
    onClose()
  }
  return (
    <Sheet title="存成範本" onClose={onClose}>
      <label className="field"><span>範本名稱</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：我家冬天" autoFocus /></label>
      <div className="field"><span>要存誰的行李</span>
        <div className="chips">{['all', ...owners].map((o) => <button key={o} type="button" className={`chip ${owner === o ? 'on' : ''}`} aria-pressed={owner === o} onClick={() => setOwner(o)}>{o === 'all' ? '全部' : o}</button>)}</div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>會存 {uniq.length} 樣行李（不含打包狀態）。範本全家共用，每趟旅程都能套用。</p>
      {(todos || []).length > 0 && <label className="switch-label"><input type="checkbox" checked={withTodos} onChange={(e) => setWithTodos(e.target.checked)} />也存這趟的待辦（{todos.length} 項）</label>}
      {err && <p className="error">{err}</p>}
      <button className="btn primary wide" onClick={save}>存成範本</button>
    </Sheet>
  )
}
