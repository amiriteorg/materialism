import { computed, useComputed, useSignal } from '@preact/signals'
import { useMemo } from 'preact/hooks'
import { withCopies, type Row } from '../core/parts.ts'
import * as edit from '../core/project.ts'
import * as s from '../app/store.ts'
import { chipFor } from '../app/chips.ts'
import { canFilm, filmAsPictures, filmHeight } from '../app/output.ts'
import { NEAR, newLamp } from '../core/light.ts'
import { Choice, ColorField, Name, NameField, Select, Slider, Tick, pickFile } from './controls.tsx'
import * as icon from './icons.tsx'
import { Close, Eye, EyeOff, Fold, Plus, Search } from './icons.tsx'
import { PICTURES, PictureSize } from './size.tsx'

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
  if (top.length === 0) return null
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

/** What a search can find in a row: its own name, and those of everything in it. */
const namesIn = (n: Row): string[] => [n.name.toLowerCase(), ...n.children.flatMap(namesIn)]

function Branch({ node, depth, find }: { node: Row; depth: number; find: string }) {
  const shut = useSignal(depth > 1 || !!node.copies)
  /** The search in which somebody opened or closed this group. */
  const turned = useSignal('')
  // Only what a row shows makes it draw itself again: a file can have thousands, and the pointer passes over many of them
  const { ids, names, state, look } = useMemo(() => {
    const ids = edit.partsIn(node)
    return {
      ids,
      names: node.children.map(namesIn),
      state: computed(() => {
        const chosen = ids.reduce((n, id) => n + (s.chosenSet.value.has(id) ? 1 : 0), 0)
        const under = s.hovered.value !== null && ids.includes(s.hovered.value)
        return [ids.length > 0 && chosen === ids.length && 'on', chosen > 0 && 'some', under && 'under', ids.every((id) => s.hiddenParts.value.has(id)) && 'hidden'].filter(Boolean).join(' ')
      }),
      look: computed(() => (node.part === undefined ? undefined : edit.materialOf(s.project.value, node.part))),
    }
  }, [node])
  const below = names.filter((all) => all.some((name) => name.includes(find))).length
  if (find && below === 0 && !node.name.toLowerCase().includes(find)) return null
  const is = state.value.split(' ')
  const on = is.includes('on')
  const hidden = is.includes('hidden')
  const material = look.value
  // A search opens the groups that something was found in, but copies only when it found some of them and not all
  const found = below > 0 && find !== '' && !(node.copies && below === names.length)
  const open = found ? turned.value !== find : !shut.value
  const turn = (): void => void (found ? (turned.value = open ? find : '') : (shut.value = open))
  // Copies and the first of them can have the same name
  const name = node.copies ? `${node.name} × ${node.children.length}` : node.name
  const closed = !open || node.children.length === 0
  const inside = closed && !on && is.includes('some')
  const under = closed && is.includes('under')
  return (
    <li>
      <div class="part" data-on={on || undefined} data-inside={inside || undefined} data-off={hidden || undefined} data-under={under || undefined} style={{ paddingLeft: `${10 + depth * 14}px` }}>
        {node.children.length > 0 ? (
          <button type="button" class="icon fold" aria-label={`${open ? 'Close' : 'Open'} ${name}`} aria-expanded={open} onClick={turn}>
            <Fold open={open} />
          </button>
        ) : (
          material && <img class="ball" src={chipFor(material, true)} alt="" loading="lazy" width={24} height={24} />
        )}
        <button
          type="button"
          class="row"
          aria-pressed={on ? true : inside ? 'mixed' : false}
          onClick={(e) => s.choose(ids, e.shiftKey || e.metaKey || e.ctrlKey)}
          onPointerEnter={() => (s.hovered.value = node.part ?? null)}
          onPointerLeave={() => (s.hovered.value = null)}
        >
          {node.name}
          {node.copies && <> <span class="count">× {node.children.length}</span></>}
        </button>
        <button type="button" class="icon eye" aria-label={`${hidden ? 'Show' : 'Hide'} ${name}`} title={hidden ? 'Show' : 'Hide in this look'} onClick={() => s.change(edit.hideParts(s.project.value, ids, !hidden))}>
          {hidden ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {open && node.children.length > 0 && (
        <ul>
          {/* When only the group itself was found, everything in it belongs to it */}
          {node.children.map((c) => <Branch node={c} depth={depth + 1} find={below === 0 ? '' : find} key={c.id} />)}
        </ul>
      )}
    </li>
  )
}

function Tree() {
  const find = useSignal('')
  const count = useComputed(() => Object.keys(s.project.value.parts).length).value
  // A short list has no search. What was typed before must not hide its parts
  const asked = count > 8 ? find.value.trim().toLowerCase() : ''
  // One group around everything says nothing: show what is in it
  const tree = useComputed(() => s.project.value.tree)
  const top = useComputed(() => {
    const all = tree.value
    const { parts } = s.project.peek()
    return withCopies(all.length === 1 && all[0]!.part === undefined ? all[0]!.children : all, (id) => s.shapeOf(parts[id]!.shape)?.indices.length ?? 0)
  }).value
  return (
    <section class="tree">
      <header>
        <h2>Parts</h2>
        <span class="count">{count}</span>
      </header>
      {count > 8 && (
        <label class="find">
          <Search />
          <input type="search" placeholder="Find a part" aria-label="Find a part" value={find.value} onInput={(e) => (find.value = e.currentTarget.value)} />
        </label>
      )}
      <ul class="scroll">
        {top.map((n) => <Branch node={n} depth={0} find={asked} key={n.id} />)}
      </ul>
    </section>
  )
}

function Parts() {
  const p = s.project.value
  return (
    <>
      <Looks />
      <Tree />
      {Object.keys(p.parts).length > 0 && (
        <section class="labels">
          <header>
            <h2>Labels</h2>
            <button type="button" class="icon" aria-label="Add a label or logo" title="Add a label or logo" onClick={() => pickFile(PICTURES, ([f]) => void s.startLabel(f!).catch((e: Error) => s.say(e.message, true)))}>
              <Plus />
            </button>
          </header>
          <ul>
            {p.labels.map((l) => (
              <li key={l.id}>
                <div class="part" data-on={(s.picked.value?.kind === 'label' && s.picked.value.id === l.id) || undefined}>
                  <icon.Label />
                  <button type="button" class="row" onClick={() => { s.setMode('materials'); s.picked.value = { kind: 'label', id: l.id } }}>
                    {l.name}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

export function addLamp(at = { turn: -30, height: 35 }): void {
  const p = s.project.value
  const l = newLamp(at, edit.nextName('Lamp', s.currentLight.value.lamps.map((x) => x.name)))
  s.change(edit.addLamp(p, l))
  s.picked.value = { kind: 'lamp', id: l.id }
  s.aim.value = 'lamp'
}

const quick = { onStart: () => (s.quick.value = true), onEnd: () => (s.quick.value = false) }

function Lamps() {
  const p = s.project.value
  const light = s.currentLight.value
  const chosen = s.picked.value?.kind === 'lamp' ? s.picked.value.id : null
  const set = (change: Partial<typeof light>): void => s.change(edit.changeLight(p, change), `light ${Object.keys(change).join()}`)
  return (
    <>
      <section class="lamps">
        <header>
          <h2>Lamps</h2>
          <button type="button" class="icon" aria-label="Add a lamp" title="Add a lamp. Then click the product where it should shine" onClick={() => addLamp()}>
            <Plus />
          </button>
        </header>
        <ul>
          {light.lamps.map((l) => (
            <li key={l.id}>
              <div class="part" data-on={chosen === l.id || undefined} data-off={!l.on || undefined}>
                <icon.LampShape round={l.shape === 'round'} color={l.color} off={!l.on} />
                <button type="button" class="row" aria-pressed={chosen === l.id} onClick={() => { const on = chosen === l.id; s.picked.value = on ? null : { kind: 'lamp', id: l.id }; s.aim.value = on ? null : 'lamp' }}>
                  {l.name}
                </button>
                <button type="button" class="icon eye" aria-label={l.on ? `Turn ${l.name} off` : `Turn ${l.name} on`} title={l.on ? 'Turn off' : 'Turn on'} onClick={() => s.change(edit.changeLamp(p, l.id, { on: !l.on }))}>
                  {l.on ? <Eye /> : <EyeOff />}
                </button>
              </div>
              <Slider label="Power" value={l.power} min={0} max={100} curve={2.5} onInput={(power) => s.change(edit.changeLamp(p, l.id, { power }), `${l.id} power`)} {...quick} />
            </li>
          ))}
          <li>
            <div class="part"><icon.Light /><span class="row">{light.image ? light.imageName : 'Light all around'}</span></div>
            {light.image ? (
              <Slider label="Power" value={light.brightness} min={0} max={10} curve={2} onInput={(brightness) => set({ brightness })} {...quick} />
            ) : (
              <Slider label="Power" value={light.ambient} min={0} max={3} curve={2} onInput={(ambient) => set({ ambient })} {...quick} />
            )}
          </li>
        </ul>
      </section>
      <section class="set">
        <header>
          <h2>Backdrop</h2>
        </header>
        <Select label="Backdrop" value={light.backdrop} options={[['sweep', 'Paper sweep'], ['color', 'One colour'], ['light', 'The light around it'], ['none', 'Nothing']]} onChange={(backdrop) => s.change(edit.changeLight(p, { backdrop, ...(backdrop === 'sweep' && !light.near && !light.image ? { near: NEAR } : {}) }))} />
        {(light.backdrop === 'color' || light.backdrop === 'sweep') && <ColorField label="Colour" value={light.backdropColor} onInput={(backdropColor) => set({ backdropColor })} />}
        {light.backdrop === 'color' && !s.theStage()?.withoutFilter && <Slider label="Fade" value={light.fade} min={0} max={1} hint="Darker away from the product, as on a studio wall" onInput={(fade) => set({ fade })} />}
        {light.backdrop === 'sweep' && <Slider label="Gloss" value={light.gloss ?? 0} min={0} max={1} hint="From paper to polished acrylic, in which the product is mirrored" onInput={(gloss) => set({ gloss })} />}
        {(light.backdrop === 'color' || light.backdrop === 'none') && <Slider label="Shadow" value={light.shadow} min={0} max={1} hint="The shadow on the floor" onInput={(shadow) => set({ shadow })} />}
      </section>
    </>
  )
}

function Cameras() {
  const p = s.project.value
  return (
    <>
      <section class="cameras">
        <header>
          <h2>Cameras</h2>
          <button type="button" class="icon" aria-label="Keep this view" title="Keep this view. A camera remembers the look and the light too" disabled={s.saving.value} onClick={s.addShot}>
            <Plus />
          </button>
        </header>
        {p.shots.length === 0 && <p class="quiet">Find a good view and keep it with +. It remembers the camera, the look and the light.</p>}
        <ul>
          {p.shots.map((x) => {
            const on = p.shot === x.id
            return (
              <li key={x.id} class="part shot" data-on={on || undefined}>
                <button type="button" class="thumb" onClick={() => s.openShot(x.id)} aria-pressed={on} aria-label={`Open ${x.name}`}>
                  {x.thumb && <img src={x.thumb} alt="" />}
                </button>
                <Name value={x.name} label="Name of the camera" onClick={() => s.openShot(x.id)} onChange={(name) => s.change(edit.renameShot(p, x.id, name))} />
                {on && !edit.shotIsNow(p, x.id) && (
                  <button type="button" class="text" title="Keep the camera, look and light as they are now" disabled={s.saving.value} onClick={() => s.updateShot(x.id)}>
                    Update
                  </button>
                )}
                <button type="button" class="icon late" aria-label={`Delete ${x.name}`} onClick={() => { s.change(edit.removeShot(p, x.id)); s.say(`${x.name} deleted`, false, { name: 'Undo', run: s.undo }) }}>
                  <Close />
                </button>
              </li>
            )
          })}
        </ul>
      </section>
      <section class="set">
        <header>
          <h2>Composition</h2>
        </header>
        <Tick icon={<icon.Grid />} label="Guides" value={s.guides.value} hint="Lines at a third of the picture. They aren't saved" onChange={(v) => (s.guides.value = v)} />
        <Tick icon={<icon.Dashed />} label="Only the picture" value={s.framed.value} hint="Darkens what won't be in the saved picture" onChange={(v) => (s.framed.value = v)} />
        <Tick icon={<icon.Lock />} label="Lock camera" value={s.locked.value} onChange={(v) => (s.locked.value = v)} />
      </section>
    </>
  )
}

const OUTPUTS: [s.Output, string, () => preact.JSX.Element][] = [
  ['still', 'Still picture', icon.Still],
  ['turntable', 'Turntable', icon.Turntable],
  ['animation', 'Animation', icon.Film],
]

function Outputs() {
  const p = s.project.value
  const f = p.film
  return (
    <>
      <section>
        <header>
          <h2>Output</h2>
        </header>
        <ul>
          {OUTPUTS.map(([o, name, Icon]) => (
            <li key={o} class="part" data-on={s.output.value === o || undefined}>
              <Icon />
              <button type="button" class="row" aria-pressed={s.output.value === o} onClick={() => s.setOutput(o)}>{name}</button>
            </li>
          ))}
        </ul>
      </section>
      <section class="set">
        <header>
          <h2>{s.output.value === 'still' ? 'Picture size' : 'Film size'}</h2>
        </header>
        {s.output.value === 'still' ? (
          <PictureSize />
        ) : (
          <>
            <Choice label="Size" value={String(filmHeight.value)} options={[['720', '720p'], ['1080', '1080p'], ['2160', '4K']]} onChange={(v) => (filmHeight.value = Number(v))} />
            <Slider label="Seconds" value={f.seconds} min={1} max={60} curve={2} step={0.5} onInput={(seconds) => s.change(edit.setFilm(p, { seconds, moves: f.moves.map((m) => ({ ...m, from: Math.min(m.from, seconds - 0.05), to: Math.min(m.to, seconds) })) }), 'seconds')} />
            <Select label="Per second" value={String(f.fps)} options={[['24', '24 pictures'], ['30', '30 pictures'], ['60', '60 pictures']]} onChange={(v) => s.change(edit.setFilm(p, { fps: Number(v) }))} />
            <Select label="File" value={filmAsPictures.value ? 'png' : 'mp4'} options={[['mp4', 'MP4 film'], ['png', 'Single PNGs']]} onChange={(v) => (filmAsPictures.value = v === 'png')} />
            {!canFilm() && <p class="quiet">This browser can't write films, only single pictures.</p>}
          </>
        )}
      </section>
    </>
  )
}

export function Left() {
  const m = s.mode.value
  return (
    <aside class="parts" data-scrolls={m !== 'materials' || undefined} aria-label={{ materials: 'Looks and parts', light: 'Lamps and backdrop', camera: 'Cameras', film: 'Output' }[m]}>
      {m === 'materials' && <Parts />}
      {m === 'light' && <Lamps />}
      {m === 'camera' && <Cameras />}
      {m === 'film' && <Outputs />}
    </aside>
  )
}
