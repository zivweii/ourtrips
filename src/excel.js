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
  if (!plan && !spend) throw new Error('找不到「行程表」或「消費紀錄」工作表')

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

