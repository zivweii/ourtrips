import { useRef, useState } from 'react'

// 拖拉排序：按住把手上下拖，放開後呼叫 onReorder(從第幾個, 到第幾個)
export function useDragSort(count, onReorder) {
  const refs = useRef([])
  const [drag, setDrag] = useState(null)
  const start = (e, i) => {
    e.preventDefault()
    const rects = refs.current.slice(0, count).map((el) => el.getBoundingClientRect())
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ from: i, to: i, dy: 0, y0: e.clientY, rects })
  }
  const move = (e) => {
    if (!drag) return
    const dy = e.clientY - drag.y0
    const r = drag.rects[drag.from]
    const mid = r.top + r.height / 2 + dy
    const to = drag.rects.filter((rc, j) => j !== drag.from && rc.top + rc.height / 2 < mid).length
    setDrag({ ...drag, dy, to })
  }
  const end = () => {
    if (!drag) return
    const { from, to } = drag
    setDrag(null)
    if (from !== to) onReorder(from, to)
  }
  const shiftOf = (i) => {
    if (!drag || i === drag.from) return 0
    const h = drag.rects[drag.from].height
    if (drag.from < drag.to && i > drag.from && i <= drag.to) return -h
    if (drag.to < drag.from && i >= drag.to && i < drag.from) return h
    return 0
  }
  // 每一列要加的屬性
  const rowProps = (i) => ({
    ref: (el) => { refs.current[i] = el },
    className: drag && drag.from === i ? 'dragging' : '',
    style: { transform: `translateY(${drag && drag.from === i ? drag.dy : shiftOf(i)}px)` }
  })
  // 把手要加的屬性（滑鼠、手指都可以）
  const handleProps = (i) => ({ onPointerDown: (e) => start(e, i), onPointerMove: move, onPointerUp: end, onPointerCancel: end })
  return { rowProps, handleProps, dragging: !!drag }
}
