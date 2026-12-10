import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import styles from './CommentTooltip.module.css'

export function CommentIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 3h10v7H8l-3 3v-3H3zM5.5 6h5" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

export function useCommentTooltip() {
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const [open, setOpen] = useState(false)

  const close = useCallback(() => {
    clearTimeout(timer.current)
    setOpen(false)
  }, [])

  const show = (delay = 0) => {
    clearTimeout(timer.current)
    if (delay && !open) timer.current = setTimeout(() => setOpen(true), delay)
    else setOpen(true)
  }

  const hideSoon = () => {
    clearTimeout(timer.current)
    if (open) timer.current = setTimeout(close, 150)
  }

  useEffect(() => () => clearTimeout(timer.current), [])
  return { open, show, close, hideSoon }
}

export function CommentTooltip({ anchor, id, heading, comment, onDismiss, onPointerEnter, onPointerLeave }: {
  anchor: RefObject<HTMLElement>
  id: string
  heading?: string
  comment?: string
  onDismiss: () => void
  onPointerEnter: () => void
  onPointerLeave: () => void
}) {
  const popupRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = anchor.current
    const popup = popupRef.current
    if (!element || !popup) return

    const position = () => {
      const rect = element.getBoundingClientRect()
      const { width, height } = popup.getBoundingClientRect()
      const margin = 12
      const gap = 8
      const maxX = window.innerWidth - width - margin
      const maxY = window.innerHeight - height - margin
      let x = rect.right + gap
      let y = rect.top + (rect.height - height) / 2
      if (x > maxX) {
        x = rect.left - gap - width
        if (x < margin) {
          x = rect.left
          y = rect.bottom + gap <= maxY ? rect.bottom + gap : rect.top - gap - height
        }
      }
      popup.style.left = `${Math.max(margin, Math.min(x, maxX))}px`
      popup.style.top = `${Math.max(margin, Math.min(y, maxY))}px`
    }

    const closeOutside = (event: Event) => {
      if (event.target instanceof Node && !element.contains(event.target) && !popup.contains(event.target)) onDismiss()
    }
    const closeOnZoom = (event: WheelEvent) => {
      if (event.target instanceof Node && !popup.contains(event.target)) onDismiss()
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDismiss()
    }
    position()
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    window.addEventListener('pointerdown', closeOutside, true)
    window.addEventListener('wheel', closeOnZoom, true)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
      window.removeEventListener('pointerdown', closeOutside, true)
      window.removeEventListener('wheel', closeOnZoom, true)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [anchor, heading, comment, onDismiss])

  return createPortal(
    <div
      ref={popupRef}
      id={id}
      role="tooltip"
      className={styles.tooltip}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      onWheel={event => event.stopPropagation()}
    >
      {heading && <strong className={styles.heading}>{heading}</strong>}
      {comment && <div className={heading ? styles.description : undefined}>{comment}</div>}
    </div>,
    document.body,
  )
}
