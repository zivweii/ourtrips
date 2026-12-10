import { useFamilyPeople, tripPeople } from './family.js'
import { useState } from 'react'
import { getAI, getGenerativeModel, GoogleAIBackend, Schema } from 'firebase/ai'
import { collection, addDoc, writeBatch, doc, serverTimestamp } from 'firebase/firestore'
import { app, db } from './firebase.js'
import { byCode } from './countries.js'
import { Icon } from './icons.jsx'
import { Sheet } from './ui.jsx'
import { useSub } from './home.jsx'
import { PACK_CATS } from './templates.js'
import { compressImage, daysBetween, fmtDate } from './util.js'

// 免費版可用的模型：先用第一個，不能用就換下一個
const MODELS = ['gemini-3.6-flash', 'gemini-3.5-flash-lite']
export const DAILY_LIMIT = 60

let ai = null
function model(name, schema) {
  if (!ai) ai = getAI(app, { backend: new GoogleAIBackend() })
  return getGenerativeModel(ai, {
    model: name,
    generationConfig: schema ? { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.2 } : { temperature: 0.4 }
  })
}

export function useCount() {
  const key = `ai_${new Date().toDateString()}`
  const get = () => { try { return Number(localStorage.getItem(key) || 0) } catch { return 0 } }
  const bump = () => { try { localStorage.setItem(key, String(get() + 1)) } catch { /* 忽略 */ } }
  return { get, bump }
}

export async function ask(parts, schema) {
  let lastErr
  for (const name of MODELS) {
    try {
      const res = await model(name, schema).generateContent(parts)
      const text = res.response.text()
      return schema ? JSON.parse(text) : text
    } catch (e) {
      lastErr = e
      const msg = String(e?.message || e)
      if (!/not found|404|not supported|unavailable/i.test(msg)) break
    }
  }
  throw lastErr
}

export function friendly(e) {
  const msg = String(e?.message || e)
  if (/429|quota|exhaust|rate/i.test(msg)) return '今天的免費額度用完了，或問得太快。請稍後再試。'
  if (/app.?check|appcheck|attestation|unauthenticated|403/i.test(msg)) return 'AI 服務還沒設定好（安全檢查沒通過），請告訴 Claude。'
  if (/network|fetch|offline|Failed to fetch/i.test(msg)) return '沒有網路，連上網路後再試。'
  return '這次沒有成功，請再試一次。'
}

const hm = (v) => (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v.trim()) ? v.trim().padStart(5, '0') : '')
const ymd = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : '')

const fileToPart = async (file) => {
  const url = await compressImage(file, 1600, 0.8)
  return { inlineData: { mimeType: 'image/jpeg', data: url.split(',')[1] } }
}

/* ---------- AI 小幫手入口（放在「更多」） ---------- */
export function AiHelper({ trip, user }) {
  const [mode, setMode] = useState(null)
  const tools = [
    { id: 'fill', icon: 'doc', title: '貼上就自動填', desc: '訂房信、機票信或截圖 → 自動整理成航班、住宿或預約單' },
    { id: 'place', icon: 'camera', title: '景點小資料', desc: '輸入名稱 → 簡介、建議停留時間，存成攻略卡' },
    { id: 'pack', icon: 'bag', title: '行李建議', desc: '依地點、季節、天數建議要帶的東西' },
    { id: 'howto', icon: 'list', title: '操作指引草稿', desc: '例如「關西機場怎麼搭到京都」→ 一步一步的說明' }
  ]
  return (
    <>
      <div className="row between center-y" style={{ padding: '8px 4px 0' }}>
        <h2 style={{ fontSize: 20 }}>AI 小幫手</h2>
        <span className="small muted">Google Gemini・免費版</span>
      </div>
      <section className="card list-card">
        {tools.map((t) => (
          <button key={t.id} className="ai-tool" onClick={() => setMode(t.id)}>
            <span className="exp-icon"><Icon name={t.icon} size={17} /></span>
            <span className="flex1" style={{ textAlign: 'left' }}><b>{t.title}</b><span className="small muted" style={{ display: 'block' }}>{t.desc}</span></span>
            <Icon name="chevronRight" size={18} />
          </button>
        ))}
      </section>
      <p className="small muted" style={{ margin: '-4px 4px 0' }}>AI 可能會出錯，存檔前請看一下。不要給 AI 護照號碼、信用卡號。</p>
      {mode === 'fill' && <SmartFill trip={trip} user={user} onClose={() => setMode(null)} />}
      {mode === 'place' && <PlaceInfo trip={trip} user={user} onClose={() => setMode(null)} />}
      {mode === 'pack' && <PackAdvice trip={trip} user={user} onClose={() => setMode(null)} />}
      {mode === 'howto' && <HowtoDraft trip={trip} user={user} onClose={() => setMode(null)} />}
    </>
  )
}

function useAsk() {
  const counter = useCount()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const run = async (parts, schema) => {
    if (counter.get() >= DAILY_LIMIT) { setErr(`為了不超過免費額度，每支手機每天最多用 ${DAILY_LIMIT} 次，明天再試。`); return null }
    setBusy(true); setErr('')
    try { const r = await ask(parts, schema); counter.bump(); return r } catch (e) { setErr(friendly(e)); return null } finally { setBusy(false) }
  }
  return { run, busy, err, setErr }
}

/* ---------- 1. 貼上就自動填 ---------- */
const S = Schema
const fillSchema = S.object({
  properties: {
    kind: S.enumString({ enum: ['flight', 'stay', 'booking'] }),
    flights: S.array({
      items: S.object({
        properties: {
          airline: S.string(), flightNo: S.string(), from: S.string({ description: '出發機場 IATA 三碼' }), fromName: S.string(),
          to: S.string(), toName: S.string(), date: S.string({ description: 'YYYY-MM-DD' }), dep: S.string({ description: 'HH:MM 當地時間' }),
          arrDate: S.string({ description: 'YYYY-MM-DD' }), arr: S.string({ description: 'HH:MM 當地時間' }), bookingRef: S.string(),
          checked: S.number({ description: '託運行李公斤' }), carry: S.number({ description: '手提行李公斤' })
        },
        optionalProperties: ['airline', 'flightNo', 'fromName', 'toName', 'arrDate', 'bookingRef', 'checked', 'carry']
      })
    }),
    stay: S.object({
      properties: {
        name: S.string(), address: S.string(), checkIn: S.string({ description: 'YYYY-MM-DD' }), checkInTime: S.string(),
        checkOut: S.string({ description: 'YYYY-MM-DD' }), checkOutTime: S.string(), bookingNo: S.string(), price: S.number(), currency: S.string({ description: 'ISO 幣別，如 JPY' })
      },
      optionalProperties: ['address', 'checkInTime', 'checkOutTime', 'bookingNo', 'price', 'currency']
    }),
    booking: S.object({
      properties: {
        type: S.enumString({ enum: ['flight', 'stay', 'train', 'ticket', 'restaurant', 'car', 'insurance', 'other'] }),
        title: S.string(), date: S.string(), time: S.string(), bookingNo: S.string(), note: S.string()
      },
      optionalProperties: ['date', 'time', 'bookingNo', 'note']
    })
  },
  optionalProperties: ['flights', 'stay', 'booking']
})

function SmartFill({ trip, user, onClose }) {
  const [text, setText] = useState('')
  const [file, setFile] = useState(null)
  const [r, setR] = useState(null)
  const [saved, setSaved] = useState('')
  const { run, busy, err } = useAsk()
  const go = async () => {
    if (!text.trim() && !file) return
    const year = (trip.startDate || '').slice(0, 4)
    const prompt = `你是旅遊助理。從下面的訂房確認信、機票信或截圖中，整理出資料。旅程大約在 ${trip.startDate} 到 ${trip.endDate}，年份不明時用 ${year}。
- 機票或航班 → kind=flight，填 flights（可多段）。時間用當地時間 HH:MM，日期 YYYY-MM-DD，機場用 IATA 三碼。
- 住宿 → kind=stay，填 stay。
- 其他預約（車票、門票、餐廳、租車、保險）→ kind=booking，填 booking。
不知道的欄位就不要填，不要猜。不要輸出護照號碼或卡號。`
    const parts = [prompt]
    if (text.trim()) parts.push(`內容：\n${text.trim().slice(0, 12000)}`)
    if (file) parts.push(await fileToPart(file))
    const res = await run(parts, fillSchema)
    if (res?.flights) res.flights = res.flights.map((f) => ({ ...f, date: ymd(f.date), arrDate: ymd(f.arrDate), dep: hm(f.dep), arr: hm(f.arr) }))
    if (res?.stay) res.stay = { ...res.stay, checkIn: ymd(res.stay.checkIn), checkOut: ymd(res.stay.checkOut), checkInTime: hm(res.stay.checkInTime), checkOutTime: hm(res.stay.checkOutTime) }
    if (res?.booking) res.booking = { ...res.booking, date: ymd(res.booking.date), time: hm(res.booking.time) }
    setR(res)
    setSaved('')
  }
  const dest = byCode((trip.countries || [])[0])?.code || 'JP'
  const save = async () => {
    const meta = { updatedBy: user.email, updatedAt: serverTimestamp(), source: 'ai' }
    if (r.kind === 'flight' && r.flights?.length) {
      const b = writeBatch(db)
      r.flights.forEach((f, i) => {
        const isOut = f.date && f.date <= (trip.startDate || f.date) ? true : (f.date && trip.endDate && f.date >= trip.endDate ? false : i === 0)
        b.set(doc(collection(db, 'trips', trip.id, 'flights')), {
          direction: r.flights.length > 1 && i > 0 && !isOut ? 'back' : isOut ? 'out' : 'back',
          airline: f.airline || '', flightNo: f.flightNo || '', from: (f.from || '').toUpperCase(), fromName: f.fromName || '',
          to: (f.to || '').toUpperCase(), toName: f.toName || '', date: f.date || '', dep: f.dep || '', arrDate: f.arrDate || f.date || '', arr: f.arr || '',
          bookingRef: f.bookingRef || '', checked: f.checked || '', carry: f.carry || '', status: 'confirmed',
          fromCountry: isOut ? 'TW' : dest, toCountry: isOut ? dest : 'TW', note: '', ...meta
        })
      })
      await b.commit(); setSaved(`已存 ${r.flights.length} 段航班到首頁。去程或回程判斷錯的話，點航班就能修改。`)
    } else if (r.kind === 'stay' && r.stay) {
      await addDoc(collection(db, 'trips', trip.id, 'stays'), { ...r.stay, date: r.stay.checkIn, currency: r.stay.currency || byCode(dest)?.currency || 'JPY', mapUrl: '', note: '', ...meta })
      setSaved('已存到首頁的住宿。')
    } else if (r.booking) {
      await addDoc(collection(db, 'trips', trip.id, 'bookings'), { type: 'other', date: '', time: '', bookingNo: '', note: '', ...r.booking, photos: [], driveUrl: '', linkId: '', linkKind: '', createdBy: user.email, ...meta })
      setSaved('已存成預約單（在「更多」）。可以再編輯加截圖。')
    }
  }
  return (
    <Sheet title="貼上就自動填" onClose={onClose}>
      <label className="field"><span>貼上確認信的文字</span><textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="把訂房確認信、機票行程單的內容整段貼進來" /></label>
      <div className="row gap10 center-y">
        <label className="btn small"><Icon name="camera" size={15} />{file ? '換一張截圖' : '或選一張截圖'}<input type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] || null)} /></label>
        {file && <span className="small muted ellipsis flex1">{file.name}</span>}
      </div>
      <button className="btn primary wide" disabled={busy || (!text.trim() && !file)} onClick={go}>{busy ? 'AI 整理中…' : '請 AI 整理'}</button>
      {err && <p className="error">{err}</p>}
      {r && !saved && (
        <div className="card ai-result">
          {r.kind === 'flight' && (r.flights || []).map((f, i) => (
            <div key={i} className="ai-kv">
              <b>航班 {i + 1}：{[f.airline, f.flightNo].filter(Boolean).join(' ')}</b>
              <span>{f.from} {f.dep} → {f.to} {f.arr}・{f.date}</span>
              {f.bookingRef && <span>訂位代號 {f.bookingRef}</span>}
              {(f.checked || f.carry) ? <span>託運 {f.checked || '—'} kg・手提 {f.carry || '—'} kg</span> : null}
            </div>
          ))}
          {r.kind === 'stay' && r.stay && (
            <div className="ai-kv">
              <b>住宿：{r.stay.name}</b>
              <span>{r.stay.checkIn} {r.stay.checkInTime || ''} → {r.stay.checkOut} {r.stay.checkOutTime || ''}</span>
              {r.stay.address && <span>{r.stay.address}</span>}
              {r.stay.bookingNo && <span>訂房編號 {r.stay.bookingNo}</span>}
              {r.stay.price ? <span>{r.stay.price} {r.stay.currency || ''}</span> : null}
            </div>
          )}
          {r.kind === 'booking' && r.booking && (
            <div className="ai-kv"><b>預約：{r.booking.title}</b><span>{[r.booking.date, r.booking.time].filter(Boolean).join(' ')}</span>{r.booking.bookingNo && <span>編號 {r.booking.bookingNo}</span>}{r.booking.note && <span>{r.booking.note}</span>}</div>
          )}
          {!((r.kind === 'flight' && r.flights?.length) || (r.kind === 'stay' && r.stay) || r.booking) && <p className="small muted" style={{ margin: 0 }}>AI 沒有找到可以整理的資料，換一段文字或截圖試試。</p>}
          {((r.kind === 'flight' && r.flights?.length) || (r.kind === 'stay' && r.stay) || r.booking) && <button className="btn primary wide" onClick={save}>看起來對，存起來</button>}
        </div>
      )}
      {saved && <p className="ai-done"><Icon name="tick" size={16} />{saved}</p>}
    </Sheet>
  )
}

/* ---------- 2. 景點小資料 ---------- */
const placeSchema = S.object({
  properties: {
    name: S.string(), type: S.enumString({ enum: ['sight', 'food', 'shop', 'transport'] }), area: S.string(),
    summary: S.string({ description: '繁體中文 2 到 4 句簡介' }), stay: S.integer({ description: '建議停留分鐘' }),
    open: S.string({ description: 'HH:MM，常見開放時間，不確定就留空' }), close: S.string(), price: S.number({ description: '門票或每人價位，當地幣別' }),
    tips: S.string({ description: '一兩句實用提醒' }), tags: S.array({ items: S.string() })
  },
  optionalProperties: ['area', 'open', 'close', 'price', 'tips', 'tags']
})

function PlaceInfo({ trip, user, onClose }) {
  const [q, setQ] = useState('')
  const [r, setR] = useState(null)
  const [saved, setSaved] = useState(false)
  const { run, busy, err } = useAsk()
  const c = byCode((trip.countries || [])[0])
  const go = async () => {
    if (!q.trim()) return
    setSaved(false)
    const res = await run([`你是熟悉${c?.name || '當地'}的旅遊達人。請介紹「${q.trim()}」（在${c?.name || ''}）。用繁體中文。價格用${c?.currencyName || '當地貨幣'}。開放時間或價格不確定就不要填。標籤最多 3 個，例如「必去」「親子」「雨天OK」。`], placeSchema)
    setR(res ? { ...res, open: hm(res.open), close: hm(res.close), stay: Number(res.stay) || '', price: Number(res.price) || '' } : null)
  }
  const save = async () => {
    await addDoc(collection(db, 'trips', trip.id, 'guides'), {
      type: r.type || 'sight', name: r.name || q.trim(), photo: '', open: r.open || '', close: r.close || '', price: r.price || '', priceCurrency: c?.currency || 'JPY', free: false,
      stay: r.stay || '', area: r.area || '', address: '', website: '', mapUrl: '', lat: null, lng: null, placeName: '', tags: r.tags || [],
      note: [r.summary, r.tips ? `提醒：${r.tips}` : '', '（AI 整理，出發前請到官網確認時間與價格）'].filter(Boolean).join('\n'),
      fav: false, createdBy: user.email, updatedBy: user.email, updatedAt: serverTimestamp(), source: 'ai'
    })
    setSaved(true)
  }
  return (
    <Sheet title="景點小資料" onClose={onClose}>
      <div className="quick-add">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="例如：金刀比羅宮" onKeyDown={(e) => e.key === 'Enter' && go()} aria-label="景點名稱" />
        <button className="btn primary" disabled={busy || !q.trim()} onClick={go}>{busy ? '查詢中…' : '問 AI'}</button>
      </div>
      {err && <p className="error">{err}</p>}
      {r && (
        <div className="card ai-result">
          <div className="ai-kv">
            <b>{r.name}</b>
            {r.area && <span className="muted">{r.area}</span>}
            <span style={{ whiteSpace: 'pre-line' }}>{r.summary}</span>
            <span>建議停留：{r.stay ? `${r.stay} 分鐘` : '—'}　開放：{r.open || r.close ? `${r.open || '?'}–${r.close || '?'}` : '請查官網'}　{r.price ? `價位：${r.price} ${c?.currency || ''}` : ''}</span>
            {r.tips && <span>提醒：{r.tips}</span>}
          </div>
          <p className="small muted" style={{ margin: 0 }}>時間和價格可能有變，出發前請到官網確認。</p>
          {saved ? <p className="ai-done"><Icon name="tick" size={16} />已存成攻略卡，可以再補照片和位置。</p> : <button className="btn primary wide" onClick={save}>存成攻略卡</button>}
        </div>
      )}
    </Sheet>
  )
}

/* ---------- 3. 行李建議 ---------- */
const packSchema = S.object({ properties: { items: S.array({ items: S.object({ properties: { name: S.string(), category: S.enumString({ enum: PACK_CATS }), reason: S.string() }, optionalProperties: ['reason'] }) }) } })

function PackAdvice({ trip, user, onClose }) {
  const packing = useSub(trip.id, 'packing')
  const fam = useFamilyPeople()
  const people = tripPeople(trip, fam)
  const [extra, setExtra] = useState('')
  const [list, setList] = useState(null)
  const [pick, setPick] = useState({})
  const [owner, setOwner] = useState('共用')
  const [done, setDone] = useState(0)
  const { run, busy, err } = useAsk()
  const days = daysBetween(trip.startDate, trip.endDate || trip.startDate) + 1
  const where = (trip.countries || []).map((x) => byCode(x)?.name).filter(Boolean).join('、')
  const month = Number((trip.startDate || '').slice(5, 7))
  const go = async () => {
    const have = (packing || []).map((x) => x.name).join('、')
    const r = await run([`請建議去${where} ${month} 月、${days} 天旅行要帶的行李，${trip.travelers || 1} 人。${extra ? `其他狀況：${extra}。` : ''}已經列了：${have || '（還沒有）'}，不要重複。給 15 到 25 樣，用繁體中文，每樣附一句短理由。`], packSchema)
    if (r?.items) { setList(r.items); setPick(Object.fromEntries(r.items.map((_, i) => [i, true]))); setDone(0) }
  }
  const add = async () => {
    const chosen = list.filter((_, i) => pick[i])
    const b = writeBatch(db)
    const base = Date.now() % 1e7
    chosen.forEach((x, i) => b.set(doc(collection(db, 'trips', trip.id, 'packing')), { name: x.name, category: x.category || '其他', qty: 1, owner, packed: false, order: base + i, createdBy: user.email, source: 'ai' }))
    await b.commit()
    setDone(chosen.length)
  }
  return (
    <Sheet title="行李建議" onClose={onClose}>
      <p className="small muted" style={{ margin: 0 }}>{where}・{month} 月・{days} 天・{trip.travelers || 1} 人</p>
      <label className="field"><span>補充（可不填）</span><input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="例如：有小孩、會去溫泉、要爬山" /></label>
      <button className="btn primary wide" disabled={busy} onClick={go}>{busy ? 'AI 想想中…' : list ? '重新建議' : '請 AI 建議'}</button>
      {err && <p className="error">{err}</p>}
      {list && (
        <>
          <ul className="locate-list">
            {list.map((x, i) => (
              <li key={i}><label className="row gap10" style={{ alignItems: 'flex-start' }}>
                <input type="checkbox" checked={!!pick[i]} onChange={(e) => setPick({ ...pick, [i]: e.target.checked })} />
                <span className="flex1"><b>{x.name}</b> <span className="tag">{x.category}</span>{x.reason && <span className="small muted" style={{ display: 'block' }}>{x.reason}</span>}</span>
              </label></li>
            ))}
          </ul>
          <div className="field"><span>加到誰的行李</span><div className="chips">{['共用', ...people].map((o) => <button key={o} type="button" className={`chip ${owner === o ? 'on' : ''}`} aria-pressed={owner === o} onClick={() => setOwner(o)}>{o}</button>)}</div></div>
          {done ? <p className="ai-done"><Icon name="tick" size={16} />已加入 {done} 樣到「準備 → 行李」。</p> : <button className="btn primary wide" onClick={add}>加入勾選的 {Object.values(pick).filter(Boolean).length} 樣</button>}
        </>
      )}
    </Sheet>
  )
}

/* ---------- 4. 操作指引草稿 ---------- */
const howtoSchema = S.object({ properties: { title: S.string(), steps: S.array({ items: S.object({ properties: { title: S.string(), text: S.string() } }) }), note: S.string() }, optionalProperties: ['note'] })

function HowtoDraft({ trip, user, onClose }) {
  const [q, setQ] = useState('')
  const [r, setR] = useState(null)
  const [saved, setSaved] = useState(false)
  const { run, busy, err } = useAsk()
  const c = byCode((trip.countries || [])[0])
  const go = async () => {
    if (!q.trim()) return
    setSaved(false)
    setR(await run([`請用繁體中文，為第一次去${c?.name || '當地'}的台灣家庭寫「${q.trim()}」的操作步驟。3 到 8 步，每步一個短標題和一兩句說明，寫出要找的標示或按鈕的當地文字。最後 note 提醒資訊可能變動、以現場為準。`], howtoSchema))
  }
  const save = async () => {
    await addDoc(collection(db, 'trips', trip.id, 'guides'), {
      type: 'howto', name: r.title || q.trim(), area: '', steps: (r.steps || []).map((s) => ({ title: s.title, text: s.text, photo: '' })),
      note: [r.note, '（AI 草稿，請依現場狀況修改）'].filter(Boolean).join('\n'), updatedBy: user.email, updatedAt: serverTimestamp(), source: 'ai'
    })
    setSaved(true)
  }
  return (
    <Sheet title="操作指引草稿" onClose={onClose}>
      <div className="quick-add">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="例如：高松機場搭巴士到高松站" onKeyDown={(e) => e.key === 'Enter' && go()} aria-label="想知道怎麼做" />
        <button className="btn primary" disabled={busy || !q.trim()} onClick={go}>{busy ? '撰寫中…' : '問 AI'}</button>
      </div>
      {err && <p className="error">{err}</p>}
      {r && (
        <div className="card ai-result">
          <b>{r.title}</b>
          <ol className="steps" style={{ marginTop: 10 }}>
            {(r.steps || []).map((s, i) => <li key={i}><span className="step-no">{String(i + 1).padStart(2, '0')}</span><div className="flex1"><b>{s.title}</b><p>{s.text}</p></div></li>)}
          </ol>
          {r.note && <p className="small muted">{r.note}</p>}
          {saved ? <p className="ai-done"><Icon name="tick" size={16} />已存到「攻略 → 指引」，可以再加照片。</p> : <button className="btn primary wide" onClick={save}>存到攻略的指引</button>}
        </div>
      )}
    </Sheet>
  )
}

