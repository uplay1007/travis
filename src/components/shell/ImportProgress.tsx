import { useEffect, useRef } from 'react'
import type { Lang } from '../../i18n'
import styles from '../ui/Dialog.module.css'

export function ImportProgress({ lang, cancel }: { lang: Lang; cancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const modal = ref.current!
    const timer = setTimeout(() => modal.showModal(), 250)
    return () => { clearTimeout(timer); modal.close() }
  }, [])

  return <dialog ref={ref} className={styles.progress} onCancel={cancel} aria-labelledby="import-title">
    <span id="import-title">{lang === 'ru' ? 'Проверяем схему…' : 'Checking schema…'}</span>
    <button className={styles.cancelBtn} onClick={cancel}>{lang === 'ru' ? 'Отмена' : 'Cancel'}</button>
  </dialog>
}
