import { useId, useRef, useState } from 'react'
import { tableAccent } from '../../utils/colors'
import type { Table } from '../../types/schema'
import { T, type Lang } from '../../i18n'
import { CommentTooltip, TABLE_HOVER_DELAY, useCommentTooltip } from '../ui/CommentTooltip'
import styles from './Sidebar.module.css'

interface Props {
  tables: Table[]
  lang: Lang
  readOnly: boolean
  width: number
  onLangToggle: () => void
  onNew: () => void
  onEdit: (table: Table) => void
  onDelete: (tableName: string) => void
}

export function Sidebar({ tables, lang, readOnly, width, onNew, onEdit, onDelete }: Props) {
  const t = T[lang]
  const [search, setSearch] = useState('')
  const filtered = search.trim()
    ? tables.filter(t => t.name.toLowerCase().includes(search.toLowerCase()))
    : tables

  return (
    <div className={styles.sidebar} style={{ width }}>
      <div className={styles.newBtnWrap}>
        <button onClick={onNew} disabled={readOnly} className={styles.newBtn}>
          {t.newTable}
        </button>
      </div>

      <div className={styles.countRow}>
        <span className={styles.countLabel}>Tables</span>
        <span className={styles.countValue}>{tables.length}</span>
      </div>

      {tables.length > 8 && (
        <div className={styles.searchWrap}>
          <input
            className={styles.searchInput}
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search tables…"
          />
        </div>
      )}

      <div className={styles.list}>
        {filtered.map(table => <SidebarRow key={table.name} table={table} readOnly={readOnly} onEdit={onEdit} onDelete={onDelete} />)}
      </div>

    </div>
  )
}

function SidebarRow({ table, readOnly, onEdit, onDelete }: Pick<Props, 'readOnly' | 'onEdit' | 'onDelete'> & { table: Table }) {
  const color = tableAccent(table)
  const anchor = useRef<HTMLDivElement>(null)
  const id = useId()
  const tip = useCommentTooltip()
  return (
    <div className={styles.tableItem} ref={anchor}
      onPointerEnter={e => { if (e.pointerType !== 'touch' && !e.buttons) tip.show(TABLE_HOVER_DELAY) }}
      onPointerLeave={tip.hideSoon}
      onPointerDown={tip.close}
      onFocus={e => { if (e.target.matches(':focus-visible')) tip.show() }}
      onBlur={tip.close}
    >
      <span
        className={styles.dot}
        style={{ '--dot-color': color, '--dot-glow': `${color}88` } as React.CSSProperties}
      />

      <div className={styles.nameCol}>
        <button className={styles.tableName} disabled={readOnly} aria-describedby={tip.open ? id : undefined} onClick={() => onEdit(table)}>
          {table.name}
        </button>
        {table.tags && table.tags.length > 0 && (
          <div className={styles.tagList}>
            {table.tags.map(tag => (
              <span key={tag} className={styles.tag}>#{tag}</span>
            ))}
          </div>
        )}
      </div>

      <span className={styles.colCount}>{table.columns.length}</span>

      <div className={styles.actions}>
        <button onClick={() => onEdit(table)} disabled={readOnly} className={styles.editBtn} title="Edit">✏️</button>
        <button onClick={() => onDelete(table.name)} disabled={readOnly} className={styles.deleteBtn} title="Delete">🗑️</button>
      </div>
      {tip.open && <CommentTooltip anchor={anchor} id={id} heading={table.name}
        tags={table.tags} comment={table.comment} onDismiss={tip.close}
        onPointerEnter={() => tip.show()} onPointerLeave={tip.hideSoon} />}
    </div>
  )
}
