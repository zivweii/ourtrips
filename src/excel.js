const CAT = { 食: 'food', 吃: 'food', 餐飲: 'food', 交通: 'transport', 購物: 'shopping', 住宿: 'lodging', 娛樂: 'fun', 滑雪: 'fun', 門票: 'fun', 其他: 'other' }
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
  // 每天 4 欄的花費表：工作表名稱不一定叫「消費紀錄」，看第一列是不是每隔 4 欄一個日期
  const blockSheet = wb.SheetNames.find((n) => n === '消費紀錄') || wb.SheetNames.find((n) => n !== '行程表' && isBlockSheet(rowsOf(n)))
  const spend = blockSheet ? rowsOf(blockSheet) : null
  // 一列一筆的記帳表（日期、項目、類別、支付方式、金額…）
  const ledgerSheet = wb.SheetNames.find((n) => n !== '行程表' && n !== blockSheet && findLedgerHeader(rowsOf(n)) >= 0)
  const ledger = ledgerSheet ? parseLedger(rowsOf(ledgerSheet)) : null
  if (!plan && !spend && !ledger) {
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
      const d = cellDate(head[c])
      if (d) dates.push(d)
      else break
    }
    dates = fixYears(dates)
    titles = dates.map((_, i) => String((plan[1] || [])[i + 1] || '').replace(/\n/g, '、').trim())
    for (const row of plan.slice(2)) {
      const slot = row[0]
      if (slot) {
        const s = slot instanceof Date ? cellTime(slot) : String(slot).trim()
        const time = s.startsWith('-') ? '07:00' : cellTime(s) || s.slice(0, 5)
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

  // 花費：每天一組欄位。4 欄（項目、類別、付款、金額）或 2 欄（項目、金額），看第一列日期的間隔決定
  const expenses = []
  const extraCosts = []
  if (spend) {
    const head = spend[0] || []
    const dateCols = head.map((v, c) => (c > 0 && (cellDate(v) || /^day\d+/i.test(String(head[c + 1] || ''))) ? c : -1)).filter((c) => c > 0)
    const gaps = dateCols.slice(1).map((c, i) => c - dateCols[i])
    const W = gaps.length && gaps.every((g) => g === 2) ? 2 : 4
    const blocks = W === 2 ? dateCols : dateCols.filter((c) => (c - dateCols[0]) % 4 === 0)
    if (!dates.length) {
      dates = fixYears(blocks.map((c) => cellDate(head[c])))
      titles = blocks.map((c) => String(head[c + W - 1] || '').replace(/\n/g, '、').trim())
    }
    blocks.forEach((c, i) => {
      for (const row of spend.slice(1)) {
        if (/^(小計|累計|合計)$/.test(String(row[c] ?? '').trim())) break
        let [name, cat, pay, amt] = W === 2 ? [row[c], null, null, row[c + 1]] : [row[c], row[c + 1], row[c + 2], row[c + 3]]
        if ((name == null || name === '') && (amt == null || amt === '')) continue
        if (name instanceof Date) name = `${name.getMonth() + 1}-${name.getDate()}`
        expenses.push({
          day: i + 1, date: dates[i] || '', title: String(name ?? '').trim(), category: CAT[cat] || 'other',
          method: /刷卡|信用卡|card/i.test(String(pay || '')) ? 'card' : 'cash', amount: Number(amt) || 0, currency: '', paidBy: ''
        })
      }
    })
    // 出發前的花費（機票、網卡、簽證、保險…）：第一欄是名稱，後面第一個數字是台幣
    for (const row of spend) {
      const label = String(row[0] ?? '').trim()
      if (!/^(機票|網卡|網路|簽證|保險|旅平險|eSIM|E-SIM)$/i.test(label)) continue
      const amt = [row[1], row[2]].find((v) => typeof v === 'number' && v > 0)
      if (amt) extraCosts.push({ title: label, amount: amt, currency: 'TWD' })
    }
  }

  // 同一間住宿連續好幾晚 → 合成一筆（入住日～退房日）
  const merged = []
  for (const st of stays) {
    const last = merged[merged.length - 1]
    if (last && last.name === st.name && nextDay(last.lastNight) === st.date) { last.lastNight = st.date; continue }
    merged.push({ ...st, checkIn: st.date, lastNight: st.date })
  }
  stays.length = 0
  merged.forEach(({ lastNight, ...st }) => stays.push({ ...st, checkOut: nextDay(lastNight) }))

  // 記帳表比每天 4 欄的表詳細（有幣別、換算台幣），兩種都有時用記帳表
  let expSource = spend ? 'blocks' : ''
  if (ledger && (ledger.expenses.length || ledger.extraCosts.length)) {
    if (ledger.expenses.length) { expenses.length = 0; expenses.push(...ledger.expenses); expSource = 'ledger' }
    extraCosts.push(...ledger.extraCosts)
    if (!dates.length && ledger.expenses.length) {
      const ds = [...new Set(ledger.expenses.map((e) => e.date).filter(Boolean))].sort()
      let d = ds[0]
      while (d && d <= ds[ds.length - 1]) { dates.push(d); d = nextDay(d) }
    }
  }
  // 花費的日期也修正年份：落在行程日期內才算數
  expenses.forEach((e) => { if (e.date && dates.length && !dates.includes(e.date)) { const md = e.date.slice(4); const hit = dates.find((d) => d.slice(4) === md); if (hit) e.date = hit } })
  expenses.forEach((e) => { if (!e.day && e.date) e.day = dates.indexOf(e.date) + 1 || null })

  const days = dates.map((date, i) => ({ day: i + 1, date, title: titles[i] || '' }))
  return {
    startDate: dates[0] || '', endDate: dates[dates.length - 1] || '',
    days, items, stays, expenses, extraCosts, expSource
  }
}

// 行程表裡年份打錯（例如 2024/02/10 之後寫成 2023/02/11）：改成接續第一天的年份
function fixYears(dates) {
  const out = []
  for (const d of dates) {
    if (!d) { out.push(d); continue }
    const prev = out.filter(Boolean).pop()
    if (!prev || d > prev) { out.push(d); continue }
    let y = Number(prev.slice(0, 4))
    let cand = `${y}${d.slice(4)}`
    if (cand <= prev) cand = `${y + 1}${d.slice(4)}`
    out.push(cand)
  }
  return out
}

function isBlockSheet(rows) {
  const head = rows?.[0] || []
  let n = 0
  for (let c = 1; c < head.length; c += 4) if (cellDate(head[c])) n++
  return n >= 2
}

// 記帳表：找標題列（有「日期」「項目」和金額欄）
function findLedgerHeader(rows) {
  if (!rows) return -1
  return rows.findIndex((r) => r && r.some((x) => String(x || '').trim() === '日期') && r.some((x) => /項目|品項|內容/.test(String(x || ''))) && r.some((x) => /金額|價格|費用/.test(String(x || ''))))
}
const CUR_WORD = [[/日幣|日圓|日元|円|JPY/i, 'JPY'], [/韓|KRW/i, 'KRW'], [/泰銖|THB/i, 'THB'], [/美金|美元|USD/i, 'USD'], [/歐元|EUR/i, 'EUR'], [/港幣|HKD/i, 'HKD'], [/人民幣|RMB|CNY/i, 'CNY'], [/越南盾|VND/i, 'VND'], [/印尼盾|IDR/i, 'IDR'], [/新幣|SGD/i, 'SGD']]
function parseLedger(rows) {
  const expenses = []
  const extraCosts = []
  let cols = null
  let pre = false
  let lastDate = ''
  rows.forEach((r, i) => {
    if (!r) return
    const first = String(r[0] || '').trim()
    const isHeader = r.some((x) => String(x || '').trim() === '日期') && r.some((x) => /項目|品項|內容/.test(String(x || '')))
    if (isHeader) {
      const at = (re) => r.findIndex((x) => re.test(String(x || '')))
      const foreign = r.findIndex((x) => /金額/.test(String(x || '')) && CUR_WORD.some(([re]) => re.test(String(x))))
      cols = {
        date: at(/^日期$/), title: at(/項目|品項|內容/), cat: at(/類別|分類/), pay: at(/支付|付款/), who: at(/支出人|付款人|誰付/),
        twd: at(/金額.*(台幣|TWD)/i), foreign, conv: at(/換算台幣|台幣換算/), fx: foreign >= 0 ? (CUR_WORD.find(([re]) => re.test(String(r[foreign])))?.[1] || '') : ''
      }
      if (cols.twd < 0 && cols.foreign < 0) cols.twd = at(/金額/)
      // 標題列上面一列寫「事前支出／行前」→ 算機票、保險這類出發前的花費
      const label = String((rows[i - 1] || [])[0] || '')
      pre = /事前|行前|出發前|預訂/.test(label)
      lastDate = ''
      return
    }
    if (!cols || (!first && r.every((x) => x == null || x === ''))) return
    if (first && !cellDate(r[cols.date]) && r.slice(1).every((x) => x == null || x === '' || /匯率/.test(String(x)))) { cols = null; return }
    const title = String(r[cols.title] ?? '').replace(/\r?\n/g, ' ').trim()
    if (!title) return
    const d = cellDate(r[cols.date])
    if (d) lastDate = d
    const fAmt = cols.foreign >= 0 ? Number(r[cols.foreign]) || 0 : 0
    const tAmt = cols.twd >= 0 ? Number(r[cols.twd]) || 0 : 0
    const conv = cols.conv >= 0 ? Number(r[cols.conv]) || 0 : 0
    const method = /信用卡|刷卡|card/i.test(String(r[cols.pay] || '')) ? 'card' : 'cash'
    const category = CAT[String(r[cols.cat] || '').trim()] || 'other'
    const paidBy = cols.who >= 0 ? String(r[cols.who] || '').trim() : ''
    if (pre) {
      const amt = conv || tAmt
      if (amt > 0) extraCosts.push({ title, amount: amt, currency: 'TWD', category })
      return
    }
    if (fAmt > 0) expenses.push({ date: lastDate, title, category, method, amount: fAmt, currency: cols.fx, paidBy })
    else if (tAmt > 0) expenses.push({ date: lastDate, title, category, method, amount: tAmt, currency: 'TWD', paidBy })
  })
  return { expenses, extraCosts }
}


/* ---------- 簡單表格：一列一站（日期、時間、地點、備註） ---------- */
const STAY_RE = /民泊|hotel|飯店|酒店|旅館|旅店|民宿|inn|house|hostel|resort|villa|ホテル|旅舘|青旅|住宿|度假村/i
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
      if (STAY_RE.test(title) && (address || /電話|地址|官方網站/.test(note) || (!time && !/整天|逛|玩|吃|去|到|退房|check-?in/i.test(title)))) {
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
      flights.push({ airline: a._airline, flightNo: a._fl, from: a._ap, fromName: a.title.replace(AIRPORT_RE, '').trim(), to: b._ap, toName: b.title.replace(AIRPORT_RE, '').trim(), date: a.date, dep: a.time, arrDate: b.date, arr: b.time, bookingRef: (a.note.match(/訂位代號[:：]?\s*([A-Z0-9]{5,8})/) || [])[1] || '', status: 'confirmed' })
    }
    // 住宿：連續幾晚同一間合併
    const stays = []
    for (const s of stayRows.sort((x, y) => x.date.localeCompare(y.date))) {
      const last = stays[stays.length - 1]
      if (last && last.name === s.name && last.checkOut === s.date) last.checkOut = nextDay(s.date)
      else stays.push({ name: s.name, address: s.address, checkIn: s.date, date: s.date, checkOut: nextDay(s.date), note: s.note, mapUrl: null, checkInTime: (s.note.match(/入住[^0-9]{0,4}(\d{1,2}:\d{2})/) || [])[1] || '', bookingNo: (s.note.match(/(?:訂房|確認|訂單)編號[:：]?\s*([A-Z0-9]+)/) || [])[1] || '' })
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
