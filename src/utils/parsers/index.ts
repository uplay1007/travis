import { validateSchema } from '../schemaValidation'
import type { Schema } from '../../types/schema'
import { parseJSON } from './json'
import { parsePrisma } from './prisma'
import { parseSQL } from './sql'
import { parseTypeORM } from './typeorm'
import { parseDjango } from './django'
import { parseSQLAlchemy } from './sqlalchemy'

export type ParserType = 'json' | 'prisma' | 'sql' | 'typeorm' | 'django' | 'sqlalchemy'
export const schemaFileExtensions = ['.sql', '.json', '.prisma', '.ts', '.py'] as const

export function detectParser(filename: string, content?: string): ParserType {
  filename = filename.toLowerCase()
  if (filename.endsWith('.prisma')) return 'prisma'
  if (filename.endsWith('.sql')) return 'sql'
  if (filename.endsWith('.json')) return 'json'
  if (filename.endsWith('.ts')) return 'typeorm'
  if (filename.endsWith('.py')) {
    if (content && (content.includes('from sqlalchemy') || content.includes('import sqlalchemy') || content.includes('db.Model'))) return 'sqlalchemy'
    return 'django'
  }
  throw new Error(`Supported formats: ${schemaFileExtensions.join(', ')}`)
}

export function parseSchema(text: string, type: ParserType): Schema {
  if (type === 'json') return parseJSON(text)
  const parsers = { prisma: parsePrisma, sql: parseSQL, typeorm: parseTypeORM, django: parseDjango, sqlalchemy: parseSQLAlchemy }
  return validateSchema(parsers[type](text))
}
