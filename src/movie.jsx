import { useEffect, useRef, useState } from 'react'
import { Icon } from './icons.jsx'
import { Sheet } from './ui.jsx'
import { daysBetween } from './util.js'

/* ================= 年度回顧影片 =================
   把這一年的照片在手機／電腦上直接串成影片：片頭 → 每趟（標題卡＋照片）→ 片尾。
   不放花費；國外旅程的標題卡寫天數。可以全螢幕播放，也可以錄成影片檔下載。 */

const W = 1280, H = 720
const FADE = 0.6          // 轉場淡入淡出（秒）
const PHOTO = 2           // 每張照片
const CARD = 2.2          // 每趟的標題卡
const INTRO = 3, OUTRO = 3.6
const FONT = '-apple-system, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif'

const daysOf = (x) => (x.startDate ? daysBetween(x.startDate, x.endDate || x.startDate) + 1 : 0)
const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '')
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const ease = (p) => 1 - Math.pow(1 - clamp(p), 3)
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

// entries：由舊到新；photos：每張帶 eid（屬於哪一趟）
export function buildSegments(year, entries, photos) {
  const segs = [{ kind: 'intro', dur: INTRO }]
  for (const x of entries) {
    const ps = photos.filter((p) => p.eid === x.id)
    segs.push({ kind: 'card', dur: CARD, x, bg: ps[0] })
    ps.forEach((p, i) => segs.push({ kind: 'photo', dur: PHOTO, x, p, i }))
  }
  const abroad = entries.filter((x) => x.scope === 'overseas')
  segs.push({ kind: 'outro', dur: OUTRO, abroadN: abroad.length, abroadDays: abroad.reduce((s, x) => s + daysOf(x), 0) })
  let t = 0
  for (const s of segs) { s.start = t; t += s.dur }
  return { segs, total: t, year, count: entries.length, photoCount: photos.length }
}

/* ---------- 畫面 ---------- */
function text(ctx, str, x, y, size, { weight = 600, alpha = 1, align = 'center', color = '#fff', spacing = 0 } = {}) {
  ctx.save()
  ctx.globalAlpha *= alpha
  ctx.font = `${weight} ${size}px ${FONT}`
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`
  ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = size / 4
  ctx.fillStyle = color
  ctx.fillText(str, x, y)
  ctx.restore()
}

function darkBg(ctx) {
  const g = ctx.createLinearGradient(0, 0, W, H)
  g.addColorStop(0, '#1c1a18'); g.addColorStop(1, '#34302b')
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
}

// 很小的圖放大＝天然的模糊背景（所有瀏覽器都能用）
function blurOf(img) {
  if (img._blur) return img._blur
  const c = document.createElement('canvas'); c.width = 32; c.height = 18
  const k = c.getContext('2d')
  const s = Math.max(32 / img.width, 18 / img.height)
  k.drawImage(img, (32 - img.width * s) / 2, (18 - img.height * s) / 2, img.width * s, img.height * s)
  img._blur = c
  return c
}
function drawBlur(ctx, img, dim = 0.55) {
  ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(blurOf(img), -20, -20, W + 40, H + 40)
  ctx.fillStyle = `rgba(0,0,0,${dim})`; ctx.fillRect(0, 0, W, H)
  ctx.restore()
}

function drawSeg(ctx, m, s, t, imgs) {
  const local = t - s.start
  const p = local / s.dur
  if (s.kind === 'intro') {
    darkBg(ctx)
    const a = ease(local / 1)
    text(ctx, String(m.year), W / 2, H / 2 - 50 + (1 - a) * 20, 150, { weight: 700, alpha: a, spacing: 8 })
    text(ctx, '我們的旅行', W / 2, H / 2 + 60, 44, { weight: 500, alpha: ease((local - 0.4) / 1), spacing: 12 })
    text(ctx, `${m.count} 趟旅程・${m.photoCount} 張照片`, W / 2, H / 2 + 125, 26, { weight: 400, alpha: ease((local - 0.9) / 1) * 0.8 })
  } else if (s.kind === 'card') {
    const bg = s.bg && imgs.get(s.bg.id)
    if (bg) drawBlur(ctx, bg, 0.6); else darkBg(ctx)
    const x = s.x
    const month = `${Number((x.startDate || '').slice(5, 7))} 月`
    const sub = x.scope === 'overseas'
      ? [(x.countries || []).join('・'), `${daysOf(x)} 天`].filter(Boolean).join('　')
      : (x.places || []).map((q) => q.name).join('・')
    const a1 = ease(local / 0.7), a2 = ease((local - 0.25) / 0.7), a3 = ease((local - 0.5) / 0.7)
    text(ctx, month, W / 2, H / 2 - 95, 30, { weight: 500, alpha: a1, spacing: 10 })
    ctx.save(); ctx.globalAlpha = a1; ctx.fillStyle = 'rgba(255,255,255,0.7)'
    ctx.fillRect(W / 2 - 30 * a1, H / 2 - 62, 60 * a1, 2); ctx.restore()
    text(ctx, fit(ctx, x.title || '', 76, W - 160), W / 2, H / 2 + (1 - a2) * 16, 76, { weight: 700, alpha: a2 })
    text(ctx, `${md(x.startDate)}${x.endDate && x.endDate !== x.startDate ? ` – ${md(x.endDate)}` : ''}`, W / 2, H / 2 + 80, 30, { weight: 400, alpha: a3 * 0.9 })
    if (sub) text(ctx, fit(ctx, sub, 28, W - 200), W / 2, H / 2 + 128, 28, { weight: 400, alpha: a3 * 0.8 })
  } else if (s.kind === 'photo') {
    const img = imgs.get(s.p.id)
    if (!img) { darkBg(ctx); return }
    const q = clamp(local / (s.dur + FADE))
    const ratio = img.width / img.height
    const cover = ratio > 1.25 && ratio < 2.3
    // 照片慢慢放大／縮小，方向每張不同
    const zoomIn = s.i % 2 === 0
    const z = zoomIn ? 1 + 0.09 * q : 1.09 - 0.09 * q
    const dx = [1, -1, 0.5, -0.5][s.i % 4] * 24 * (q - 0.5)
    const dy = [0.4, -0.3, -0.5, 0.3][s.i % 4] * 18 * (q - 0.5)
    if (!cover) drawBlur(ctx, img, 0.5)
    const base = cover ? Math.max(W / img.width, H / img.height) : Math.min(W / img.width, (H - 40) / img.height)
    const w = img.width * base * z, h = img.height * base * z
    ctx.save(); ctx.imageSmoothingQuality = 'high'
    if (!cover) { ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 30 }
    ctx.drawImage(img, (W - w) / 2 + dx, (H - h) / 2 + dy, w, h)
    ctx.restore()
    // 角落小字：月份・地點
    const g = ctx.createLinearGradient(0, H - 140, 0, H)
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.45)')
    ctx.fillStyle = g; ctx.fillRect(0, H - 140, W, 140)
    text(ctx, fit(ctx, `${Number((s.x.startDate || '').slice(5, 7))} 月　${s.x.title || ''}`, 26, W - 120), 48, H - 48, 26, { weight: 500, align: 'left', alpha: 0.92 })
  } else if (s.kind === 'outro') {
    darkBg(ctx)
    const a1 = ease(local / 0.8), a2 = ease((local - 0.4) / 0.8), a3 = ease((local - 1) / 0.8)
    text(ctx, `${m.year} 年`, W / 2, H / 2 - 110, 40, { weight: 500, alpha: a1, spacing: 6 })
    text(ctx, `一起去了 ${m.count} 趟旅程`, W / 2, H / 2 - 30, 64, { weight: 700, alpha: a2 })
    if (s.abroadN) text(ctx, `其中 ${s.abroadN} 趟出國，共 ${s.abroadDays} 天`, W / 2, H / 2 + 45, 30, { weight: 400, alpha: a2 * 0.85 })
    text(ctx, '明年見', W / 2, H / 2 + 130, 48, { weight: 600, alpha: a3, spacing: 12 })
    // 最後一秒淡出成黑
    const out = clamp((local - (s.dur - 1)) / 1)
    if (out > 0) { ctx.fillStyle = `rgba(0,0,0,${out})`; ctx.fillRect(0, 0, W, H) }
  }
  void p
}

function fit(ctx, str, size, max) {
  ctx.font = `700 ${size}px ${FONT}`
  if (ctx.measureText(str).width <= max) return str
  let s = str
  while (s.length > 1 && ctx.measureText(s + '…').width > max) s = s.slice(0, -1)
  return s + '…'
}

// 畫第 t 秒的畫面（兩段之間淡入淡出）
export function drawFrame(ctx, m, t, imgs) {
  const { segs } = m
  let i = segs.findIndex((s) => t < s.start + s.dur)
  if (i < 0) i = segs.length - 1
  const s = segs[i]
  ctx.globalAlpha = 1
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H)
  const f = (t - s.start) / FADE
  if (i > 0 && f < 1) {
    drawSeg(ctx, m, segs[i - 1], t, imgs)
    ctx.globalAlpha = ease(f)
    drawSeg(ctx, m, s, t, imgs)
    ctx.globalAlpha = 1
  } else drawSeg(ctx, m, s, t, imgs)
}

/* ---------- 音樂 ---------- */
// 內建配樂：網站自己合成的輕柔鋼琴風（沒有版權問題）
async function makeMusic(total) {
  const sr = 44100
  const oc = new OfflineAudioContext(2, Math.ceil((total + 1) * sr), sr)
  const master = oc.createGain(); master.gain.value = 1.3
  const lp = oc.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600
  const delay = oc.createDelay(1); delay.delayTime.value = 0.36
  const fb = oc.createGain(); fb.gain.value = 0.28
  master.connect(lp); lp.connect(oc.destination)
  lp.connect(delay); delay.connect(fb); fb.connect(delay); fb.connect(oc.destination)
  const f = (m) => 440 * 2 ** ((m - 69) / 12)
  const chords = [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 67]] // Cmaj7 Am7 Fmaj7 G
  const bass = [48, 45, 41, 43]
  const bar = 2.4
  const note = (m, t, len, vol, type = 'sine') => {
    const o = oc.createOscillator(); o.type = type; o.frequency.value = f(m)
    const g = oc.createGain()
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.015)
    g.gain.exponentialRampToValueAtTime(0.0008, t + len)
    o.connect(g); g.connect(master); o.start(t); o.stop(t + len + 0.05)
  }
  for (let t = 0, k = 0; t < total + 1; t += bar, k++) {
    const c = chords[k % 4]
    // 柔和的和弦鋪底
    c.forEach((m) => {
      const o = oc.createOscillator(); o.type = 'triangle'; o.frequency.value = f(m)
      const g = oc.createGain()
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.028, t + 0.8)
      g.gain.linearRampToValueAtTime(0.02, t + bar - 0.1); g.gain.linearRampToValueAtTime(0, t + bar + 0.5)
      o.connect(g); g.connect(master); o.start(t); o.stop(t + bar + 0.6)
    })
    note(bass[k % 4], t, bar, 0.16)
    // 分解和弦
    const arp = [c[0] + 12, c[1] + 12, c[2] + 12, c[3] + 12, c[2] + 24]
    const pat = [0, 2, 1, 3, 4, 3, 2, 1]
    pat.forEach((j, n) => { if (t > 0.4 || n > 1) note(arp[j], t + (n * bar) / 8, 1.1, n % 2 ? 0.045 : 0.065) })
  }
  master.gain.setValueAtTime(1.3, Math.max(0, total - 2.5))
  master.gain.linearRampToValueAtTime(0, total)
  return oc.startRendering()
}

function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null
  // 先找 H.264 的 MP4（iPhone、LINE 都能播）；Safari 的 MP4 一定是 H.264；其他瀏覽器沒有就用 WebM
  const safari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent)
  const list = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1', ...(safari ? ['video/mp4'] : []), 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
  return list.find((t) => MediaRecorder.isTypeSupported?.(t)) || ''
}

/* ---------- 元件 ---------- */
export function YearMovie({ year, entries, photos, onClose }) {
  const [music, setMusic] = useState('builtin') // builtin | file | none
  const [song, setSong] = useState(null)
  const [phase, setPhase] = useState('setup')    // setup | prep | play | rec | done
  const [err, setErr] = useState('')
  const [now, setNow] = useState(0)
  const [paused, setPaused] = useState(false)
  const [showUi, setShowUi] = useState(true)
  const [result, setResult] = useState(null)
  const canvasRef = useRef(null)
  const eng = useRef(null)
  const m = buildSegments(year, entries, photos)
  const canRecord = typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream && pickMime() !== null

  useEffect(() => () => stopAll(), [])
  useEffect(() => () => { if (result?.url) URL.revokeObjectURL(result.url) }, [result])

  function stopAll() {
    const e = eng.current
    if (!e) return
    e.dead = true
    cancelAnimationFrame(e.raf)
    try { e.src?.stop() } catch { /* 已停 */ }
    try { if (e.rec && e.rec.state !== 'inactive') { e.cancelled = true; e.rec.stop() } } catch { /* 忽略 */ }
    e.lock?.release?.().catch(() => {})
    e.ac?.close?.().catch(() => {})
    document.removeEventListener('visibilitychange', e.onVis)
    eng.current = null
  }

  async function start(record) {
    setErr('')
    // 聲音要在按下按鈕的當下開啟（iPhone 的規定）
    const AC = window.AudioContext || window.webkitAudioContext
    const ac = new AC()
    ac.resume?.()
    const e = { ac, record, dead: false }
    eng.current = e
    setPhase('prep')
    try {
      // 照片先全部載好
      const imgs = new Map()
      await Promise.all(photos.map((p) => new Promise((res) => {
        const im = new Image()
        im.onload = () => { imgs.set(p.id, im); res() }
        im.onerror = () => res()
        im.src = p.data
      })))
      e.imgs = imgs
      if (music === 'file' && song) {
        e.buf = await ac.decodeAudioData(await song.arrayBuffer())
        e.loop = true
      } else if (music !== 'none') {
        e.buf = await makeMusic(m.total)
      }
      if (e.dead) return
      e.out = ac.createGain(); e.out.connect(ac.destination)
      if (record) {
        e.dest = ac.createMediaStreamDestination()
        e.out.connect(e.dest)
      }
      setPaused(false)
      setPhase(record ? 'rec' : 'play')
      await new Promise((r) => requestAnimationFrame(r))
      const cv = canvasRef.current
      e.ctx = cv.getContext('2d')
      if (record) {
        const mime = pickMime()
        const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...e.dest.stream.getAudioTracks()])
        const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 6_000_000 })
        const chunks = []
        rec.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data)
        rec.onstop = () => {
          if (e.cancelled) return
          const type = rec.mimeType || mime || 'video/webm'
          const blob = new Blob(chunks, { type })
          const ext = type.includes('mp4') ? 'mp4' : 'webm'
          setResult({ url: URL.createObjectURL(blob), blob, name: `${year}年旅行回顧.${ext}`, ext })
          stopAll()
          setPhase('done')
        }
        e.rec = rec
        rec.start(1000)
        // 錄影時離開畫面會錄壞，直接停掉
        e.onVis = () => { if (document.hidden && eng.current === e) { e.cancelled = true; stopAll(); setErr('錄製時離開了畫面，影片沒有錄完。請再按一次「下載影片」，錄完前不要切走。'); setPhase('setup') } }
        document.addEventListener('visibilitychange', e.onVis)
      }
      try { e.lock = await navigator.wakeLock?.request('screen') } catch { /* 不支援就算了 */ }
      playFrom(0)
      loop()
    } catch (ex) {
      console.error(ex)
      stopAll()
      setErr(music === 'file' ? '這首歌讀不出來，換一首（MP3、M4A）或改用內建配樂試試。' : '影片準備失敗，請再試一次。')
      setPhase('setup')
    }
  }

  function playFrom(offset) {
    const e = eng.current
    if (!e) return
    try { e.src?.stop() } catch { /* 已停 */ }
    e.src = null
    const ac = e.ac
    e.t0 = ac.currentTime - offset
    if (e.buf) {
      const src = ac.createBufferSource()
      src.buffer = e.buf
      src.loop = !!e.loop
      const g = ac.createGain()
      const left = m.total - offset
      g.gain.setValueAtTime(0, ac.currentTime)
      g.gain.linearRampToValueAtTime(1, ac.currentTime + 0.3)
      if (e.loop) { g.gain.setValueAtTime(1, ac.currentTime + Math.max(0.3, left - 3)); g.gain.linearRampToValueAtTime(0, ac.currentTime + left) }
      src.connect(g); g.connect(e.out)
      src.start(0, e.loop ? offset % e.buf.duration : Math.min(offset, e.buf.duration - 0.01))
      e.src = src
    }
  }

  function loop() {
    const e = eng.current
    if (!e || e.dead) return
    const t = e.ac.currentTime - e.t0
    drawFrame(e.ctx, m, Math.min(t, m.total - 0.001), e.imgs)
    setNow(t)
    if (t >= m.total) {
      if (e.rec) { try { e.src?.stop() } catch { /* 忽略 */ } e.rec.stop(); return }
      e.finished = true
      setPaused(true); setShowUi(true)
      return
    }
    e.raf = requestAnimationFrame(loop)
  }

  function togglePause() {
    const e = eng.current
    if (!e) return
    if (e.finished) { e.finished = false; e.ac.resume(); setPaused(false); playFrom(0); loop(); return }
    if (paused) { e.ac.resume(); setPaused(false) } else { e.ac.suspend(); setPaused(true) }
  }

  function skip(dir) {
    const e = eng.current
    if (!e || e.finished) return
    const t = e.ac.currentTime - e.t0
    const starts = m.segs.map((s) => s.start)
    const target = dir > 0 ? starts.find((s) => s > t + 0.05) : [...starts].reverse().find((s) => s < t - 1) ?? 0
    if (target === undefined) return
    playFrom(target)
  }

  function closeAll() { stopAll(); onClose() }

  async function share() {
    try {
      const file = new File([result.blob], result.name, { type: result.blob.type })
      await navigator.share({ files: [file], title: `${year} 年旅行回顧` })
    } catch { /* 使用者取消 */ }
  }
  const canShare = result && typeof navigator.canShare === 'function' && (() => { try { return navigator.canShare({ files: [new File([result.blob], result.name, { type: result.blob.type })] }) } catch { return false } })()

  if (phase === 'setup' || phase === 'done') {
    return (
      <Sheet title={phase === 'done' ? '影片做好了' : '回顧影片'} onClose={closeAll}>
        {phase === 'done' ? (
          <>
            <video className="movie-preview" src={result.url} controls playsInline />
            <p className="small muted">{result.ext === 'webm' ? '這是 WebM 格式，LINE 和大部分手機都能播；少數舊電腦如果打不開，可以用 Safari 再錄一次就會是 MP4。' : 'MP4 格式，可以傳 LINE 或存到相簿。'}</p>
            <div className="row gap10">
              <a className="btn primary flex1" href={result.url} download={result.name}><Icon name="download" size={16} />下載影片</a>
              {canShare && <button className="btn flex1" onClick={share}>分享…</button>}
            </div>
          </>
        ) : (
          <>
            <p className="small muted" style={{ margin: 0 }}>{m.count} 趟旅程、{m.photoCount} 張照片，影片大約 {fmtTime(m.total)}。</p>
            <div className="field">
              <span>背景音樂</span>
              <div className="chips">
                {[['builtin', '內建配樂'], ['file', '選自己的歌'], ['none', '不要音樂']].map(([k, l]) => (
                  <button key={k} type="button" className={`chip ${music === k ? 'on' : ''}`} onClick={() => setMusic(k)}>{l}</button>
                ))}
              </div>
            </div>
            {music === 'file' && (
              <label className="field">
                <span>選一首歌（只在這台裝置上使用，不會上傳）</span>
                <input type="file" accept="audio/*" onChange={(e) => setSong(e.target.files?.[0] || null)} />
              </label>
            )}
            {err && <p className="error">{err}</p>}
            <button className="btn primary" disabled={music === 'file' && !song} onClick={() => start(false)}><Icon name="play" size={16} />播放</button>
            {canRecord ? (
              <>
                <button className="btn" disabled={music === 'file' && !song} onClick={() => start(true)}><Icon name="download" size={16} />下載影片</button>
                <p className="small muted" style={{ margin: 0 }}>下載時影片會從頭播一次（約 {fmtTime(m.total)}），錄完自動存好。錄製中請不要鎖螢幕或切到別的 App。</p>
              </>
            ) : <p className="small muted" style={{ margin: 0 }}>這個瀏覽器不能存成影片檔，可以改用電腦的 Chrome 或 iPhone 的 Safari。</p>}
          </>
        )}
      </Sheet>
    )
  }

  return (
    <div className="movie" onClick={() => phase === 'play' && setShowUi((v) => !v)}>
      <canvas ref={canvasRef} width={W} height={H} className="movie-canvas" />
      {phase === 'prep' && <div className="movie-msg"><div className="spinner" />準備照片和音樂…</div>}
      {phase === 'rec' && (
        <div className="movie-bar rec" onClick={(e) => e.stopPropagation()}>
          <span className="rec-dot" />錄製中 {fmtTime(Math.min(now, m.total))} / {fmtTime(m.total)}・請不要離開畫面
          <button className="btn small" onClick={() => { const e = eng.current; if (e) e.cancelled = true; stopAll(); setPhase('setup') }}>取消</button>
        </div>
      )}
      {phase === 'play' && showUi && (
        <div className="movie-bar" onClick={(e) => e.stopPropagation()}>
          <button className="icon-btn plain" aria-label="上一段" onClick={() => skip(-1)}><Icon name="chevronLeft" /></button>
          <button className="icon-btn plain" aria-label={paused ? '播放' : '暫停'} onClick={togglePause}><Icon name={paused ? 'play' : 'pause'} /></button>
          <button className="icon-btn plain" aria-label="下一段" onClick={() => skip(1)}><Icon name="chevronRight" /></button>
          <div className="movie-progress"><i style={{ width: `${clamp(now / m.total) * 100}%` }} /></div>
          <span className="small">{fmtTime(Math.min(now, m.total))} / {fmtTime(m.total)}</span>
          <button className="icon-btn plain" aria-label="關閉" onClick={closeAll}><Icon name="close" /></button>
        </div>
      )}
    </div>
  )
}
