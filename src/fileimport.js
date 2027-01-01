import { Schema as S } from 'firebase/ai'
import { ask } from './ai.jsx'
import { parseTripExcel } from './excel.js'
import { COUNTRIES } from './countries.js'
import { compressImage } from './util.js'

// 匯入時接受的檔案
export const ACCEPT = '.xlsx,.xls,.csv,.pdf,.txt,.md,.json,.html,.htm,.docx,image/*'
const MAX_PDF = 12 * 1024 * 1024
const MAX_TOTAL = 15 * 1024 * 1024

const ext = (f) => (f.name.split('.').pop() || '').toLowerCase()
const isExcel = (f) => ['xlsx', 'xls'].includes(ext(f))
const isImage = (f) => f.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'gif'].includes(ext(f))
const isPdf = (f) => f.type === 'application/pdf' || ext(f) === 'pdf'
const isDocx = (f) => ext(f) === 'docx'
const isText = (f) => f.type.startsWith('text/') || ['txt', 'md', 'csv', 'json', 'html', 'htm'].includes(ext(f))

const toBase64 = (buf) => {
  let s = ''
  const bytes = new Uint8Array(buf)
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const hm = (v) => (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v.trim()) ? v.trim().padStart(5, '0') : '')
const ymd = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : '')

// 把一個檔案變成 AI 看得懂的內容
async function toParts(f) {
  if (isImage(f)) {
    try {
      const url = await compressImage(f, 1800, 0.82)
      return [{ inlineData: { mimeType: 'image/jpeg', data: url.split(',')[1] } }]
    } catch {
      return [{ inlineData: { mimeType: f.type || 'image/heic', data: toBase64(await f.arrayBuffer()) } }]
    }
  }
  if (isPdf(f)) {
    if (f.size > MAX_PDF) throw new Error(`「${f.name}」太大（超過 12 MB），請只留需要的頁數再試。`)
    return [{ inlineData: { mimeType: 'application/pdf', data: toBase64(await f.arrayBuffer()) } }]
  }
  if (isExcel(f)) {
    const XLSX = await import('xlsx')
    const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true })
    const text = wb.SheetNames.map((n) => `【工作表：${n}】\n${XLSX.utils.sheet_to_csv(wb.Sheets[n])}`).join('\n\n')
    return [`檔案「${f.name}」的內容（試算表轉成文字）：\n${text.slice(0, 60000)}`]
  }
  if (isDocx(f)) {
    const mammoth = await import('mammoth/mammoth.browser.js')
    const r = await mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() })
    return [`檔案「${f.name}」的內容：\n${r.value.slice(0, 60000)}`]
  }
  if (isText(f)) return [`檔案「${f.name}」的內容：\n${(await f.text()).slice(0, 60000)}`]
  throw new Error(`「${f.name}」這種檔案目前讀不了。可以改存成 PDF、照片或 Excel 再匯入。`)
}

const item = S.object({
  properties: {
    date: S.string({ description: 'YYYY-MM-DD' }), time: S.string({ description: 'HH:MM，沒有就空字串' }), title: S.string(),
    category: S.enumString({ enum: ['sight', 'food', 'shop', 'transport', 'stay', 'other'] }), note: S.string()
  },
  optionalProperties: ['time', 'category', 'note']
})
const tripSchema = S.object({
  properties: {
    name: S.string({ description: '簡短的旅程名稱，例如「四國環島」' }),
    countries: S.array({ items: S.enumString({ enum: COUNTRIES.map((c) => c.code) }) }),
    travelers: S.integer(),
    startDate: S.string({ description: 'YYYY-MM-DD' }), endDate: S.string({ description: 'YYYY-MM-DD' }),
    days: S.array({ items: S.object({ properties: { date: S.string(), title: S.string({ description: '這天的簡短標題' }) } }) }),
    items: S.array({ items: item }),
    stays: S.array({
      items: S.object({
        properties: { name: S.string(), address: S.string(), checkIn: S.string(), checkOut: S.string(), checkInTime: S.string(), bookingNo: S.string(), price: S.number(), currency: S.string() },
        optionalProperties: ['address', 'checkOut', 'checkInTime', 'bookingNo', 'price', 'currency']
      })
    }),
    flights: S.array({
      items: S.object({
        properties: { airline: S.string(), flightNo: S.string(), from: S.string(), fromName: S.string(), to: S.string(), toName: S.string(), date: S.string(), dep: S.string(), arrDate: S.string(), arr: S.string(), bookingRef: S.string() },
        optionalProperties: ['airline', 'flightNo', 'fromName', 'toName', 'arrDate', 'bookingRef']
      })
    }),
    expenses: S.array({
      items: S.object({
        properties: {
          date: S.string(), title: S.string(), amount: S.number(), currency: S.string({ description: 'ISO 幣別，例如 JPY、TWD' }),
          category: S.enumString({ enum: ['food', 'transport', 'shopping', 'lodging', 'fun', 'other'] }), method: S.enumString({ enum: ['cash', 'card'] })
        },
        optionalProperties: ['date', 'category', 'method']
      })
    })
  },
  optionalProperties: ['name', 'countries', 'travelers', 'startDate', 'endDate', 'days', 'items', 'stays', 'flights', 'expenses']
})

const PROMPT = `你是旅遊助理。下面是一份或多份旅遊相關的檔案（可能是行程表、訂房確認、機票、收據、筆記、截圖或照片）。
請把能看懂的內容整理成一趟旅程，用繁體中文：
- items：每日行程的每一站（日期、時間、名稱、類別）。描述性的句子也可以當一站，例如「搭船到小豆島」。
- stays：住宿（入住日、退房日）。flights：航班（機場用 IATA 三碼，時間用當地時間）。
- expenses：花費或收據（金額、幣別、日期）。
- days：每天的簡短標題。
日期一律 YYYY-MM-DD，時間 HH:MM。年份不明時用最合理的年份。看不清楚或沒寫的就不要填，不要猜。
不要輸出護照號碼、信用卡號或身分證字號。`

// 常見機場代碼 → 國家，用來猜這趟去哪裡
const AIRPORTS = {
  JP: 'NRT HND KIX ITM UKB NGO CTS FUK OKA SDJ TAK MYJ KMQ KOJ HIJ OKJ KCZ TKS AOJ AXT HKD KMJ OIT KIJ ISG MMY TOY NGS FSZ HNA GAJ',
  KR: 'ICN GMP PUS CJU TAE CJJ', TH: 'BKK DMK HKT CNX USM KBV', VN: 'SGN HAN DAD CXR PQC', HK: 'HKG', MO: 'MFM', SG: 'SIN',
  MY: 'KUL PEN BKI', PH: 'MNL CEB', ID: 'CGK DPS', CN: 'PEK PKX PVG SHA CAN SZX', US: 'LAX SFO JFK SEA HNL GUM', GB: 'LHR LGW',
  FR: 'CDG ORY NCE', DE: 'FRA MUC BER', IT: 'FCO MXP VCE', ES: 'MAD BCN', NL: 'AMS', AT: 'VIE', CH: 'ZRH GVA', CZ: 'PRG',
  AU: 'SYD MEL BNE', NZ: 'AKL CHC', CA: 'YVR YYZ'
}
function guessCountries(flights, p) {
  const out = []
  for (const f of flights || []) for (const code of [f.to, f.from]) {
    const c = Object.keys(AIRPORTS).find((k) => AIRPORTS[k].split(' ').includes(code))
    if (c && !out.includes(c)) out.push(c)
  }
  if (out.some((c) => c !== 'TW') || !p) return out
  // 沒有航班可以判斷：看花費的幣別和行程裡的地名
  const CUR2C = { JPY: 'JP', KRW: 'KR', THB: 'TH', VND: 'VN', IDR: 'ID', SGD: 'SG', HKD: 'HK', USD: 'US', EUR: '' }
  for (const e of p.expenses || []) { const c = CUR2C[e.currency]; if (c && !out.includes(c)) out.push(c) }
  const text = [...(p.days || []).map((d) => d.title), ...(p.items || []).map((x) => `${x.title} ${x.note || ''}`), ...(p.stays || []).map((s) => `${s.name} ${s.address || ''}`)].join(' ')
  const KW = [['JP', /北海道|札幌|小樽|新千歲|東京|大阪|京都|奈良|沖繩|那霸|福岡|名古屋|仙台|四國|高松|成田|羽田|關西機場|[\u3040-\u30ff]{2}/], ['KR', /首爾|釜山|濟州|仁川/], ['TH', /曼谷|清邁|普吉/], ['VN', /河內|胡志明|峴港/], ['ID', /峇里|巴里島|雅加達/], ['SG', /新加坡/], ['HK', /香港/]]
  for (const [c, re] of KW) if (re.test(text) && !out.includes(c)) out.push(c)
  return out
}

// 好幾個 Excel 讀出來的資料合在一起（例如行程表一個檔、支出表一個檔）
function mergeParsed(list) {
  if (!list.length) return null
  if (list.length === 1) return { ...list[0], flights: list[0].flights || [] }
  const starts = list.map((p) => p.startDate).filter(Boolean).sort()
  const ends = list.map((p) => p.endDate).filter(Boolean).sort()
  const dayMap = {}
  list.forEach((p) => (p.days || []).forEach((d) => { if (!dayMap[d.date] || (!dayMap[d.date].title && d.title)) dayMap[d.date] = d }))
  // 花費：有記帳表（幣別清楚）就用記帳表，不重複加每天 4 欄的表
  const withLedger = list.filter((p) => p.expSource === 'ledger')
  const expFrom = withLedger.length ? withLedger : list
  const stays = []
  list.forEach((p) => (p.stays || []).forEach((s) => { if (!stays.some((x) => x.name === s.name && x.checkIn === s.checkIn)) stays.push(s) }))
  const days = Object.values(dayMap).sort((a, b) => a.date.localeCompare(b.date)).map((d, i) => ({ ...d, day: i + 1 }))
  return {
    startDate: starts[0] || '', endDate: ends[ends.length - 1] || '', days,
    items: list.flatMap((p) => p.items || []), stays, flights: list.flatMap((p) => p.flights || []),
    expenses: expFrom.flatMap((p) => p.expenses || []), extraCosts: list.flatMap((p) => p.extraCosts || [])
  }
}

// 讀取使用者選的檔案。回傳和 Excel 匯入相同格式的資料
export async function readTripFiles(files, onStage = () => {}) {
  // 全部都是 Excel，而且是我們認得的格式 → 不用 AI，直接讀，好幾個檔案合在一起
  if (files.length && files.every(isExcel)) {
    onStage('讀取 Excel…')
    const got = []
    for (const f of files) { try { got.push(await parseTripExcel(f)) } catch { /* 這個格式不認得 */ } }
    const p = mergeParsed(got.filter((x) => x.items.length || x.expenses.length || x.stays.length || x.extraCosts?.length))
    if (p && got.length === files.length) return { ...p, countries: guessCountries(p.flights, p), source: 'excel', usedAI: false }
  }
  const total = files.reduce((a, f) => a + f.size, 0)
  if (total > MAX_TOTAL * 3) throw new Error('檔案太多或太大，請分幾次匯入。')
  onStage('整理檔案…')
  const parts = [PROMPT]
  for (const f of files) parts.push(...(await toParts(f)))
  const size = parts.reduce((a, p) => a + (typeof p === 'string' ? p.length : p.inlineData.data.length), 0)
  if (size > MAX_TOTAL * 1.4) throw new Error('檔案加起來太大，請分幾次匯入（例如一次 5 張照片）。')
  onStage('AI 正在讀取內容，大約需要 10～60 秒…')
  const r = await ask(parts, tripSchema)
  return normalize(r || {})
}

function normalize(r) {
  const items = (r.items || []).map((x) => ({ date: ymd(x.date), time: hm(x.time), title: (x.title || '').trim(), category: x.category || 'other', note: x.note || '', mapUrl: null }))
    .filter((x) => x.title)
  const stays = (r.stays || []).map((s) => ({ name: (s.name || '').trim(), address: s.address || '', checkIn: ymd(s.checkIn), date: ymd(s.checkIn), checkOut: ymd(s.checkOut), checkInTime: hm(s.checkInTime), bookingNo: s.bookingNo || '', price: Number(s.price) || '', currency: s.currency || '', mapUrl: null }))
    .filter((s) => s.name)
  const flights = (r.flights || []).map((f) => ({ airline: f.airline || '', flightNo: f.flightNo || '', from: (f.from || '').toUpperCase().slice(0, 4), fromName: f.fromName || '', to: (f.to || '').toUpperCase().slice(0, 4), toName: f.toName || '', date: ymd(f.date), dep: hm(f.dep), arrDate: ymd(f.arrDate) || ymd(f.date), arr: hm(f.arr), bookingRef: f.bookingRef || '', status: 'confirmed' }))
    .filter((f) => f.from && f.to)
  const expenses = (r.expenses || []).map((e) => ({ date: ymd(e.date), title: (e.title || '').trim(), amount: Number(e.amount) || 0, currency: (e.currency || '').toUpperCase(), category: e.category || 'other', method: e.method || 'cash', paidBy: '' }))
    .filter((e) => e.amount > 0)
  const allDates = [...items.map((x) => x.date), ...stays.flatMap((s) => [s.checkIn, s.checkOut]), ...flights.map((f) => f.date), ...expenses.map((e) => e.date), ymd(r.startDate), ymd(r.endDate)].filter(Boolean).sort()
  const startDate = ymd(r.startDate) || allDates[0] || ''
  const endDate = ymd(r.endDate) || allDates[allDates.length - 1] || startDate
  const dayNo = (d) => (d && startDate ? Math.round((new Date(d) - new Date(startDate)) / 86400000) + 1 : 1)
  const titles = Object.fromEntries((r.days || []).filter((d) => ymd(d.date)).map((d) => [ymd(d.date), d.title || '']))
  const days = []
  if (startDate) for (let d = startDate, i = 0; d <= endDate && i < 60; i++) {
    days.push({ day: i + 1, date: d, title: titles[d] || '' })
    const nx = new Date(d); nx.setDate(nx.getDate() + 1); d = nx.toISOString().slice(0, 10)
  }
  return {
    name: r.name || '', countries: (r.countries || []).filter((c) => COUNTRIES.some((x) => x.code === c)), travelers: Number(r.travelers) || 0,
    startDate, endDate, days,
    items: items.map((x) => ({ ...x, day: dayNo(x.date) })),
    stays, flights, expenses: expenses.map((e) => ({ ...e, day: dayNo(e.date) })), extraCosts: [], source: 'ai', usedAI: true
  }
}
