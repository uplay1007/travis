import { detectParser, parseSchema } from './index'
import { checkFileSize } from '../schemaValidation'

// Read inside the worker so cancelling also stops loading a large file.
self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  try {
    checkFileSize(file.size)
    const text = await file.text()
    const type = detectParser(file.name, text)
    const schema = parseSchema(text, type)
    self.postMessage({ schema, type })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Invalid schema' })
  }
}
