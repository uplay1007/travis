import { useState, useEffect, useRef } from 'react'
import styles from './Dialog.module.css'

export type DialogType = 'alert' | 'confirm' | 'prompt' | 'sql'

interface DialogProps {
  type: DialogType
  title: string
  message: string
  defaultValue?: string
  onConfirm: (value?: string) => void
  onCancel: () => void
  lang: 'en' | 'ru'
}

export function Dialog({ type, title, message, defaultValue = '', onConfirm, onCancel, lang }: DialogProps) {
  const [value, setValue] = useState(defaultValue)
  const preview = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = preview.current
    if (el) el.showModal()
    return () => el?.close()
  }, [type])
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (type === 'prompt') {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [type])

  const handleConfirm = () => {
    onConfirm(type === 'prompt' ? value : undefined)
  }

  if (type === 'sql') return (
    <dialog ref={preview} className={styles.sql} onCancel={onCancel} aria-labelledby="preview-title">
      <h3 id="preview-title" className={styles.headerTitle}>{title}</h3>
      <pre tabIndex={0}>{message}</pre>
      <div className={styles.footer}>
        <button autoFocus onClick={onCancel} className={styles.cancelBtn}>{lang === 'ru' ? 'Отмена' : 'Cancel'}</button>
        <button onClick={handleConfirm} className={styles.confirmBtn}>{lang === 'ru' ? 'Экспорт SQL' : 'Export SQL'}</button>
      </div>
    </dialog>
  )

  return (
    <div className={styles.overlay}>
      <div className={styles.modal} onClick={e => e.stopPropagation()}>
        <div className={styles.header}>
          <h3 className={styles.headerTitle}>{title}</h3>
          <button onClick={onCancel} className={styles.closeBtn}>×</button>
        </div>

        <div className={styles.body}>
          <p className={styles.message}>{message}</p>

          {type === 'prompt' && (
            <input
              ref={inputRef}
              value={value}
              onChange={e => setValue(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleConfirm()
                if (e.key === 'Escape') onCancel()
              }}
              className={styles.promptInput}
              placeholder="..."
            />
          )}
        </div>

        <div className={styles.footer}>
          {type !== 'alert' && (
            <button onClick={onCancel} className={styles.cancelBtn}>
              {lang === 'ru' ? 'Отмена' : 'Cancel'}
            </button>
          )}
          <button onClick={handleConfirm} className={styles.confirmBtn}>
            {type === 'alert' ? (lang === 'ru' ? 'Понятно' : 'OK') : (lang === 'ru' ? 'Подтвердить' : 'Confirm')}
          </button>
        </div>
      </div>
    </div>
  )
}
