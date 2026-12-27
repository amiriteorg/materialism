import { useSignal } from '@preact/signals'
import { fieldOfView, focusDistance, frame, sharpRange, withLens } from '../core/camera.ts'
import { kelvin } from '../core/color.ts'
import { nearestAxis } from '../core/film.ts'
import { newId } from '../core/id.ts'
import { middle, sub, union, emptyBox, diagonal } from '../core/math.ts'
import * as edit from '../core/project.ts'
import type { Finish, Lamp, Light, Material, Move, Vec3 } from '../core/types.ts'
import * as s from '../app/store.ts'
import { chipFor } from '../app/chips.ts'
import { ACCEPT, Choice, ColorField, Name, Section, Select, Slider, Tick, pickFile } from './controls.tsx'
import { Bin, Close, Heart, Plus } from './icons.tsx'

const PICTURES = 'image/png,image/jpeg,image/webp,image/svg+xml,image/avif'

const FINISHES: [Finish, string][] = [
  ['none', 'Smooth'],
  ['brushed', 'Brushed'],
  ['blasted', 'Blasted'],
  ['grain', 'Fine grain'],
  ['leather', 'Leather'],
  ['weave', 'Woven'],
  ['knit', 'Knitted'],
  ['carbon', 'Carbon fibre'],
  ['hammered', 'Hammered'],
  ['wood', 'Wood'],
  ['image', 'A picture of my own'],
]

function MaterialSettings({ m }: { m: Material }) {
  const p = s.project.value
  const more = useSignal(false)
  const set = (change: Partial<Material>, key?: string): void => s.change(edit.changeMaterial(p, m.id, change), key ?? `${m.id} ${Object.keys(change).join()}`)
  const others = edit.partsWith(p, m.id)
  const chosen = s.chosenParts.value
  const shares = others.length > chosen.length
  const alike = chosen.length === 1 ? edit.alike(p, chosen[0]!, (shape) => s.shapeOf(shape)?.indices.length ?? 0) : []
  return (
    <>
      <div class="subject">
        <img src={chipFor(m, true)} alt="" width={64} height={64} />
        <div>
          <Name value={m.name} label="Name of the material" onChange={(name) => set({ name })} />
          <p class="quiet">{others.length === 1 ? 'On 1 part' : `On ${others.length} parts, which change together`}</p>
          <p class="links">
            {shares && (
              <button type="button" class="text" title="Changes stay on the chosen parts from now on" onClick={() => s.change(edit.separate(p, chosen))}>
                Change only {chosen.length === 1 ? 'this part' : `these ${chosen.length}`}
              </button>
            )}
            {alike.length > 1 && (
              <button type="button" class="text" title={`All parts called ${p.parts[chosen[0]!]!.name}`} onClick={() => s.choose(alike)}>
                Choose all {alike.length} like it
              </button>
            )}
            <button type="button" class="text" onClick={() => s.keepMaterial(m)}>
              <Heart /> Keep in my library
            </button>
          </p>
        </div>
      </div>
      <Section title="Colour">
        <ColorField label={m.clear > 0 ? 'Colour of the glass' : 'Colour'} value={m.color} onInput={(color) => set({ color })} />
        {m.clear > 0 && m.depth > 0 && <Slider label="Full colour at" value={m.depth} min={0.2} max={200} curve={2.5} unit="mm" hint="How thick the glass has to be to have the colour above" onInput={(depth) => set({ depth })} />}
      </Section>
      <Section title="Surface">
        <Slider label="Roughness" value={m.rough} min={0} max={1} times={100} ends={['Mirror', 'Matt']} onInput={(rough) => set({ rough })} />
        <Slider label="Metal" value={m.metal} min={0} max={1} times={100} onInput={(metal) => set({ metal })} />
        <Slider label="Lacquer" value={m.coat} min={0} max={1} times={100} hint="A clear layer on top, as on car paint" onInput={(coat) => set({ coat })} />
        {m.coat > 0 && <Slider label="Lacquer roughness" value={m.coatRough} min={0} max={1} times={100} onInput={(coatRough) => set({ coatRough })} />}
        <Slider label="Soft edges" value={m.edge} min={0} max={5} curve={2} unit="mm" hint="Rounds sharp edges so that they catch the light. The shape itself stays the same." onInput={(edge) => set({ edge })} />
      </Section>
      <Section title="Finish">
        <Select
          label="Pattern"
          value={m.finish}
          options={m.skin ? [...FINISHES, ['skin', 'Pictures from the file']] : FINISHES}
          onChange={(finish) => {
            if (finish !== 'image') return set({ finish })
            pickFile(PICTURES, ([file]) => void s.addImage(file!).then((image) => set({ finish, image, finishSize: Math.max(10, Math.round(diagonal(s.bounds.value) / 6)) }), (e: Error) => s.say(e.message, true)))
          }}
        />
        {m.finish !== 'none' && (
          <>
            {m.finish !== 'skin' && <Slider label="Size" value={m.finishSize} min={1} max={500} curve={3} unit="mm" hint="The width of one tile of the pattern, on the real product" onInput={(finishSize) => set({ finishSize })} />}
            {m.finish !== 'image' && (m.finish !== 'skin' || m.skin?.relief) && <Slider label="Depth" value={m.finishDepth} min={0} max={1} times={100} onInput={(finishDepth) => set({ finishDepth })} />}
            {(m.finish === 'brushed' || m.finish === 'wood' || m.finish === 'carbon') && (
              <Choice label="Direction" value={Math.abs(m.finishAngle % 180) === 90 ? '90' : '0'} options={[['0', 'Along'], ['90', 'Across']]} onChange={(a) => set({ finishAngle: Number(a) })} />
            )}
            {m.finish === 'image' && (
              <Select label="Laid on" value={m.mapping} options={[['box', 'From six sides, at its size'], ['uv', "With the model's own map"]]} onChange={(mapping) => set({ mapping })} />
            )}
          </>
        )}
      </Section>
      <button type="button" class="text more" aria-expanded={more.value} onClick={() => (more.value = !more.value)}>
        {more.value ? 'Fewer settings' : 'More settings'}
      </button>
      {more.value && (
        <>
          <Section title="Glass">
            <Slider label="Lets light through" value={m.clear} min={0} max={1} times={100} onInput={(clear) => set({ clear })} />
            <Slider label="Refraction" value={m.ior} min={1} max={2.5} hint="Water 1.33, glass 1.52, diamond 2.42" onInput={(ior) => set({ ior })} />
            <Slider label="Splits light into colours" value={m.dispersion} min={0} max={1} times={100} onInput={(dispersion) => set({ dispersion })} />
          </Section>
          <Section title="Special">
            <Slider label="Light inside" value={m.soft} min={0} max={1} times={100} hint="Light goes in and comes out again nearby, as in silicone, wax and skin. The picture takes longer" onInput={(soft) => set({ soft })} />
            {m.soft > 0 && <Slider label="How far inside" value={m.softDepth} min={0.1} max={20} curve={2} unit="mm" onInput={(softDepth) => set({ softDepth })} />}
            <Slider label="Fine hairs" value={m.fuzz} min={0} max={1} times={100} hint="Cloth and velvet get light along their edges" onInput={(fuzz) => set({ fuzz })} />
            {m.fuzz > 0 && <ColorField label="Colour of the hairs" value={m.fuzzColor} onInput={(fuzzColor) => set({ fuzzColor })} />}
            <Slider label="Rainbow film" value={m.film} min={0} max={1000} unit="nm" hint="A thin layer that shows changing colours, as on heated steel" onInput={(film) => set({ film })} />
            <Slider label="Gives off light" value={m.glow} min={0} max={50} curve={2} onInput={(glow) => set({ glow })} />
          </Section>
        </>
      )}
    </>
  )
}

function LabelSettings({ id }: { id: string }) {
  const p = s.project.value
  const l = p.labels.find((x) => x.id === id)
  if (!l) return null
  const set = (change: Partial<typeof l>): void => s.change(edit.changeLabel(p, id, change), `${id} ${Object.keys(change).join()}`)
  return (
    <>
      <div class="subject">
        <div>
          <Name value={l.name} label="Name of the label" onChange={(name) => set({ name })} />
          <p class="quiet">On {p.parts[l.part]?.name}</p>
          <p class="links">
            <button type="button" class="text" onClick={() => { s.waitingLabel.value = { label: id }; s.aim.value = 'label' }}>Put it somewhere else</button>
            <button type="button" class="text" onClick={() => { s.change(edit.removeLabel(p, id)); s.picked.value = null }}><Bin /> Delete</button>
          </p>
        </div>
      </div>
      <Section title="Place">
        <Slider label="Width" value={l.width} min={1} max={Math.max(100, diagonal(s.bounds.value))} curve={2} unit="mm" onInput={(width) => set({ width })} />
        <Slider label="Turn" value={l.angle} min={-180} max={180} unit="°" step={1} onInput={(angle) => set({ angle })} />
      </Section>
      <Section title="Print">
        <Tick label="One colour" value={l.tint !== null} hint="Uses only the shape of the picture" onChange={(on) => set({ tint: on ? '#111111' : null })} />
        {l.tint !== null && <ColorField label="Colour" value={l.tint} onInput={(tint) => set({ tint })} />}
        <Slider label="Roughness" value={l.rough} min={0} max={1} times={100} ends={['Mirror', 'Matt']} onInput={(rough) => set({ rough })} />
        <Slider label="Metal" value={l.metal} min={0} max={1} times={100} hint="For foil and metal badges" onInput={(metal) => set({ metal })} />
        <Slider label="Lacquer" value={l.coat} min={0} max={1} times={100} onInput={(coat) => set({ coat })} />
      </Section>
    </>
  )
}

function Materials() {
  const p = s.project.value
  if (s.picked.value?.kind === 'label') return <LabelSettings id={s.picked.value.id} />
  const m = s.chosenMaterial.value
  if (m) return <MaterialSettings m={m} />
  return (
    <div class="hint">
      {s.sample.value && (
        <section class="sample">
          <h2>This is our sample radio</h2>
          <p>Open your own STEP, IGES, GLB or OBJ file, or drop it anywhere. It stays on this computer.</p>
          <button type="button" class="button" onClick={() => pickFile(ACCEPT, (f) => void s.openFiles(f), true)}>Open a file</button>
        </section>
      )}
      <h2>Drag a material onto a part</h2>
      <p>Or click a part, in the picture or in the list, and then a material.</p>
      {Object.keys(p.parts).length > 0 && (
        <button type="button" class="button" onClick={() => pickFile(PICTURES, ([f]) => void s.startLabel(f!).catch((e: Error) => s.say(e.message, true)))}>
          <Plus /> Add a label or logo
        </button>
      )}
      <Files />
    </div>
  )
}

function Files() {
  const p = s.project.value
  if (p.files.length === 0 || s.sample.value) return null
  return (
    <section class="files">
      <h3>Files</h3>
      <ul>
        {p.files.map((f) => (
          <li key={f.id}>
            <span>{f.name}</span>
            <button type="button" class="text" title="Parts keep their materials when the file changes" onClick={() => pickFile(ACCEPT, (files) => void s.updateWith(f.id, files), true)}>
              Update
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function LampSettings({ l }: { l: Lamp }) {
  const p = s.project.value
  const set = (change: Partial<Lamp>): void => s.change(edit.changeLamp(p, l.id, change), `${l.id} ${Object.keys(change).join()}`)
  const quick = { onStart: () => (s.quick.value = true), onEnd: () => (s.quick.value = false) }
  return (
    <>
      <div class="subject">
        <div>
          <Name value={l.name} label="Name of the lamp" onChange={(name) => set({ name })} />
          <p class="links">
            <button type="button" class="text" onClick={() => { s.change(edit.removeLamp(p, l.id)); s.picked.value = null; s.aim.value = null }}><Bin /> Delete</button>
          </p>
        </div>
        <Tick label="On" value={l.on} onChange={(on) => set({ on })} />
      </div>
      <Section title="Light">
        <Slider label="Brightness" value={l.power} min={0} max={100} curve={2.5} onInput={(power) => set({ power })} {...quick} />
        <ColorField label="Colour" value={l.color} onInput={(color) => set({ color })} />
        <div class="warmth" role="group" aria-label="White of the light">
          {[2700, 4000, 5500, 8000].map((k) => (
            <button type="button" key={k} title={`${k} kelvin`} aria-label={`${k} kelvin`} aria-pressed={l.color === kelvin(k)} onClick={() => set({ color: kelvin(k) })} style={{ background: kelvin(k) }} />
          ))}
        </div>
      </Section>
      <Section title="Shape">
        <Choice label="Shape" value={l.shape} options={[['box', 'Softbox'], ['round', 'Round']]} onChange={(shape) => set({ shape })} />
        <Slider label="Width" value={l.width} min={1} max={170} unit="°" step={1} onInput={(width) => set(l.shape === 'round' ? { width, tall: (l.tall / l.width) * width } : { width })} {...quick} />
        <Slider label="Height" value={l.tall} min={1} max={170} unit="°" step={1} onInput={(tall) => set({ tall })} {...quick} />
        <Slider label="Turn" value={l.roll} min={-90} max={90} unit="°" step={1} onInput={(roll) => set({ roll })} {...quick} />
        <Slider label="Soft edge" value={l.softness} min={0} max={1} times={100} onInput={(softness) => set({ softness })} {...quick} />
        <Slider label="Fades downwards" value={l.falloff} min={0} max={1} times={100} onInput={(falloff) => set({ falloff })} {...quick} />
      </Section>
    </>
  )
}

function LightSettings() {
  const p = s.project.value
  const l = s.currentLight.value
  const lamp = s.picked.value?.kind === 'lamp' ? l.lamps.find((x) => x.id === (s.picked.value as { id: string }).id) : undefined
  if (lamp) return <LampSettings l={lamp} />
  const set = (change: Partial<Light>): void => s.change(edit.changeLight(p, change), `light ${Object.keys(change).join()}`)
  const quick = { onStart: () => (s.quick.value = true), onEnd: () => (s.quick.value = false) }
  return (
    <>
      <Section title="Backdrop">
        <Choice label="Backdrop" value={l.backdrop} options={[['color', 'Colour'], ['light', 'The light'], ['none', 'Nothing']]} onChange={(backdrop) => set({ backdrop })} />
        {l.backdrop === 'color' && <ColorField label="Colour" value={l.backdropColor} onInput={(backdropColor) => set({ backdropColor })} />}
        {l.backdrop !== 'light' && <Slider label="Shadow on the floor" value={l.shadow} min={0} max={1} times={100} onInput={(shadow) => set({ shadow })} />}
      </Section>
      <Section title="All of the light">
        <Slider label="Exposure" value={l.exposure} min={-4} max={4} unit="stops" step={0.05} onInput={(exposure) => set({ exposure })} />
        <Choice label="Bright parts" value={l.tone} options={[['film', 'Like film'], ['true', 'True colours'], ['soft', 'Soft']]} onChange={(tone) => set({ tone })} />
        <Slider label="Light from everywhere" value={l.ambient} min={0} max={3} curve={2} onInput={(ambient) => set({ ambient })} {...quick} />
        <ColorField label="From above" value={l.sky} onInput={(sky) => set({ sky })} />
        <ColorField label="From below" value={l.ground} onInput={(ground) => set({ ground })} />
      </Section>
      {l.image && (
        <Section
          title="Light picture"
          aside={
            <button type="button" class="icon" aria-label="Remove the light picture" onClick={() => s.change(edit.changeLight(p, { image: null, imageName: '', ambient: l.ambient || 0.35 }))}>
              <Close />
            </button>
          }
        >
          <p class="quiet">{l.imageName}</p>
          <Slider label="Brightness" value={l.brightness} min={0} max={10} curve={2} onInput={(brightness) => set({ brightness })} {...quick} />
          <Slider label="Turn" value={l.turn} min={-180} max={180} unit="°" step={1} onInput={(turn) => set({ turn })} {...quick} />
        </Section>
      )}
    </>
  )
}

export const FORMATS: [string, number, number][] = [
  ['3:2', 3, 2],
  ['1:1', 1, 1],
  ['4:5', 4, 5],
  ['16:9', 16, 9],
  ['9:16', 9, 16],
]

function CameraSettings() {
  const p = s.project.value
  const c = p.camera
  const keepSize = useSignal(true)
  const range = sharpRange(c)
  const sharp = range.far - range.near
  const shape = FORMATS.find(([, w, h]) => Math.abs(w / h - s.aspect.value) < 0.004)?.[0] ?? ''
  const views: [string, Vec3][] = [['Front', [0, 0, 1]], ['Side', [1, 0, 0]], ['Top', [0, 1, 0.0001]], ['Three-quarter', [0.52, 0.34, 1]]]
  return (
    <>
      <Section title="View">
        <div class="buttons">
          {views.map(([name, d]) => (
            <button type="button" class="button" key={name} onClick={() => { const t = middle(s.bounds.value); s.look({ ...p, camera: frame({ ...c, target: t, position: [t[0] + d[0], t[1] + d[1], t[2] + d[2]] }, s.bounds.value, s.aspect.value) }) }}>
              {name}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Lens">
        <div class="lenses" role="group" aria-label="Lenses">
          {[24, 35, 50, 85, 135].map((mm) => (
            <button type="button" key={mm} aria-pressed={Math.round(c.lens) === mm} onClick={() => s.change({ ...p, camera: withLens(c, mm, keepSize.value) })}>
              {mm}
            </button>
          ))}
        </div>
        <Slider label="Focal length" value={c.lens} min={12} max={300} curve={2} unit="mm" step={1} onInput={(lens) => s.change({ ...p, camera: withLens(c, lens, keepSize.value) }, 'lens')} />
        <Tick label="Keep the product's size" value={keepSize.value} hint="The camera moves nearer or further away at the same time" onChange={(v) => (keepSize.value = v)} />
        <p class="quiet">Sees {Math.round(fieldOfView(c.lens, s.aspect.value))}° from top to bottom</p>
      </Section>
      <Section title="Sharpness">
        <Tick label="Blur what is nearer and further" value={c.fstop > 0} onChange={(on) => s.change({ ...p, camera: { ...c, fstop: on ? 5.6 : 0 } })} />
        {c.fstop > 0 && (
          <>
            <Slider label="Aperture" value={c.fstop} min={0.7} max={32} curve={2} unit="f" ends={['More blur', 'Less']} onInput={(fstop) => s.change({ ...p, camera: { ...c, fstop } }, 'fstop')} />
            <button type="button" class="button" aria-pressed={s.aim.value === 'focus'} onClick={() => (s.aim.value = s.aim.value === 'focus' ? null : 'focus')}>
              Click what should be sharp
            </button>
            <p class="quiet">
              Sharp at {Math.round(focusDistance(c))} mm{Number.isFinite(sharp) ? `, over ${sharp < 10 ? sharp.toFixed(1) : Math.round(sharp)} mm` : ''}
            </p>
          </>
        )}
      </Section>
      <Section title="Picture">
        <div class="lenses" role="group" aria-label="Shape of the picture">
          {FORMATS.map(([name, w, h]) => (
            <button
              type="button"
              key={name}
              aria-pressed={shape === name}
              onClick={() => {
                const area = p.picture.width * p.picture.height
                const width = Math.round(Math.sqrt((area * w) / h) / 2) * 2
                s.change(edit.setPicture(p, { width, height: Math.round((width * h) / w / 2) * 2 }))
              }}
            >
              {name}
            </button>
          ))}
        </div>
      </Section>
    </>
  )
}

function MoveSettings({ m }: { m: Move }) {
  const p = s.project.value
  const set = (change: Partial<Move>): void => s.change(edit.setFilm(p, { moves: p.film.moves.map((x) => (x.id === m.id ? { ...x, ...change } : x)) }), `${m.id} ${Object.keys(change).join()}`)
  const axis = m.axis[0] !== 0 ? 'x' : m.axis[1] !== 0 ? 'y' : 'z'
  const size = diagonal(s.bounds.value) || 100
  return (
    <>
      <div class="subject">
        <div>
          <Name value={m.name} label="Name of the movement" onChange={(name) => set({ name })} />
          <p class="quiet">{m.parts.map((id) => p.parts[id]?.name).slice(0, 3).join(', ')}{m.parts.length > 3 ? ` and ${m.parts.length - 3} more` : ''}</p>
          <p class="links">
            <button type="button" class="text" onClick={() => { s.change(edit.setFilm(p, { moves: p.film.moves.filter((x) => x.id !== m.id) })); s.picked.value = null }}><Bin /> Delete</button>
          </p>
        </div>
      </div>
      <Section title="Movement">
        <Choice label="Kind" value={m.kind} options={[['slide', 'Slides'], ['spin', 'Turns']]} onChange={(kind) => set({ kind, amount: kind === 'spin' ? 90 : Math.round(size / 5) })} />
        <Choice label="Direction" value={axis} options={[['x', 'Sideways'], ['y', 'Up'], ['z', 'Forwards']]} onChange={(a) => set({ axis: a === 'x' ? [1, 0, 0] : a === 'y' ? [0, 1, 0] : [0, 0, 1] })} />
        {m.kind === 'slide' ? (
          <Slider label="How far" value={m.amount} min={-size} max={size} unit="mm" onInput={(amount) => set({ amount })} />
        ) : (
          <Slider label="How far" value={m.amount} min={-720} max={720} unit="°" step={1} onInput={(amount) => set({ amount })} />
        )}
        <Tick label="And back again" value={m.back} onChange={(back) => set({ back })} />
      </Section>
      <Section title="Time">
        <Slider label="Starts" value={m.from} min={0} max={p.film.seconds} unit="s" step={0.05} onInput={(from) => set({ from: Math.min(from, m.to - 0.05) })} />
        <Slider label="Ends" value={m.to} min={0} max={p.film.seconds} unit="s" step={0.05} onInput={(to) => set({ to: Math.max(to, m.from + 0.05) })} />
      </Section>
    </>
  )
}

function FilmSettings() {
  const p = s.project.value
  const f = p.film
  const chosen = s.chosenParts.value
  const move = s.picked.value?.kind === 'move' ? f.moves.find((m) => m.id === (s.picked.value as { id: string }).id) : undefined
  if (move) return <MoveSettings m={move} />
  const add = (): void => {
    const box = chosen.map((id) => s.boxes.value.get(id)).reduce((a, b) => (b ? union(a!, b) : a), emptyBox())!
    const m: Move = {
      id: newId('move'),
      name: chosen.length === 1 ? p.parts[chosen[0]!]!.name : `${chosen.length} parts`,
      parts: chosen,
      kind: 'slide',
      axis: nearestAxis(sub(middle(box), middle(s.bounds.value))),
      amount: Math.round((diagonal(s.bounds.value) || 100) / 5),
      pivot: null,
      from: 0,
      to: Math.min(f.seconds, 1.5),
      back: false,
    }
    s.change(edit.setFilm(p, { moves: [...f.moves, m] }))
    s.picked.value = { kind: 'move', id: m.id }
  }
  return (
    <>
      <Section title="Turntable">
        <Choice label="Turntable" value={String(Math.sign(f.turns))} options={[['0', 'Still'], ['1', 'To the left'], ['-1', 'To the right']]} onChange={(v) => s.change(edit.setFilm(p, { turns: Number(v) * Math.max(1, Math.abs(f.turns)) }))} />
        {f.turns !== 0 && <Slider label="Full turns" value={Math.abs(f.turns)} min={0.25} max={4} step={0.25} onInput={(n) => s.change(edit.setFilm(p, { turns: n * Math.sign(f.turns) }), 'turns')} />}
      </Section>
      <Section title="Parts">
        <Slider label="Comes apart" value={f.apart} min={0} max={2} times={100} hint="All parts move away from the middle and come back" onInput={(apart) => s.change(edit.setFilm(p, { apart }), 'apart')} />
        <button type="button" class="button" disabled={chosen.length === 0} onClick={add}>
          <Plus /> {chosen.length === 0 ? 'Choose a part to move it' : chosen.length === 1 ? `Move ${p.parts[chosen[0]!]?.name}` : `Move these ${chosen.length} parts`}
        </button>
      </Section>
      <Section title="Length">
        <Slider label="Seconds" value={f.seconds} min={1} max={60} curve={2} step={0.5} unit="s" onInput={(seconds) => s.change(edit.setFilm(p, { seconds, moves: f.moves.map((m) => ({ ...m, from: Math.min(m.from, seconds - 0.05), to: Math.min(m.to, seconds) })) }), 'seconds')} />
        <Choice label="Pictures a second" value={String(f.fps)} options={[['24', '24'], ['30', '30'], ['60', '60']]} onChange={(v) => s.change(edit.setFilm(p, { fps: Number(v) }))} />
        <p class="quiet">Pictures a second</p>
      </Section>
    </>
  )
}

export function Settings() {
  const m = s.mode.value
  return (
    <aside class="settings scroll" aria-label="Settings">
      {m === 'materials' && <Materials />}
      {m === 'light' && <LightSettings />}
      {m === 'camera' && <CameraSettings />}
      {m === 'film' && <FilmSettings />}
    </aside>
  )
}
