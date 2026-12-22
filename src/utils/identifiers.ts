// SQL-style quoted names. A literal double quote is written twice.
export const identifierToken = /(?:"(?:[^"\r\n]|"")*"|[A-Za-z_]\w*)/.source

export function readIdentifier(token: string) {
  return token.startsWith('"') ? token.slice(1, -1).replace(/""/g, '"') : token
}

export function quoteIdentifier(name: string) {
  return '"' + name.replace(/"/g, '""') + '"'
}

export function dslName(name: string) {
  return /^[A-Za-z_]\w*$/.test(name) ? name : quoteIdentifier(name)
}

export function columnRef(table: string, column: string) {
  return dslName(table) + '.' + dslName(column)
}
