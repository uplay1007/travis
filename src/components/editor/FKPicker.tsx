import { RelationshipEditor } from './RelationshipEditor'
import { useState, useEffect } from 'react'
import type { Column, Table, ForeignKey } from '../../types/schema'
import { tableColor } from '../../utils/colors'
import type { Lang } from '../../i18n'
import styles from './FKPicker.module.css'

interface Props {
  tables: Table[]
  lang: Lang
  source: Table
  column: Column
  onChange: (fk: ForeignKey | undefined) => void
  onClose: () => void
}

export function FKPicker({ tables, lang, source, column, onChange, onClose }: Props) {
  const value = column.foreignKey
  const [pendingKey, setPendingKey] = useState<ForeignKey>()
  const [selectedTable, setSelectedTable] = useState<Table | null>(null)

  useEffect(() => {
    if (pendingKey) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedTable) setSelectedTable(null)
        else onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pendingKey, selectedTable, onClose])

  if (pendingKey) {
    return <RelationshipEditor lang={lang} table={source} column={column} pendingKey={pendingKey}
      onBack={() => setPendingKey(undefined)} onClose={onClose}
      onSave={ends => {
        onChange({ ...pendingKey, ends })
        onClose()
      }} />
  }

  return (
    <div
      className={styles.overlay}
      onClick={() => selectedTable ? setSelectedTable(null) : onClose()}
    >
      <div className={styles.modal} onClick={e => e.stopPropagation()}>
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            {selectedTable && (
              <button onClick={() => setSelectedTable(null)} className={styles.backBtn}>
                ←
              </button>
            )}
            <span className={styles.headerTitle}>
              {selectedTable ? (
                <>
                  <span style={{ color: tableColor(selectedTable.name) }}>{selectedTable.name}</span>
                  <span className={styles.headerSub}>— pick column</span>
                </>
              ) : 'Link foreign key'}
            </span>
          </div>
          <button onClick={onClose} className={styles.closeBtn}>×</button>
        </div>

        <div className={styles.body}>
          {selectedTable && (
            <p className={styles.columnHint}>
              {lang === 'ru' ? 'Можно выбрать любой столбец. Для внешнего ключа в SQL нужен уникальный столбец.' :
                'Choose any column. A SQL foreign key requires a unique target.'}
            </p>
          )}
          {!selectedTable ? (
            <>
              {value && (
                <>
                  <button className={styles.tableBtn} onClick={() => setPendingKey(value)}>
                    {lang === 'ru' ? 'Настроить связь' : 'Edit relationship'}
                    <span className={styles.tableArrow}>›</span>
                  </button>
                  <button
                    onClick={() => { onChange(undefined); onClose() }}
                    className={styles.clearBtn}
                  >
                    <span className={styles.clearBtnIcon}>✕</span>
                    <span>Clear link</span>
                    <span className={styles.clearBtnCurrent}>{value.table}.{value.column}</span>
                  </button>
                  <div className={styles.divider} />
                </>
              )}
              {tables.map(tbl => (
                <button
                  key={tbl.name}
                  onClick={() => setSelectedTable(tbl)}
                  className={styles.tableBtn}
                >
                  <span
                    className={styles.tableBtnName}
                    style={{ color: tableColor(tbl.name) }}
                  >
                    {tbl.name}
                  </span>
                  <div className={styles.tableBtnRight}>
                    {tbl.tags?.map(tag => (
                      <span key={tag} className={styles.tag}>#{tag}</span>
                    ))}
                    <span className={styles.tableArrow}>›</span>
                  </div>
                </button>
              ))}
            </>
          ) : (
            selectedTable.columns.map(col => {
              const isSelected = value?.table === selectedTable.name && value?.column === col.name
              return (
                <button
                  key={col.name}
                  onClick={() => setPendingKey(isSelected ? value : { table: selectedTable.name, column: col.name })}
                  className={styles.colBtn}
                >
                  <div className={styles.colBtnLeft}>
                    <span
                      className={styles.radio}
                      style={{
                        '--radio-border': isSelected ? '#6366f1' : 'rgba(var(--overlay-rgb),0.3)',
                        '--radio-bg': isSelected ? '#6366f1' : 'transparent',
                      } as React.CSSProperties}
                    >
                      {isSelected && <span className={styles.radioDot} />}
                    </span>
                    <span className={styles.colName}>{col.name}</span>
                    {col.primaryKey && <span className={styles.tag}>PK</span>}
                    {col.unique && <span className={styles.tag}>UQ</span>}
                    {col.foreignKey && <span className={styles.tag}>FK</span>}
                  </div>
                  <span className={styles.colType}>{col.type}</span>
                </button>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
