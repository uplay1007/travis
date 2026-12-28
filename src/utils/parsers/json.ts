import { validateSchema } from '../schemaValidation'
import type { Schema } from '../../types/schema'
import { isStructuredSchema, structuredToSchema } from '../structuredJSON'

export function parseJSON(text: string): Schema {
  const raw = JSON.parse(text)

  // public format: { Tables, Relations, Layouts, Groups }
  if (isStructuredSchema(raw)) return structuredToSchema(raw)

  // legacy internal format: { tables: [...] }
  return validateSchema(raw)
}
