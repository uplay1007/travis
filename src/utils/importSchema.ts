import type { Schema } from '../types/schema'
import type { ParserType } from './parsers'

type ImportResult = { schema: Schema; type: ParserType }

export function importSchema(file: File, signal: AbortSignal): Promise<ImportResult> {
  const worker = new Worker(new URL('./parsers/import.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<ImportResult>((resolve, reject) => {
    signal.onabort = () => reject(signal.reason)
    worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data)
    worker.onerror = () => reject(new Error('Could not read the schema.'))
    worker.postMessage(file)
  }).finally(() => {
    worker.terminate()
    signal.onabort = null
  })
}
