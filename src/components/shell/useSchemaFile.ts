import { useDialog } from '../../contexts/DialogContext'
import { largeSchemaStats } from '../../utils/schemaValidation'
import { importSchema } from '../../utils/importSchema'
import { useEffect, useRef, useState } from 'react'
import { schemaFileExtensions } from '../../utils/parsers'
import { openFilePicker, supportsFileSystemAccess } from '../../utils/fileAccess'
import { T, type Lang } from '../../i18n'
import type { Schema } from '../../types/schema'

export interface OpenResult {
  schema: Schema
  fileHandle?: FileSystemFileHandle
  fileModified?: number
  positions?: Record<string, { x: number; y: number }>
  saveId?: string
  saveName?: string
  savedAt?: string
}

export function useSchemaFile(lang: Lang, onOpen: (result: OpenResult) => void | Promise<void>) {
  const t = T[lang]
  const dialog = useDialog()
  const fileInput = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [isOpening, setIsOpening] = useState(false)

  const pending = useRef<AbortController | null>(null)
  const cancel = () => pending.current?.abort()
  useEffect(() => () => pending.current?.abort(), [])

  const openSchema = async (file?: File, handleRequest?: Promise<FileSystemFileHandle | null>) => {
    if (pending.current) return
    const request = new AbortController()
    pending.current = request
    setError('')
    setIsOpening(true)
    try {
      const handle = await handleRequest
      if (!file) file = await handle?.getFile()
      if (!file || request.signal.aborted) return
      const { schema, type } = await importSchema(file, request.signal)
      if (request.signal.aborted) return
      setIsOpening(false)
      if (!schema.tables.length && type !== 'json') throw new Error(t.noTablesFound)
      const stats = largeSchemaStats(schema.tables)
      if (stats) {
        const { tables, columns, relations } = stats
        const proceed = await dialog.confirm(lang === 'ru' ? 'Большая схема' : 'Large schema', lang === 'ru'
          ? `Таблиц: ${tables}, колонок: ${columns}, связей: ${relations}.\n\nОтрисовка и автоматическая расстановка могут занять больше времени. Открыть схему?`
          : `Tables: ${tables}, columns: ${columns}, relationships: ${relations}.\n\nRendering and automatic layout may take longer. Open this schema?`)
        if (!proceed || request.signal.aborted) return
      }
      await onOpen({ schema, fileHandle: handle ?? undefined, fileModified: file.lastModified })
    } catch (error) {
      if (!request.signal.aborted) setError(error instanceof Error ? error.message : t.fileReadError)
    } finally {
      pending.current = null
      setIsOpening(false)
    }
  }

  const pickSchemaFile = async () => {
    setError('')
    if (supportsFileSystemAccess()) {
      try {
        const handle = await openFilePicker(schemaFileExtensions)
        if (handle) await openSchema(undefined, Promise.resolve(handle))
        return
      } catch {
        // The native picker can be blocked in embedded browsers.
      }
    }
    fileInput.current?.click()
  }

  return { fileInput, error, isOpening, cancel, openSchema, pickSchemaFile }
}
