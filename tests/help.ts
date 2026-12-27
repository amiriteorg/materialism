import type { Node } from '../src/core/types.ts'

export const depthOf = (tree: Node[]): number => tree.reduce((d, n) => Math.max(d, 1 + depthOf(n.children)), 0)
