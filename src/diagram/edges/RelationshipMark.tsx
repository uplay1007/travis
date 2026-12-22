import type { Cardinality } from '../../types/schema'
import type { Notation } from '../../utils/cardinality'
import type { Pt, Side } from './orthoRoute'

const angle = { right: 0, bottom: 90, left: 180, top: -90 }

interface Props {
  at: Pt
  side: Side
  range: Cardinality
  simple: string
  notation: Notation
  ink: string
  halo: string
}

export function RelationshipMark({ at, side, range, simple, notation, ink, halo }: Props) {
  const many = range.endsWith('N')
  const optional = range.startsWith('0')
  const vertical = side === 'top' || side === 'bottom'
  const distance = notation === 'minmax' && !vertical ? 21 : 15
  const rotation = angle[side]
  return <g transform={`translate(${at.x} ${at.y}) rotate(${rotation})`} pointerEvents="none">
    {notation === 'crow' ? (
      <g fill="none" stroke={ink} strokeWidth={1.8} strokeLinecap="round">
        <path d={many ? 'M1 -6 L11 0 L1 6' : 'M7 -6 V6'} />
        {optional ? <circle cx={16} r={4} fill={halo} /> : <path d="M15 -6 V6" />}
      </g>
    ) : (
      <>
        <circle r={4} fill={ink} />
        {notation === 'minmax' && (
          <rect x={vertical ? distance - 7 : distance - 15} y={vertical ? -15 : -7}
            width={vertical ? 14 : 30} height={vertical ? 30 : 14} fill={halo} rx={2} />
        )}
        <text transform={`translate(${distance} 0) rotate(${-rotation})`}
          textAnchor="middle" dominantBaseline="central" fontSize={11} fontWeight={600}
          fontFamily="monospace" stroke={halo} strokeWidth={4} paintOrder="stroke"
          fill={ink} style={{ userSelect: 'none' }}>
          {notation === 'minmax' ? range : simple}
        </text>
      </>
    )}
  </g>
}
