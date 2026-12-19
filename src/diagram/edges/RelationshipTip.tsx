import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { Ends } from '../../types/schema'
import type { Lang } from '../../i18n'
import { simpleEnds } from '../../utils/cardinality'
import styles from './OrthoEdge.module.css'

interface Props {
  x: number
  y: number
  source: string
  target: string
  ends: Ends
  lang: Lang
  readOnly: boolean
}

export function RelationshipTip({ x, y, source, target, ends, lang, readOnly }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const left = Math.min(x - el.offsetWidth / 2, innerWidth - el.offsetWidth - 8)
    const top = y - el.offsetHeight - 14
    el.style.left = Math.max(8, left) + 'px'
    el.style.top = (top < 8 ? y + 14 : top) + 'px'
  }, [x, y])
  const ru = lang === 'ru'
  const pair = simpleEnds(ends)
  const name = pair.source === '1'
    ? pair.target === '1' ? (ru ? 'Один к одному' : 'One to one') : (ru ? 'Один ко многим' : 'One to many')
    : pair.target === '1' ? (ru ? 'Многие к одному' : 'Many to one') : (ru ? 'Многие ко многим' : 'Many to many')
  return createPortal(<div role="tooltip" ref={ref} className={styles.tip}>
    <strong>{name} · {pair.source}:{pair.target}</strong>
    <div><code>{source}</code><b>{ends.source}</b></div>
    <div><code>{target}</code><b>{ends.target}</b></div>
    {!readOnly && <small>{ru ? 'Нажмите на связь для редактирования' : 'Click the relationship to edit'}</small>}
  </div>, document.body)
}
