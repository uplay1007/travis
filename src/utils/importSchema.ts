import type { Schema } from '../types/schema'
import type { ParserType } from './parsers'
import { checkFileSize } from './schemaValidation'

type ImportResult = { schema: Schema; type: ParserType }

export function importSchema(file: File, signal: AbortSignal): Promise<ImportResult> {
  checkFileSize(file.size)
  const worker = new Worker(new URL('./parsers/import.worker.ts', import.meta.url), { type: 'module' })
  let timeout: ReturnType<typeof setTimeout>
  return new Promise<ImportResult>((resolve, reject) => {
    signal.onabort = () => reject(signal.reason)
    timeout = setTimeout(() => reject(new Error('Import timed out after 30 seconds. Try a smaller schema.')), 30000)
    worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data)
    worker.onerror = () => reject(new Error('Could not read the schema.'))
    worker.postMessage(file)
  }).finally(() => {
    worker.terminate()
    clearTimeout(timeout)
    signal.onabort = null
  })
}
