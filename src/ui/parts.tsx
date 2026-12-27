import { useSignal } from '@preact/signals'
import * as edit from '../core/project.ts'
import type { Node } from '../core/types.ts'
import * as s from '../app/store.ts'
import { NameField } from './controls.tsx'
import { Close, Eye, EyeOff, Fold, Plus } from './icons.tsx'

/** The first colours of a look, so that looks can be told apart without opening them. */
function Swatches({ look }: { look: string }) {
  const p = s.project.value
  const l = edit.lookOf(p, look)
  const count = new Map<string, number>()
  for (const [part, m] of Object.entries(l.assign)) {
    const b = s.boxes.value.get(part)
    if (b) count.set(m, (count.get(m) ?? 0) + (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]))
  }
  const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 4)
  return (
    <span class="swatches" aria-hidden="true">
      {top.map(([m]) => <i key={m} style={{ background: p.materials[m]?.color }} />)}
    </span>
  )
}

function Looks() {
  const p = s.project.value
  const renaming = useSignal<string | null>(null)
  return (
    <section class="looks">
      <header>
        <h2>Looks</h2>
        <button type="button" class="icon" title="Add a look. It starts as a copy of this one." aria-label="Add a look" onClick={() => s.change(edit.addLook(p))}>
          <Plus />
        </button>
      </header>
      <ul>
        {p.looks.map((l) => (
          <li key={l.id} data-on={l.id === p.look || undefined}>
            {renaming.value === l.id ? (
              <span class="row">
                <Swatches look={l.id} />
                <NameField value={l.name} label="Name of the look" onDone={(name) => { if (name) s.change(edit.renameLook(p, l.id, name)); renaming.value = null }} />
              </span>
            ) : (
              <button
                type="button"
                class="row"
                aria-pressed={l.id === p.look}
                title={`${l.name} (double-click or F2 to rename)`}
                onClick={() => l.id !== p.look && s.change({ ...p, look: l.id })}
                onDblClick={() => (renaming.value = l.id)}
                onKeyDown={(e) => e.key === 'F2' && (renaming.value = l.id)}
              >
                <Swatches look={l.id} />
                <span class="name">{l.name}</span>
              </button>
            )}
            {p.looks.length > 1 && (
              <button type="button" class="icon late" aria-label={`Delete ${l.name}`} title="Delete this look" onClick={() => { s.change(edit.removeLook(p, l.id)); s.say(`${l.name} deleted`, false, { name: 'Undo', run: s.undo }) }}>
                <Close />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Branch({ node, depth, find }: { node: Node; depth: number; find: string }) {
  const p = s.project.value
  const shut = useSignal(depth > 1)
  const ids = edit.partsIn(node)
  const visible = !find || ids.some((id) => p.parts[id]?.name.toLowerCase().includes(find)) || node.name.toLowerCase().includes(find)
  if (!visible) return null
  const chosen = s.chosenParts.value
  const on = ids.length > 0 && ids.every((id) => chosen.includes(id))
  const hidden = ids.every((id) => s.hiddenParts.value.has(id))
  const material = node.part ? edit.materialOf(p, node.part) : undefined
  const open = !shut.value || !!find
  return (
    <li>
      <div class="part" data-on={on || undefined} data-off={hidden || undefined} data-under={(node.part && s.hovered.value === node.part) || undefined} style={{ paddingLeft: `${8 + depth * 14}px` }}>
        {node.children.length > 0 ? (
          <button type="button" class="icon fold" aria-label={open ? `Close ${node.name}` : `Open ${node.name}`} aria-expanded={open} onClick={() => (shut.value = !shut.value)}>
            <Fold open={open} />
          </button>
        ) : (
          <i class="dot" style={{ background: material?.color ?? '#444' }} />
        )}
        <button
          type="button"
          class="row"
          aria-pressed={on}
          onClick={(e) => s.choose(ids, e.shiftKey || e.metaKey || e.ctrlKey)}
          onPointerEnter={() => (s.hovered.value = node.part ?? null)}
          onPointerLeave={() => (s.hovered.value = null)}
        >
          {node.name}
        </button>
        <button type="button" class="icon late" data-stay={hidden || undefined} aria-label={hidden ? `Show ${node.name}` : `Hide ${node.name}`} title={hidden ? 'Show' : 'Hide in this look'} onClick={() => s.change(edit.hideParts(p, ids, !hidden))}>
          {hidden ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {open && node.children.length > 0 && (
        <ul>
          {node.children.map((c) => <Branch node={c} depth={depth + 1} find={find} key={c.id} />)}
        </ul>
      )}
    </li>
  )
}

export function Parts() {
  const p = s.project.value
  const find = useSignal('')
  const count = Object.keys(p.parts).length
  // One group around everything says nothing: show what is in it
  const top = p.tree.length === 1 && p.tree[0]!.part === undefined ? p.tree[0]!.children : p.tree
  return (
    <aside class="parts" aria-label="Looks and parts">
      <Looks />
      <section class="tree">
        <header>
          <h2>Parts</h2>
          <span class="quiet">{count}</span>
        </header>
        {count > 20 && <input type="search" placeholder="Find a part" aria-label="Find a part" value={find.value} onInput={(e) => (find.value = e.currentTarget.value)} />}
        <ul class="scroll">
          {top.map((n) => <Branch node={n} depth={0} find={find.value.trim().toLowerCase()} key={n.id} />)}
        </ul>
      </section>
      {p.labels.length > 0 && (
        <section class="labels">
          <header>
            <h2>Labels</h2>
          </header>
          <ul>
            {p.labels.map((l) => (
              <li key={l.id}>
                <div class="part" data-on={(s.picked.value?.kind === 'label' && s.picked.value.id === l.id) || undefined}>
                  <button type="button" class="row" onClick={() => { s.setMode('materials'); s.picked.value = { kind: 'label', id: l.id } }}>
                    {l.name}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  )
}
