import { layoutBounds } from './layoutBounds'
import type { Layout } from '../../types/schema'

type Positions = Layout['positions']
type Size = { width: number; height: number }
type Card = Size & { name: string; x: number; y: number }
interface Column {
  cards: Card[]
  width: number
  height: number
}

// Leave corridors for the orthogonal edges when an ELK layer wraps.
const ROW_GAP = 60
const COLUMN_GAP = 100

function wrapLayers(layers: Card[][], heightLimit: number) {
  const columns: Column[] = []
  for (const layer of layers) {
    let column: Column | undefined
    for (const card of layer) {
      if (!column || column.height + ROW_GAP + card.height > heightLimit) {
        column = { cards: [], width: 0, height: 0 }
        columns.push(column)
      }
      if (column.cards.length) column.height += ROW_GAP
      column.cards.push(card)
      column.height += card.height
      column.width = Math.max(column.width, card.width)
    }
  }
  const width = columns.reduce((total, column) => total + column.width + COLUMN_GAP, -COLUMN_GAP)
  const height = Math.max(...columns.map(column => column.height))
  return { columns, width, height }
}

export function compactDependencies(positions: Positions, sizes: Map<string, Size>, aspectRatio: number): Positions {
  const cards = Object.entries(positions).map(([name, position]) => ({ name, ...position, ...sizes.get(name)! }))
  if (cards.length < 12 || !Number.isFinite(aspectRatio) || aspectRatio <= 0) return positions

  const { y: top, width, height } = layoutBounds(positions, sizes)
  if (height * aspectRatio <= width) return positions

  // LEFT-to-RIGHT dependency order comes from ELK. Cards in a layer share
  // a vertical line even when their measured widths differ.
  const layers: Card[][] = []
  let right = -Infinity
  for (const card of cards.sort((a, b) => a.x - b.x)) {
    if (card.x >= right) {
      layers.push([])
      right = card.x + card.width
    }
    layers[layers.length - 1].push(card)
    right = Math.min(right, card.x + card.width)
  }
  for (const layer of layers) layer.sort((a, b) => a.y - b.y)

  // A lower height limit produces more columns. Try limits around the point
  // where width and height fit the viewport at the same zoom.
  let low = Math.max(...cards.map(card => card.height))
  let high = height
  let best: ReturnType<typeof wrapLayers> | undefined
  let bestFitHeight = height * 0.95 // keep ELK's spacing for marginal gains
  for (let trial = 0; trial < 12; trial++) {
    const limit = (low + high) / 2
    const candidate = wrapLayers(layers, limit)
    const fitHeight = Math.max(candidate.height, candidate.width / aspectRatio)
    if (fitHeight < bestFitHeight) {
      best = candidate
      bestFitHeight = fitHeight
    }
    if (candidate.width > limit * aspectRatio) low = limit
    else high = limit
  }
  if (!best) return positions

  const result: Positions = {}
  let x = 0
  for (const column of best.columns) {
    // Keep shorter columns near their original neighbors on the vertical axis.
    const first = column.cards[0]
    const last = column.cards[column.cards.length - 1]
    const center = (first.y + last.y + last.height) / 2
    let y = Math.max(0, Math.min(best.height - column.height, (center - top) / height * best.height - column.height / 2))
    for (const card of column.cards) {
      result[card.name] = { x: x + (column.width - card.width) / 2, y }
      y += card.height + ROW_GAP
    }
    x += column.width + COLUMN_GAP
  }
  return result
}
