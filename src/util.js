const WEEK = ['日', '一', '二', '三', '四', '五', '六']

export function todayStr() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function toDate(s) {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function daysBetween(a, b) {
  return Math.round((toDate(b) - toDate(a)) / 86400000)
}

export function fmtDate(s, withWeek = false) {
  if (!s) return ''
  const d = toDate(s)
  const t = `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`
  return withWeek ? `${t}（${WEEK[d.getDay()]}）` : t
}

export function fmtRange(a, b) {
  if (!a) return ''
  const da = toDate(a), db = toDate(b || a)
  const left = `${da.getFullYear()}.${da.getMonth() + 1}.${da.getDate()}`
  const right = da.getFullYear() === db.getFullYear() ? `${db.getMonth() + 1}.${db.getDate()}` : `${db.getFullYear()}.${db.getMonth() + 1}.${db.getDate()}`
  return `${left} – ${right}`
}

export function tripLength(a, b) {
  const n = daysBetween(a, b) + 1
  return n > 1 ? `${n} 天 ${n - 1} 夜` : '1 天'
}

// 回傳旅程狀態：upcoming / ongoing / past
export function tripStatus(trip) {
  const t = todayStr()
  if (t < trip.startDate) {
    const n = daysBetween(t, trip.startDate)
    return { kind: 'upcoming', label: n === 0 ? '今天出發' : `還有 ${n} 天` }
  }
  if (t > (trip.endDate || trip.startDate)) return { kind: 'past', label: '已結束' }
  return { kind: 'ongoing', label: `旅途中・第 ${daysBetween(trip.startDate, t) + 1} 天` }
}

export function money(n, currency) {
  const v = Math.round(Number(n) || 0).toLocaleString('en-US')
  const sym = { JPY: '¥', TWD: 'NT$', USD: 'US$', KRW: '₩', EUR: '€', GBP: '£', CNY: '¥', HKD: 'HK$' }[currency]
  return sym ? `${sym}${v}` : `${v} ${currency}`
}

// 把照片縮小成適合手機看的大小，回傳 data URL（約 100–300 KB）
export function compressImage(file, maxSide = 1280, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * scale)
      c.height = Math.round(img.height * scale)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url)
      resolve(c.toDataURL('image/jpeg', quality))
    }
    img.onerror = reject
    img.src = url
  })
}

// 匯率：免費來源 open.er-api.com，每天更新一次，存在手機裡
export async function getRate(from, to = 'TWD') {
  if (from === to) return 1
  const key = `rate_${from}_${to}`
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null')
    if (cached && cached.day === todayStr()) return cached.rate
  } catch { /* 忽略 */ }
  try {
    const res = await fetch(`https://open.er-api.com/v6/latest/${from}`)
    const data = await res.json()
    const rate = data?.rates?.[to]
    if (rate) {
      try { localStorage.setItem(key, JSON.stringify({ day: todayStr(), rate })) } catch { /* 忽略 */ }
      return rate
    }
  } catch { /* 沒網路 */ }
  try {
    const old = JSON.parse(localStorage.getItem(key) || 'null')
    return old ? old.rate : null
  } catch { return null }
}

export function localTime(tz) {
  try {
    return new Intl.DateTimeFormat('zh-TW', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
  } catch { return '' }
}

// 與台灣的時差（小時）
export function tzDiff(tz) {
  try {
    const now = new Date()
    const part = (zone) => {
      const s = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour12: false, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).format(now)
      return new Date(s).getTime()
    }
    const h = Math.round((part(tz) - part('Asia/Taipei')) / 3600000)
    if (h === 0) return '與台灣相同'
    return h > 0 ? `比台灣快 ${h} 小時` : `比台灣慢 ${-h} 小時`
  } catch { return '' }
}

// 某時區的當地時間 → 實際時間點（毫秒）
function tzOffsetMs(tz, utcMs) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]))
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second)
  return asUtc - utcMs
}
export function zonedTime(dateStr, timeStr, tz) {
  if (!dateStr || !timeStr) return null
  const [y, m, d] = dateStr.split('-').map(Number)
  const [hh, mm] = timeStr.split(':').map(Number)
  const guess = Date.UTC(y, m - 1, d, hh, mm)
  try {
    const off = tzOffsetMs(tz, guess)
    return guess - tzOffsetMs(tz, guess - off)
  } catch { return guess }
}
export function durationText(ms) {
  if (ms == null || !isFinite(ms) || ms <= 0) return ''
  const min = Math.round(ms / 60000)
  const h = Math.floor(min / 60), m = min % 60
  return h ? (m ? `${h} 小時 ${m} 分` : `${h} 小時`) : `${m} 分`
}
export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}
export function nowHM() {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
