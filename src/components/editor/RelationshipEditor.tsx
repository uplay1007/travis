import { useEffect, useRef, useState } from 'react'
import type { Lang } from '../../i18n'
import type { Cardinality, Column, Ends, ForeignKey, Table } from '../../types/schema'
import { formatRelation } from '../../utils/relationChecks'
import { inferEnds } from '../../utils/cardinality'
import styles from './RelationshipEditor.module.css'

const choices: Record<Cardinality, Record<Lang, string>> = {
  '0..1': { en: 'Zero or one', ru: 'Ноль или один' },
  '1..1': { en: 'Exactly one', ru: 'Ровно один' },
  '0..N': { en: 'Zero or more', ru: 'Ноль или больше' },
  '1..N': { en: 'One or more', ru: 'Один или больше' },
}

interface Props {
  lang: Lang
  table: Table
  column: Column
  pendingKey?: ForeignKey
  onBack?: () => void
  onSave: (ends?: Partial<Ends>) => void
  onClose: () => void
}

export function RelationshipEditor({ lang, table, column, pendingKey, onBack, onSave, onClose }: Props) {
  const fk = pendingKey ?? column.foreignKey!
  const [ends, setEnds] = useState<Partial<Ends>>(fk.ends ?? {})
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  const ru = lang === 'ru'
  const inferred = inferEnds(table, column)
  const source = table.name + '.' + column.name
  const target = fk.table + '.' + fk.column
  function picker(side: keyof Ends, label: string) {
    return <label>
      <code>{label}</code>
      <span className={styles.selectWrap}>
        <select value={ends[side] ?? ''} onChange={event => {
          const next = { ...ends }
          if (event.target.value) next[side] = event.target.value as Cardinality
          else delete next[side]
          setEnds(next)
        }}>
          <option value="">{ru ? 'Авто' : 'Auto'} ({inferred[side]})</option>
          {Object.entries(choices).map(([range, name]) =>
            <option value={range} key={range}>{range} · {name[lang]}</option>)}
        </select>
      </span>
    </label>
  }
  return <dialog ref={dialog} className={styles.dialog} onCancel={onClose} aria-labelledby="relationship-title"
    onClick={event => { if (event.target === dialog.current) onClose() }}>
    <form onSubmit={event => { event.preventDefault(); onSave(ends.source || ends.target ? ends : undefined) }}>
      <h2 id="relationship-title">{ru ? 'Редактировать связь' : 'Edit relationship'}</h2>
      <div className={styles.pickers}>
        {fk.reversed ? picker('target', target) : picker('source', source)}
        {fk.reversed ? picker('source', source) : picker('target', target)}
      </div>
      <pre>{formatRelation(table.name, column.name, { ...fk, ends })}</pre>
      <p>{ru ? 'Ручные значения меняют диаграмму. Ограничения SQL сохраняются.' :
        'Manual values change the diagram only. SQL constraints stay unchanged.'}</p>
      <footer>
        {onBack && <button className={styles.back} type="button" onClick={onBack}>{ru ? 'Назад' : 'Back'}</button>}
        <button type="button" onClick={onClose}>{ru ? 'Отмена' : 'Cancel'}</button>
        <button type="submit">{pendingKey ? (ru ? 'Подтвердить' : 'Confirm') : (ru ? 'Сохранить' : 'Save')}</button>
      </footer>
    </form>
  </dialog>
}
