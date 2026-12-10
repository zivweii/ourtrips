const CAT = { 食: 'food', 交通: 'transport', 購物: 'shopping', 住宿: 'lodging', 娛樂: 'fun' }
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const URL_RE = /https?:\/\/\S+/

function splitLink(v) {
  let text = String(v).trim()
  const m = text.match(URL_RE)
  const link = m ? m[0] : null
  if (link) text = text.replace(link, '').trim()
  return { text, link }
}

// 讀取「消費紀錄＋行程表」格式的 Excel（例如 2026高松.xlsx）
export async function parseTripExcel(file) {
  const XLSX = await import('xlsx')
  const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true })
  const rowsOf = (name) => {
    const ws = wb.Sheets[name]
    return ws ? XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false }) : null
  }

  const plan = rowsOf('行程表')
  const spend = rowsOf('消費紀錄')
  if (!plan && !spend) {
    const simple = parseSimpleTable(wb, XLSX)
    if (simple) return simple
    throw new Error('看不懂這個 Excel 的格式')
  }

  // 日期：行程表第一列
  let dates = []
  let titles = []
  const items = []
  const stays = []
  if (plan) {
    const head = plan[0] || []
    for (let c = 1; c < head.length; c++) {
      if (head[c] instanceof Date) dates.push(ymd(head[c]))
      else break
    }
    titles = dates.map((_, i) => String((plan[1] || [])[i + 1] || '').replace(/\n/g, '、').trim())
    for (const row of plan.slice(2)) {
      const slot = row[0]
      if (slot) {
        const s = String(slot).trim()
        const time = s.startsWith('-') ? '07:00' : s.slice(0, 5)
        dates.forEach((date, i) => {
          const v = row[i + 1]
          if (!v || !String(v).trim()) return
          const { text, link } = splitLink(v)
          const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
          items.push({ day: i + 1, date, time, title: lines[0] || '', note: lines.slice(1).join('、'), mapUrl: link })
        })
      } else if (row.some((x) => typeof x === 'string' && x.trim().startsWith('宿'))) {
        dates.forEach((date, i) => {
          const v = row[i + 1]
          if (!v || !String(v).trim()) return
          const { text, link } = splitLink(v)
          stays.push({ day: i + 1, date, name: text.replace(/^宿/, '').trim(), mapUrl: link })
        })
      }
    }
  }

  // 花費：消費紀錄，每天 4 欄（項目、類別、付款、金額）
  const expenses = []
  const extraCosts = []
  if (spend) {
    const head = spend[0] || []
    const blocks = []
    for (let c = 1; c < head.length; c += 4) {
      if (/^day\d+/i.test(String(head[c + 1] || ''))) blocks.push(c)
    }
    if (!dates.length) {
      dates = blocks.map((c) => {
        const m = String(head[c]).match(/(\d{4})\/(\d{1,2})\/(\d{1,2})/)
        return m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : ''
      })
    }
    blocks.forEach((c, i) => {
      for (const row of spend.slice(1)) {
        if (row[c] === '小計') break
        let [name, cat, pay, amt] = [row[c], row[c + 1], row[c + 2], row[c + 3]]
        if (name == null && amt == null) continue
        if (name instanceof Date) name = `${name.getMonth() + 1}-${name.getDate()}`
        expenses.push({
          day: i + 1, date: dates[i] || '', title: String(name ?? '').trim(), category: CAT[cat] || 'other',
          method: pay === '刷卡' ? 'card' : 'cash', amount: Number(amt) || 0, currency: 'JPY', paidBy: ''
        })
      }
    })
    for (const row of spend) {
      if ((row[0] === '機票' || row[0] === '保險' || row[0] === '網路') && typeof row[2] === 'number') {
        extraCosts.push({ title: row[0], amount: row[2], currency: 'TWD' })
      }
    }
  }

  const days = dates.map((date, i) => ({ day: i + 1, date, title: titles[i] || '' }))
  return {
    startDate: dates[0] || '', endDate: dates[dates.length - 1] || '',
    days, items, stays, expenses, extraCosts
  }
}


/* ---------- 簡單表格：一列一站（日期、時間、地點、備註） ---------- */
const STAY_RE = /民泊|hotel|飯店|酒店|旅館|旅店|民宿|inn|house|hostel|ホテル|旅舘|青旅|住宿/i
const AIRPORT_RE = /[(（]([A-Z]{3})[)）]/
const FLIGHT_RE = /([A-Z0-9]{2})\s?(\d{2,4})/

function cellDate(v) {
  if (v instanceof Date) return ymd(v)
  if (typeof v === 'string') {
    const m = v.match(/(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/)
    if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`
  }
  return ''
}
function cellTime(v) {
  if (v instanceof Date) return `${pad(v.getHours())}:${pad(v.getMinutes())}`
  if (typeof v === 'number' && v < 1) { const m = Math.round(v * 1440); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}` }
  if (typeof v === 'string') { const m = v.match(/(\d{1,2}):(\d{2})/); if (m) return `${pad(m[1])}:${m[2]}` }
  return ''
}
const nextDay = (d) => { const [y, m, dd] = d.split('-').map(Number); return ymd(new Date(y, m - 1, dd + 1)) }

function parseSimpleTable(wb, XLSX) {
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: false })
    const h = rows.findIndex((r) => r.some((c) => String(c ?? '').trim() === '日期'))
    if (h < 0) continue
    const head = rows[h].map((c) => String(c ?? '').trim())
    const col = (...names) => head.findIndex((c) => names.some((n) => c.includes(n)))
    const cDate = col('日期'), cTime = col('時間'), cPlace = col('地點', '行程', '景點', '項目', '內容', '活動'), cNote = col('備註', '說明', '筆記')
    if (cPlace < 0) continue
    const cAddr = col('地址')
    const items = []
    const stayRows = []
    const flights = []
    let lastDate = ''
    for (const r of rows.slice(h + 1)) {
      const date = cellDate(r[cDate]) || lastDate
      const title = String(r[cPlace] ?? '').trim()
      if (!date || !title) continue
      lastDate = date
      const time = cTime >= 0 ? cellTime(r[cTime]) : ''
      const note = cNote >= 0 ? String(r[cNote] ?? '').trim() : ''
      const addrInNote = (note.match(/地址[:：]\s*([^\n]+)/) || [])[1] || ''
      const address = (cAddr >= 0 ? String(r[cAddr] ?? '').trim() : '') || addrInNote.trim()
      if (STAY_RE.test(title) && (address || /電話|地址|官方網站/.test(note) || !time)) {
        stayRows.push({ date, name: title, address, note: note.replace(/[・\s]*地址[:：][^\n]+/, '').trim() })
        continue
      }
      const ap = title.match(AIRPORT_RE)
      const fl = note.match(FLIGHT_RE)
      items.push({ date, time, title, note, mapUrl: null, category: ap ? 'transport' : 'other', _ap: ap ? ap[1] : '', _fl: fl ? `${fl[1]}${fl[2]}` : '', _airline: fl ? note.slice(0, note.indexOf(fl[0])).replace(/[，,\s]+$/, '').trim() : '' })
    }
    if (!items.length && !stayRows.length) continue
    // 航班：有航班號的機場列 = 出發，下一個機場列 = 抵達
    for (let i = 0; i < items.length; i++) {
      const a = items[i]
      if (!a._ap || !a._fl) continue
      const b = items.slice(i + 1).find((x) => x._ap)
      if (!b) continue
      flights.push({ airline: a._airline, flightNo: a._fl, from: a._ap, fromName: a.title.replace(AIRPORT_RE, '').trim(), to: b._ap, toName: b.title.replace(AIRPORT_RE, '').trim(), date: a.date, dep: a.time, arrDate: b.date, arr: b.time, bookingRef: '', status: 'confirmed' })
    }
    // 住宿：連續幾晚同一間合併
    const stays = []
    for (const s of stayRows.sort((x, y) => x.date.localeCompare(y.date))) {
      const last = stays[stays.length - 1]
      if (last && last.name === s.name && last.checkOut === s.date) last.checkOut = nextDay(s.date)
      else stays.push({ name: s.name, address: s.address, checkIn: s.date, date: s.date, checkOut: nextDay(s.date), note: s.note, mapUrl: null })
    }
    const dates = [...new Set([...items.map((x) => x.date), ...stayRows.map((x) => x.date)])].sort()
    const startDate = dates[0], endDate = dates[dates.length - 1]
    const all = []
    for (let d = startDate, i = 0; d <= endDate && i < 60; d = nextDay(d), i++) all.push(d)
    const dayNo = (d) => all.indexOf(d) + 1
    const titleOf = (d) => items.filter((x) => x.date === d && !x._ap).slice(0, 2).map((x) => x.title).join('、')
    return {
      startDate, endDate,
      days: all.map((d, i) => ({ day: i + 1, date: d, title: titleOf(d) })),
      items: items.map(({ _ap, _fl, _airline, ...x }) => ({ ...x, day: dayNo(x.date) })),
      stays, flights, expenses: [], extraCosts: []
    }
  }
  return null
}
