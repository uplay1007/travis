import React, { useState, useContext } from 'react'
import {
  getSmoothStepPath,
  EdgeLabelRenderer,
  Position,
  type EdgeProps,
} from '@xyflow/react'
import { HighlightCtx } from '../../contexts/highlight'
import { EdgeHoverCtx } from '../../contexts/edgeHover'
import { ThemeCtx } from '../../contexts/theme'
import { pathMidpoint, type Pt, type Side } from './orthoRoute'
import styles from './OrthoEdge.module.css'

export interface OrthoEdgeData extends Record<string, unknown> {
  label: string
  color: string
  relType?: '1:1' | '1:N' | 'N:M'
  sourceColor?: string
  targetColor?: string
  sourceColumn?: string
  targetColumn?: string
  // Exact anchor point + side to draw from/to, computed by planRoutes
  // (pickBestSides/fanOutSideAnchors) from the two tables' current boxes —
  // not resolved from a per-column React Flow Handle position, since a
  // table now exposes one generic handle per side rather than one per
  // column (see TableNode). Falls back to the props React Flow derives from
  // that generic handle before the first recompute lands.
  sourcePoint?: { x: number; y: number }
  targetPoint?: { x: number; y: number }
  sourceSide?: Side
  targetSide?: Side
  // The full routed polyline, also computed by planRoutes — routing has to see
  // every edge at once to keep two different routes from being drawn along
  // the same line (see spaceParallelRuns). Absent only when no clear
  // route was found, which falls back to a plain stepped path below.
  path?: string
  points?: Pt[]
}

const LABEL_OFF = 24

const POS_DIR: Record<string, { dx: number; dy: number }> = {
  right: { dx: 1, dy: 0 }, left: { dx: -1, dy: 0 },
  top: { dx: 0, dy: -1 }, bottom: { dx: 0, dy: 1 },
}

export function OrthoEdge({
  id,
  sourceX, sourceY, targetX, targetY,
  sourcePosition, targetPosition,
  source, target,
  data,
}: EdgeProps) {
  const [hovered, setHovered] = useState(false)
  const {
    label, color, relType, sourceColor, targetColor, sourceColumn, targetColumn,
    sourcePoint, targetPoint, sourceSide, targetSide, points, path,
  } = (data ?? {}) as OrthoEdgeData
  const hl = useContext(HighlightCtx)
  const edgeHover = useContext(EdgeHoverCtx)
  const theme = useContext(ThemeCtx)
  // canvas-background halo behind the relationship label glyphs (1/n/m)
  const labelHalo = theme === 'dark' ? '#0d0f17' : 'var(--bg-page)'

  const enterHover = () => {
    setHovered(true)
    if (sourceColumn && targetColumn) {
      edgeHover.setHover({
        source: { table: source, column: sourceColumn },
        target: { table: target, column: targetColumn },
      })
    }
  }
  const leaveHover = () => {
    setHovered(false)
    edgeHover.setHover(null)
  }

  const bothLit = hl.highlighted.has(source) && hl.highlighted.has(target)
  const touchesFocus = source === hl.focusTable || target === hl.focusTable
  // group mode: any edge between two selected tables lights up.
  // normal mode: only edges touching the focused table (its direct FKs).
  const edgeHighlighted = hl.active && (hl.groupMode ? bothLit : (touchesFocus && bothLit))
  const edgeDimmed = hl.active && !edgeHighlighted

  const activeColor = edgeHighlighted
    ? (source === hl.focusTable ? sourceColor : targetColor) ?? color
    : color
  const light = theme === 'light'
  const strokeColor = light && edgeHighlighted
    ? `color-mix(in srgb, ${activeColor} 56%, #142136)`
    : light ? 'var(--edge-ink)' : activeColor
  const labelColor = light ? 'var(--edge-label)' : activeColor

  // The actual draw points/sides: planRoutes computes these centrally (picking
  // whichever of the 4 sides per table is closest, then fanning out
  // multiple edges sharing a side) and hands them down via data — the props
  // React Flow derives from the generic per-side Handle are only a
  // placeholder for the brief window before that first recompute lands.
  const startDot = sourcePoint ?? { x: sourceX, y: sourceY }
  const endDot = targetPoint ?? { x: targetX, y: targetY }
  const startSide = (sourceSide ?? sourcePosition) as Side
  const endSide = (targetSide ?? targetPosition) as Side

  // The route itself is computed centrally by planRoutes so it can be kept clear
  // of the OTHER edges' routes, not just of the tables. A plain stepped path
  // stands in when no clear route was found.
  const [fallbackPath, fbLabelX, fbLabelY] = getSmoothStepPath({
    sourceX: startDot.x, sourceY: startDot.y, targetX: endDot.x, targetY: endDot.y,
    sourcePosition: startSide as unknown as Position, targetPosition: endSide as unknown as Position,
    borderRadius: 0,
  })
  const mid = points ? pathMidpoint(points) : null
  const edgePath = path ?? fallbackPath
  const labelX = mid ? mid.x : fbLabelX
  const labelY = mid ? mid.y : fbLabelY

  const sd = POS_DIR[startSide] ?? { dx: 1, dy: 0 }
  const td = POS_DIR[endSide] ?? { dx: -1, dy: 0 }
  const srcLabelX = startDot.x + sd.dx * LABEL_OFF
  const srcLabelY = startDot.y + sd.dy * LABEL_OFF
  const endLabelX = endDot.x + td.dx * LABEL_OFF
  const endLabelY = endDot.y + td.dy * LABEL_OFF

  const srcLabel = relType === '1:1' ? '1' : 'n'
  const endLabel = relType === 'N:M' ? 'm' : '1'

  const svgTextStyle: React.CSSProperties = { pointerEvents: 'none', userSelect: 'none' }

  return (
    <>
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={16}
        onMouseEnter={enterHover}
        onMouseLeave={leaveHover}
        style={{ cursor: 'default' }}
      />
      {edgeHighlighted && (
        <path
          d={edgePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth={6}
          strokeOpacity={0.25}
          style={{ pointerEvents: 'none', filter: 'blur(3px)' }}
        />
      )}
      <path
        id={id}
        d={edgePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth={edgeHighlighted || hovered ? 2.5 : light ? 2 : 1.5}
        strokeOpacity={edgeDimmed ? 0.3 : 1}
        style={{ transition: 'stroke-width 0.15s, stroke-opacity 0.2s', pointerEvents: 'none' }}
      />
      <circle cx={startDot.x} cy={startDot.y} r={edgeHighlighted ? 5 : 4} fill={strokeColor}
        opacity={edgeDimmed ? 0.3 : 1} style={{ pointerEvents: 'none' }} />
      <circle cx={endDot.x} cy={endDot.y} r={edgeHighlighted ? 5 : 4} fill={strokeColor}
        opacity={edgeDimmed ? 0.3 : 1} style={{ pointerEvents: 'none' }} />

      {relType && !edgeDimmed && (
        <>
          <text x={srcLabelX} y={srcLabelY} textAnchor="middle" dominantBaseline="middle"
            fontSize={light ? 11 : 10} fontWeight={600} fontFamily="monospace"
            stroke={labelHalo} strokeWidth={3} paintOrder="stroke"
            fill={labelColor} opacity={light || edgeHighlighted ? 1 : 0.7}
            style={svgTextStyle}>
            {srcLabel}
          </text>
          <text x={endLabelX} y={endLabelY} textAnchor="middle" dominantBaseline="middle"
            fontSize={light ? 11 : 10} fontWeight={600} fontFamily="monospace"
            stroke={labelHalo} strokeWidth={3} paintOrder="stroke"
            fill={labelColor} opacity={light || edgeHighlighted ? 1 : 0.7}
            style={svgTextStyle}>
            {endLabel}
          </text>
        </>
      )}

      <EdgeLabelRenderer>
        {(hovered || edgeHighlighted) && (
          <div
            className={styles.labelWrapper}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)` }}
          >
            <div
              className={styles.label}
              style={{
                '--label-border': light ? strokeColor : `${activeColor}${edgeHighlighted ? 'cc' : '55'}`,
                '--label-color': labelColor,
                '--label-shadow': light ? 'var(--surface-shadow)' : edgeHighlighted
                  ? `0 0 8px ${activeColor}66, 0 2px 8px rgba(0,0,0,0.6)`
                  : `0 2px 8px rgba(0,0,0,0.6)`,
                '--label-weight': edgeHighlighted ? 600 : 400,
              } as React.CSSProperties}
            >
              {label}
            </div>
          </div>
        )}
      </EdgeLabelRenderer>
    </>
  )
}
