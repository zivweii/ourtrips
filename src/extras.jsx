import { useMemo, useState } from 'react'
import { byCode } from './countries.js'
import { Icon } from './icons.jsx'
import { Sheet } from './ui.jsx'
import { useSub, CATS } from './home.jsx'
import { sortItems, CATEGORIES, MODES } from './plan.jsx'
import { RouteMap } from './map.jsx'
import { useRates } from './rates.jsx'
import { phraseSets } from './phrases.js'
import { fmtDate, fmtRange, tripLength, addDays, daysBetween, money, tripStatus } from './util.js'

/* ---------- 「更多」裡的三個入口 ---------- */
export function ExtrasMenu({ trip }) {
  const [open, setOpen] = useState(null)
  const sets = phraseSets(trip.countries || [])
  const rows = [
    { id: 'print', icon: 'doc', title: '匯出 PDF', desc: '行程、住宿、航班整理成 A4，可存成 PDF 或列印', href: `#/trip/${trip.id}/print` },
    { id: 'review', icon: 'chart', title: '旅程回顧', desc: tripStatus(trip).kind === 'past' ? '這趟的天數、花費和走過的地方' : '旅程結束後最完整，現在也可以先看' },
    ...(sets.length ? [{ id: 'phrases', icon: 'chat', title: '常用語', desc: `${sets.map((s) => s.name).join('、')}，點一下就唸給對方聽` }] : [])
  ]
  return (
    <>
      <div className="row between center-y" style={{ padding: '8px 4px 0' }}><h2 style={{ fontSize: 20 }}>其他</h2></div>
      <section className="card list-card">
        {rows.map((r) => {
          const inner = (
            <>
              <span className="exp-icon"><Icon name={r.icon} size={17} /></span>
              <span className="flex1" style={{ textAlign: 'left' }}><b>{r.title}</b><span className="small muted" style={{ display: 'block' }}>{r.desc}</span></span>
              <Icon name="chevronRight" size={18} />
            </>
          )
          return r.href
            ? <a key={r.id} className="ai-tool" href={r.href} style={{ textDecoration: 'none' }}>{inner}</a>
            : <button key={r.id} className="ai-tool" onClick={() => setOpen(r.id)}>{inner}</button>
        })}
      </section>
      {open === 'review' && <TripReview trip={trip} onClose={() => setOpen(null)} />}
      {open === 'phrases' && <Phrases sets={sets} onClose={() => setOpen(null)} />}
    </>
  )
}

/* ---------- 匯出 PDF（列印版面） ---------- */
const SECTIONS = [
  ['flights', '航班'], ['stays', '住宿'], ['plan', '每日行程'], ['address', '地址'],
  ['transport', '交通'], ['notes', '備註'], ['bookings', '預約編號'], ['money', '花費總計']
]

export function PrintView({ trip }) {
  const flights = useSub(trip.id, 'flights')
  const stays = useSub(trip.id, 'stays')
  const items = useSub(trip.id, 'items')
  const days = useSub(trip.id, 'days')
  const bookings = useSub(trip.id, 'bookings')
  const expenses = useSub(trip.id, 'expenses')
  const rates = useRates(trip, (expenses || []).map((e) => e.currency))
  const [on, setOn] = useState({ flights: true, stays: true, plan: true, address: true, transport: true, notes: true, bookings: false, money: false })
  const n = Math.max(1, daysBetween(trip.startDate, trip.endDate || trip.startDate) + 1)
  const dates = Array.from({ length: n }, (_, i) => addDays(trip.startDate, i))
  const names = (trip.countries || []).map((c) => byCode(c)?.name).filter(Boolean).join('・')
  const loading = [flights, stays, items, days, bookings, expenses].some((x) => x === null)
  const bookingFor = (id) => (bookings || []).filter((b) => b.linkId === id)
  const totalTWD = (expenses || []).reduce((a, e) => a + (rates.toTWD(e.amount, e.currency || 'JPY') || 0), 0)

  return (
    <div className="print-page">
      <div className="no-print print-bar">
        <a href={`#/trip/${trip.id}/more`} className="back"><Icon name="chevronLeft" size={18} />返回</a>
        <h1 style={{ fontSize: 22 }}>匯出 PDF</h1>
        <div className="chips">
          {SECTIONS.map(([k, label]) => <button key={k} className={`chip ${on[k] ? 'on' : ''}`} aria-pressed={on[k]} onClick={() => setOn({ ...on, [k]: !on[k] })}>{label}</button>)}
        </div>
        <button className="btn primary wide" disabled={loading} onClick={() => window.print()}><Icon name="doc" size={16} />{loading ? '資料讀取中…' : '存成 PDF／列印'}</button>
        <p className="small muted" style={{ margin: 0 }}>iPhone：按下後在列印畫面用兩指放大預覽，再按右上角分享 →「儲存到檔案」。電腦：目的地選「另存為 PDF」。</p>
        <div className="small muted" style={{ textAlign: 'center' }}>— 以下是 A4 預覽 —</div>
      </div>

      <article className="a4">
        <header className="a4-head">
          <div className="a4-eyebrow">{names}</div>
          <h1>{trip.name}</h1>
          <div>{fmtRange(trip.startDate, trip.endDate)}　{tripLength(trip.startDate, trip.endDate)}　{trip.travelers} 人</div>
        </header>

        {on.flights && (flights || []).length > 0 && (
          <section className="a4-sec">
            <h2>航班</h2>
            <table className="a4-table"><tbody>
              {[...flights].sort((a, b) => `${a.date}${a.dep}`.localeCompare(`${b.date}${b.dep}`)).map((f) => (
                <tr key={f.id}>
                  <td className="nowrap">{fmtDate(f.date, true).slice(5)}</td>
                  <td>{[f.airline, f.flightNo].filter(Boolean).join(' ')}</td>
                  <td className="nowrap"><b>{f.from}</b> {f.dep} → <b>{f.to}</b> {f.arr}</td>
                  <td>{[f.checked ? `託運 ${f.checked}kg` : '', f.carry ? `手提 ${f.carry}kg` : '', on.bookings && f.bookingRef ? `訂位 ${f.bookingRef}` : ''].filter(Boolean).join('　')}</td>
                </tr>
              ))}
            </tbody></table>
          </section>
        )}

        {on.stays && (stays || []).length > 0 && (
          <section className="a4-sec">
            <h2>住宿</h2>
            <table className="a4-table"><tbody>
              {[...stays].sort((a, b) => (a.checkIn || a.date || '').localeCompare(b.checkIn || b.date || '')).map((s) => (
                <tr key={s.id}>
                  <td className="nowrap">{fmtDate(s.checkIn || s.date).slice(5)}{s.checkOut ? ` – ${fmtDate(s.checkOut).slice(5)}` : ''}</td>
                  <td><b>{s.name}</b>{on.address && s.address ? <div className="a4-sub">{s.address}</div> : null}</td>
                  <td>{[s.checkInTime ? `入住 ${s.checkInTime}` : '', on.bookings && s.bookingNo ? `編號 ${s.bookingNo}` : ''].filter(Boolean).join('　')}</td>
                </tr>
              ))}
            </tbody></table>
          </section>
        )}

        {on.plan && dates.map((d, i) => {
          const list = sortItems((items || []).filter((x) => x.date === d))
          const title = (days || []).find((x) => x.date === d)?.title
          if (!list.length && !title) return null
          return (
            <section key={d} className="a4-sec a4-day">
              <h2>Day {i + 1}・{fmtDate(d, true).slice(5)}{title ? `　${title}` : ''}</h2>
              <table className="a4-table"><tbody>
                {list.map((x) => {
                  const mode = x.transport ? MODES.find((m) => m.id === x.transport.mode) : null
                  const cat = CATEGORIES.find((c) => c.id === x.category)
                  return (
                    <tr key={x.id}>
                      <td className="nowrap a4-time">{x.time || ''}</td>
                      <td>
                        <b>{x.title}</b>{cat && cat.id !== 'other' ? <span className="a4-tag">{cat.label}</span> : null}
                        {on.transport && mode && <div className="a4-sub">↳ {[mode.label, x.transport.minutes ? `${x.transport.minutes} 分` : '', x.transport.note].filter(Boolean).join('・')}</div>}
                        {on.address && (x.address || x.placeName) && <div className="a4-sub">{x.address || x.placeName}</div>}
                        {on.notes && x.note && <div className="a4-sub">{x.note}</div>}
                        {on.bookings && bookingFor(x.id).map((b) => <div key={b.id} className="a4-sub">預約：{b.title}{b.bookingNo ? `（${b.bookingNo}）` : ''}</div>)}
                      </td>
                    </tr>
                  )
                })}
              </tbody></table>
            </section>
          )
        })}

        {on.bookings && (bookings || []).filter((b) => !b.linkId).length > 0 && (
          <section className="a4-sec">
            <h2>預約單</h2>
            <table className="a4-table"><tbody>
              {bookings.filter((b) => !b.linkId).map((b) => <tr key={b.id}><td className="nowrap">{b.date ? fmtDate(b.date).slice(5) : ''}</td><td>{b.title}</td><td>{b.bookingNo}</td></tr>)}
            </tbody></table>
          </section>
        )}

        {on.money && (expenses || []).length > 0 && (
          <section className="a4-sec">
            <h2>花費總計</h2>
            <p>共 {expenses.length} 筆，約 {money(totalTWD, 'TWD')}</p>
          </section>
        )}
        <footer className="a4-foot">我們的旅行・{fmtDate(new Date().toISOString().slice(0, 10))} 匯出</footer>
      </article>
    </div>
  )
}

/* ---------- 旅程回顧 ---------- */
function TripReview({ trip, onClose }) {
  const items = useSub(trip.id, 'items')
  const expenses = useSub(trip.id, 'expenses')
  const extra = useSub(trip.id, 'extraCosts')
  const guides = useSub(trip.id, 'guides')
  const rates = useRates(trip, (expenses || []).map((e) => e.currency))
  const n = Math.max(1, daysBetween(trip.startDate, trip.endDate || trip.startDate) + 1)
  const sum = (list) => list.reduce((a, e) => a + (rates.toTWD(e.amount, e.currency || 'JPY') || 0), 0)
  const spend = sum(expenses || [])
  const pre = sum(extra || [])
  const byCat = CATS.map((c) => ({ ...c, v: sum((expenses || []).filter((e) => (e.category || 'other') === c.id)) })).filter((c) => c.v > 0).sort((a, b) => b.v - a.v)
  const maxV = Math.max(1, ...byCat.map((c) => c.v))
  const located = (items || []).filter((x) => Number.isFinite(x.lat)).sort((a, b) => `${a.date}${a.time || '99'}`.localeCompare(`${b.date}${b.time || '99'}`))
  const c = byCode((trip.countries || [])[0])
  const perDay = (expenses || []).reduce((m, e) => { m[e.date] = (m[e.date] || 0) + (rates.toTWD(e.amount, e.currency || 'JPY') || 0); return m }, {})
  const topDay = Object.entries(perDay).sort((a, b) => b[1] - a[1])[0]
  return (
    <Sheet title="旅程回顧" onClose={onClose}>
      <div className="review-head">
        <div className="small muted">{fmtRange(trip.startDate, trip.endDate)}</div>
        <h2>{trip.name}</h2>
      </div>
      <div className="stat-row">
        <div><b>{n}</b><span>天</span></div>
        <div><b>{(items || []).length}</b><span>個行程</span></div>
        <div><b>{new Set(located.map((x) => x.placeName || x.title)).size}</b><span>個地點</span></div>
      </div>
      <section className="card">
        <div className="small muted">總花費（換算台幣{pre ? '，含機票、保險' : ''}）</div>
        <div className="big-num" style={{ margin: '2px 0 4px' }}>≈ {money(spend + pre, 'TWD')}</div>
        <div className="small muted">平均每天 {money(spend / n, 'TWD')}・每人 {money((spend + pre) / (trip.travelers || 1), 'TWD')}</div>
        {topDay && <div className="small muted">花最多的一天：Day {daysBetween(trip.startDate, topDay[0]) + 1}（{money(topDay[1], 'TWD')}）</div>}
        <div className="hbars" style={{ marginTop: 12 }}>
          {byCat.map((x) => <div key={x.id} className="hbar"><span className="hbar-label">{x.label}</span><span className="hbar-track"><i style={{ width: `${(x.v / maxV) * 100}%` }} /></span><b>{money(x.v, 'TWD')}</b></div>)}
        </div>
      </section>
      {located.length > 0 && (
        <section className="card map-card">
          <RouteMap groups={[{ points: located.map((x) => ({ lat: x.lat, lng: x.lng, label: x.day || 1, title: `Day ${x.day || 1}・${x.title}` })) }]} center={c?.center} zoom={c?.zoom} height={240} />
          <div className="map-foot"><span className="small muted">走過的地方（數字是第幾天）</span></div>
        </section>
      )}
      {(guides || []).filter((g) => g.fav).length > 0 && (
        <section className="card">
          <h2 className="card-title">收藏的地方</h2>
          <p className="small" style={{ margin: 0 }}>{guides.filter((g) => g.fav).map((g) => g.name).join('、')}</p>
        </section>
      )}
    </Sheet>
  )
}

/* ---------- 常用語 ---------- */
function Phrases({ sets, onClose }) {
  const [k, setK] = useState(sets[0]?.key)
  const [big, setBig] = useState(null)
  const set = sets.find((s) => s.key === k) || sets[0]
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window
  const speak = (p) => {
    if (!canSpeak) return
    window.speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(p.text.replace(/／.*$/, ''))
    u.lang = set.lang
    u.rate = 0.85
    window.speechSynthesis.speak(u)
  }
  return (
    <Sheet title="常用語" onClose={onClose}>
      {sets.length > 1 && <div className="seg wide">{sets.map((s) => <button key={s.key} className={s.key === k ? 'on' : ''} onClick={() => setK(s.key)}>{s.name}</button>)}</div>}
      <p className="small muted" style={{ margin: 0 }}>點喇叭聽發音；點句子會放大，可以直接給店員看。{canSpeak ? '' : '這支手機不支援發音。'}</p>
      <ul className="phrase-list">
        {set.list.map((p, i) => (
          <li key={i}>
            <button className="phrase-body" onClick={() => setBig(p)}>
              <span className="small muted">{p.zh}</span>
              <b lang={set.lang}>{p.text}</b>
              {p.read && <span className="small muted">{p.read}</span>}
            </button>
            {canSpeak && <button className="icon-btn" aria-label={`播放：${p.zh}`} onClick={() => speak(p)}><Icon name="speaker" size={18} /></button>}
          </li>
        ))}
      </ul>
      {big && (
        <div className="zoom phrase-big" onClick={() => setBig(null)} role="dialog" aria-label="放大的句子">
          <b lang={set.lang}>{big.text}</b>
          <span>{big.zh}</span>
        </div>
      )}
    </Sheet>
  )
}
