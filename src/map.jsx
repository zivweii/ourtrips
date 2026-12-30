import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

// 免費地圖：OpenStreetMap
const TILE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'

function pinIcon(label, dim, cls) {
  return L.divIcon({
    className: 'pin-wrap',
    html: `<span class="pin${dim ? ' dim' : ''}${cls ? ` ${cls}` : ''}">${label}</span>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13]
  })
}

/**
 * groups: [{ points: [{lat, lng, label, title}], dim }]
 * 每一組依順序連線，數字標在點上
 */
export function RouteMap({ groups, center = [36.2, 138.25], zoom = 5, height = 220, interactive = true }) {
  const box = useRef(null)
  const map = useRef(null)
  const layer = useRef(null)

  useEffect(() => {
    map.current = L.map(box.current, {
      zoomControl: interactive, attributionControl: true, scrollWheelZoom: false,
      dragging: interactive, touchZoom: interactive, doubleClickZoom: interactive
    }).setView(center, zoom)
    L.tileLayer(TILE, { maxZoom: 19, attribution: ATTR }).addTo(map.current)
    layer.current = L.layerGroup().addTo(map.current)
    return () => { map.current.remove(); map.current = null }
  }, [])

  useEffect(() => {
    const m = map.current
    if (!m) return
    layer.current.clearLayers()
    const all = []
    groups.forEach((g) => {
      const pts = g.points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
      if (pts.length > 1 && g.line !== false) {
        L.polyline(pts.map((p) => [p.lat, p.lng]), { color: g.dim ? '#9CA3AF' : '#1F2937', weight: 2.5, dashArray: '6 5', opacity: 0.9 }).addTo(layer.current)
      }
      pts.forEach((p) => {
        L.marker([p.lat, p.lng], { icon: pinIcon(p.label, g.dim, p.cls || g.cls), title: p.title, keyboard: false })
          .bindTooltip(p.title, { direction: 'top', offset: [0, -12] }).addTo(layer.current)
        all.push([p.lat, p.lng])
      })
    })
    if (all.length === 1) m.setView(all[0], 10)
    else if (all.length > 1) m.fitBounds(all, { padding: [28, 28], maxZoom: 15 })
    else m.setView(center, zoom)
    setTimeout(() => m.invalidateSize(), 50)
  }, [JSON.stringify(groups)])

  return <div ref={box} className="route-map" style={{ height }} role="region" aria-label="行程地圖" />
}

// 用 OpenStreetMap 免費搜尋地點（一秒最多一次）
let last = 0
export async function searchPlace(q, countryCodes = []) {
  const wait = Math.max(0, 1100 - (Date.now() - last))
  if (wait) await new Promise((r) => setTimeout(r, wait))
  last = Date.now()
  const cc = countryCodes.length ? `&countrycodes=${countryCodes.map((c) => c.toLowerCase()).join(',')}` : ''
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=zh-TW${cc}&q=${encodeURIComponent(q)}`
  const res = await fetch(url)
  if (!res.ok) throw new Error('search failed')
  const list = await res.json()
  return list.map((x) => ({ lat: Number(x.lat), lng: Number(x.lon), name: x.name || x.display_name.split(',')[0], address: x.display_name }))
}
