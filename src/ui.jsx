import { useEffect } from 'react'
import { Icon } from './icons.jsx'

export function Splash() {
  return <div className="center-screen"><div className="spinner" aria-label="載入中" /></div>
}

export function Sheet({ title, onClose, children }) {
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])
  return (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn plain" aria-label="關閉" onClick={onClose}><Icon name="close" /></button>
        </div>
        <div className="sheet-body stack gap14">{children}</div>
      </div>
    </div>
  )
}

export function Confirm({ title, message, okText = '確定', danger, onOk, onCancel }) {
  return (
    <div className="sheet-backdrop center" onClick={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        <p className="muted">{message}</p>
        <div className="row gap10">
          <button className="btn flex1" onClick={onCancel}>取消</button>
          <button className={`btn flex1 ${danger ? 'danger' : 'primary'}`} onClick={onOk}>{okText}</button>
        </div>
      </div>
    </div>
  )
}
