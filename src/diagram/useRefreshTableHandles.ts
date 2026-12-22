import { useCallback } from 'react'
import { useStoreApi } from '@xyflow/react'

// React Flow's useUpdateNodeInternals interpolates raw IDs into a CSS
// selector. Quoted SQL names can contain actual quotes and backslashes.
export function useRefreshTableHandles() {
  const store = useStoreApi()
  return useCallback((ids: string | string[]) => {
    const { domNode, updateNodeInternals } = store.getState()
    if (!domNode) return
    const changes = new Map<string, { id: string; nodeElement: HTMLDivElement; force: boolean }>()
    for (const id of typeof ids === 'string' ? [ids] : ids) {
      const nodeElement = domNode.querySelector<HTMLDivElement>('.react-flow__node[data-id="' + CSS.escape(id) + '"]')
      if (nodeElement) changes.set(id, { id, nodeElement, force: true })
    }
    requestAnimationFrame(() => updateNodeInternals(changes, { triggerFitView: false }))
  }, [store])
}
