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

export const TABLE_HOVER_DELAY = 500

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

export function CommentTooltip({ anchor, id, heading, comment, tags, aboveCard = false, onDismiss, onPointerEnter, onPointerLeave }: {
  anchor: RefObject<HTMLElement>
  id: string
  heading?: string
  comment?: string
  tags?: string[]
  aboveCard?: boolean
  onDismiss: () => void
  onPointerEnter: () => void
  onPointerLeave: () => void
}) {
  const popupRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = anchor.current
    const popup = popupRef.current
    if (!element || !popup) return

    const viewport = aboveCard ? element.closest('.react-flow__viewport') : null
    const position = () => {
      const rect = element.getBoundingClientRect()
      const margin = 12
      const gap = 8
      if (aboveCard && viewport) {
        const zoom = new DOMMatrixReadOnly(getComputedStyle(viewport).transform).a
        const space = gap * zoom
        const above = rect.top - space - margin
        const below = window.innerHeight - rect.bottom - space - margin
        const onTop = above >= rect.height || above >= below
        const verticalRoom = Math.max(above, below)
        const width = Math.min(rect.width, window.innerWidth - 2 * margin)
        let height = rect.height
        let x = rect.left
        let y: number
        if (verticalRoom >= Math.min(height, 40 * zoom)) {
          height = Math.min(height, onTop ? above : below)
          y = onTop ? rect.top - space - height : rect.bottom + space
        } else {
          // A tall card may occupy the full viewport height. Keep the preview beside it.
          const rightRoom = window.innerWidth - margin - rect.right - space
          const leftRoom = rect.left - space - margin
          if (Math.max(rightRoom, leftRoom) < width) {
            popup.style.visibility = 'hidden'
            return
          }
          x = rightRoom >= width ? rect.right + space : rect.left - space - width
          height = Math.min(height, window.innerHeight - 2 * margin)
          y = Math.max(margin, Math.min(rect.top, window.innerHeight - margin - height))
        }
        // Size the entire panel in diagram units, then apply the canvas zoom once.
        popup.style.visibility = ''
        popup.style.width = `${width / zoom}px`
        popup.style.height = `${height / zoom}px`
        popup.style.transform = `scale(${zoom})`
        popup.style.left = `${Math.max(margin, Math.min(x, window.innerWidth - margin - width))}px`
        popup.style.top = `${y}px`
        return
      }
      const { width, height } = popup.getBoundingClientRect()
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
    const moves = viewport && new MutationObserver(position)
    if (viewport) moves?.observe(viewport, { attributes: true, attributeFilter: ['style'] })
    const resize = aboveCard && new ResizeObserver(position)
    if (resize) resize.observe(element)
    if (!aboveCard) window.addEventListener('wheel', closeOnZoom, true)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      moves?.disconnect()
      if (resize) resize.disconnect()
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
      window.removeEventListener('pointerdown', closeOutside, true)
      window.removeEventListener('wheel', closeOnZoom, true)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [anchor, heading, comment, tags, aboveCard, onDismiss])

  return createPortal(
    <div
      ref={popupRef}
      id={id}
      role="tooltip"
      className={aboveCard ? `${styles.tooltip} ${styles.cardTooltip}` : styles.tooltip}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      onWheel={event => event.stopPropagation()}
    >
      {heading && <strong className={styles.heading}>{heading}</strong>}
      {!!tags?.length && <div className={styles.tags}>
        {tags.map(tag => <span key={tag}>#{tag}</span>)}
      </div>}
      {comment && <div className={heading ? styles.description : undefined}>{comment}</div>}
    </div>,
    document.body,
  )
}
