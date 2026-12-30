import { signal, useComputed } from '@preact/signals'
import type { ComponentChildren, JSX } from 'preact'
import { focusAt, focusDistance, sharpRange, withLens } from '../core/camera.ts'
import { kelvin } from '../core/color.ts'
import { nearestAxis } from '../core/film.ts'
import { NEUTRAL, applyGrade, histogram, isNeutral } from '../core/grade.ts'
import { newId } from '../core/id.ts'
import { NEAR } from '../core/light.ts'
import { FAMILIES, PRESETS } from '../core/materials.ts'
import { clamp, diagonal, emptyBox, middle, sub, union } from '../core/math.ts'
import { isDrawn } from '../core/finish.ts'
import * as edit from '../core/project.ts'
import { PERFECT, sameOptics } from '../core/optics.ts'
import { SCANS, hasHeights } from '../core/scans.ts'
import { hasGrain } from '../core/turn.ts'
import type { Finish, Grade, Lamp, Light, Material, Move, Optics } from '../core/types.ts'
import * as s from '../app/store.ts'
import { OWN, exposeIt, lightIt, measuring, own, place, trying } from '../app/autolight.ts'
import { chipFor } from '../app/chips.ts'
import { ACCEPT, Choice, ColorField, Name, Section, Select, Slider, Tick, pickFile } from './controls.tsx'
import { LightMap } from './map.tsx'
import * as icon from './icons.tsx'
import { Bin, Close, Heart, Plus } from './icons.tsx'
import { PatternSettings } from './pattern.tsx'
import { PICTURES } from './size.tsx'
import { Strip } from './strip.tsx'

function Head({ Icon, children, aside }: { Icon: () => JSX.Element; children: ComponentChildren; aside?: ComponentChildren }) {
  return (
    <header class="head">
      <Icon />
      <h2>{children}</h2>
      {aside}
    </header>
  )
}

const FINISHES: [Finish, string][] = [
  ['none', 'Smooth'],
  ['brushed', 'Brushed'],
  ['blasted', 'Blasted'],
  ['grain', 'Fine grain'],
  ['scratched', 'Scratched'],
  ['hammered', 'Hammered'],
  ['ripple', 'Rippled'],
  ['knurl', 'Knurled'],
  ['ribs', 'Ribs'],
  ['tread', 'Diamond plate'],
  ['perforated', 'Round holes'],
  ['honeycomb', 'Honeycomb mesh'],
  ['leather', 'Leather'],
  ['quilted', 'Quilted'],
  ['weave', 'Woven'],
  ['linen', 'Linen'],
  ['twill', 'Denim'],
  ['corduroy', 'Corduroy'],
  ['knit', 'Knitted'],
  ['felt', 'Felt'],
  ['carbon', 'Carbon fibre'],
  ['pores', 'Pores'],
  ['wood', 'Wood veneer'],
  ['scan', 'Photographed material'],
  ['image', 'A picture of my own'],
]
const SCANNED: [string, string][] = Object.entries(SCANS).map(([id, x]) => [id, x.name])

/** Those that look different when they are turned by a quarter. */
const ALONG = new Set<Finish>(['brushed', 'wood', 'carbon', 'ribs', 'corduroy', 'twill', 'scan'])

function MaterialSettings({ m }: { m: Material }) {
  const p = s.project.value
  // A picture takes a moment to read. By then somebody may have changed something, or have opened something without this material
  const set = (change: Partial<Material>, key?: string): void => {
    const now = s.project.value
    if (now.materials[m.id]) s.change(edit.changeMaterial(now, m.id, change), key ?? `${m.id} ${Object.keys(change).join()}`)
  }
  const others = edit.partsWith(p, m.id)
  const chosen = s.chosenParts.value
  const shares = others.length > chosen.length
  const alike = chosen.length === 1 ? edit.alike(p, chosen[0]!, (shape) => s.shapeOf(shape)?.indices.length ?? 0) : []
  const preset = PRESETS.find((x) => x.name === m.name)
  return (
    <>
      <Head Icon={icon.Part}>{chosen.length === 1 ? p.parts[chosen[0]!]?.name : `${chosen.length} parts`}</Head>
      <Section title="Material">
        <div class="subject">
          <img src={chipFor(m, true)} alt="" width={84} height={84} />
          <div>
            <label class="swap" title="Another material">
              <span>{m.name}</span>
              <icon.Down />
              <select
                aria-label="Material"
                value={preset?.id ?? ''}
                onChange={(e) => {
                  const next = PRESETS.find((x) => x.id === e.currentTarget.value)
                  if (next) s.give_(next, chosen)
                }}
              >
                {!preset && <option value="">{m.name}</option>}
                {FAMILIES.map((f) => (
                  <optgroup label={f} key={f}>
                    {PRESETS.filter((x) => x.family === f).map((x) => <option value={x.id} key={x.id}>{x.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <p class="quiet">{others.length === 1 ? 'On 1 part' : `On ${others.length} parts, which change together`}</p>
          </div>
        </div>
        {(shares || alike.length > 1) && (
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
          </p>
        )}
        <ColorField label={m.clear > 0 ? 'Glass colour' : 'Colour'} value={m.color} onInput={(color) => set({ color })} />
        <Slider label="Roughness" value={m.rough} min={0} max={1} hint="From a mirror to matt" onInput={(rough) => set({ rough })} />
        <Slider label="Metal" value={m.metal} min={0} max={1} onInput={(metal) => set({ metal })} />
        {m.finish !== 'skin' && m.finish !== 'scan' && <Slider label="Traces of use" value={m.marks} min={0} max={1} hint="Fingerprints and fine scratches. They show where a lamp is mirrored" onInput={(marks) => set({ marks })} />}
      </Section>
      <PatternSettings key={m.id} m={m} set={set} />
      <Section title="Surface" shut={m.finish === 'none'}>
        <Strip m={m} />
        <Select
          label="Surface"
          value={m.finish}
          options={m.skin ? [...FINISHES, ['skin', 'Pictures from the file']] : FINISHES}
          onChange={(finish) => {
            if (finish === 'scan') return set(edit.scanned(m, 'leather'))
            if (finish !== 'image') return set({ finish })
            pickFile(PICTURES, ([file]) => void s.addImage(file!).then((image) => set({ finish, image, finishSize: Math.max(10, Math.round(diagonal(s.bounds.value) / 6)) }), s.sayWhy))
          }}
        />
        {m.finish === 'scan' && <Select label="Which one" value={m.scan ?? 'leather'} options={SCANNED} onChange={(which) => set(edit.scanned(m, which))} />}
        {m.finish !== 'none' && (
          <>
            {m.finish !== 'skin' && <Slider label="Size" value={m.finishSize} min={1} max={500} curve={3} unit="mm" hint="The width of one piece before it repeats, on the real product" onInput={(finishSize) => set({ finishSize })} />}
            {m.finish !== 'image' && (m.finish !== 'skin' || m.skin?.relief) && <Slider label="Relief" value={m.finishDepth} min={0} max={1} onInput={(finishDepth) => set({ finishDepth })} />}
            {(isDrawn(m.finish) || (m.finish === 'scan' && hasHeights(m.scan))) && <Tick label="Real depth" value={m.raised} hint="The relief is really there: one sees it from the side, and it throws shadows. Takes longer to draw" onChange={(raised) => set({ raised })} />}
            {ALONG.has(m.finish) && (
              <Choice label="Direction" value={Math.abs(m.finishAngle % 180) === 90 ? '90' : '0'} options={[['0', 'Along'], ['90', 'Across']]} onChange={(a) => set({ finishAngle: Number(a) })} />
            )}
            {hasGrain(m) && <Tick label="Follow each part" value={m.follows} hint="The grain runs along the longest side of each part. Without this it lies the same way on all of them" onChange={(follows) => set({ follows })} />}
            {m.finish === 'image' && (
              <Select label="Laid on" value={m.mapping === 'uv' ? 'uv' : 'box'} options={[['box', 'From six sides, at its size'], ['uv', "With the model's own map"]]} onChange={(mapping) => set({ mapping })} />
            )}
          </>
        )}
      </Section>
      <Section title="Advanced" shut>
        <Slider label="Clear coat" value={m.coat} min={0} max={1} hint="A clear layer on top, as on car paint" onInput={(coat) => set({ coat })} />
        {m.coat > 0 && <Slider label="Coat matt" value={m.coatRough} min={0} max={1} hint="How rough the clear layer is" onInput={(coatRough) => set({ coatRough })} />}
        <Slider label="Soft edges" value={m.edge} min={0} max={5} curve={2} unit="mm" hint="Rounds sharp edges so that they catch the light. The shape itself stays the same" onInput={(edge) => set({ edge })} />
        <Slider label="Clear" value={m.clear} min={0} max={1} hint="Lets light through, as glass does" onInput={(clear) => set({ clear })} />
        {m.clear > 0 && (
          <>
            {m.depth > 0 && <Slider label="Colour at" value={m.depth} min={0.2} max={200} curve={2.5} unit="mm" hint="How thick the glass has to be to have its colour" onInput={(depth) => set({ depth })} />}
            <Slider label="Refraction" value={m.ior} min={1} max={2.5} hint="Water 1.33, glass 1.52, diamond 2.42" onInput={(ior) => set({ ior })} />
            <Slider label="Dispersion" value={m.dispersion} min={0} max={1} hint="Splits light into colours, as a prism does" onInput={(dispersion) => set({ dispersion })} />
          </>
        )}
        <Slider label="Light inside" value={m.soft} min={0} max={1} hint="Light goes in and comes out again nearby, as in silicone, wax and skin. The picture takes longer" onInput={(soft) => set({ soft })} />
        {m.soft > 0 && <Slider label="How deep" value={m.softDepth} min={0.1} max={20} curve={2} unit="mm" onInput={(softDepth) => set({ softDepth })} />}
        <Slider label="Fine hairs" value={m.fuzz} min={0} max={1} hint="Cloth and velvet get light along their edges" onInput={(fuzz) => set({ fuzz })} />
        {m.fuzz > 0 && <ColorField label="Hair colour" value={m.fuzzColor} onInput={(fuzzColor) => set({ fuzzColor })} />}
        <Slider label="Thin film" value={m.film} min={0} max={1000} unit="nm" hint="A thin layer that shows changing colours, as on heated steel" onInput={(film) => set({ film })} />
        <Slider label="Glow" value={m.glow} min={0} max={50} curve={2} hint="Gives off light" onInput={(glow) => set({ glow })} />
        <div class="row-field"><span>Name</span><Name value={m.name} label="Name of the material" onChange={(name) => set({ name })} /></div>
      </Section>
      <div class="foot">
        <button type="button" class="text" onClick={() => s.keepMaterial(m)}><Heart /> Keep in my library</button>
        <button type="button" class="text" onClick={() => pickFile(PICTURES, ([f]) => void s.startLabel(f!).catch(s.sayWhy))}><Plus /> Add a label or logo</button>
      </div>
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
      <Head Icon={icon.Label}><Name value={l.name} label="Name of the label" onChange={(name) => set({ name })} /></Head>
      <div class="under">
        <p class="quiet">On {p.parts[l.part]?.name}</p>
        <p class="links">
          <button type="button" class="text" onClick={() => { s.waitingLabel.value = { label: id }; s.aim.value = 'label' }}>Put it somewhere else</button>
          <button type="button" class="text" onClick={() => { s.change(edit.removeLabel(p, id)); s.picked.value = null }}><Bin /> Delete</button>
        </p>
      </div>
      <Section title="Place">
        <Slider label="Width" value={l.width} min={1} max={Math.max(100, diagonal(s.bounds.value))} curve={2} unit="mm" onInput={(width) => set({ width })} />
        <Slider label="Turn" value={l.angle} min={-180} max={180} unit="°" step={1} onInput={(angle) => set({ angle })} />
      </Section>
      <Section title="Print">
        <Tick label="One colour" value={l.tint !== null} hint="Uses only the shape of the picture" onChange={(on) => set({ tint: on ? '#111111' : null })} />
        {l.tint !== null && <ColorField label="Colour" value={l.tint} onInput={(tint) => set({ tint })} />}
        <Slider label="Roughness" value={l.rough} min={0} max={1} onInput={(rough) => set({ rough })} />
        <Slider label="Metal" value={l.metal} min={0} max={1} hint="For foil and metal badges" onInput={(metal) => set({ metal })} />
        <Slider label="Clear coat" value={l.coat} min={0} max={1} onInput={(coat) => set({ coat })} />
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
          <p>Open your own STEP, IGES, GLB or OBJ file<span class="with-mouse">, or drop it anywhere</span>. It stays on this device.</p>
          <button type="button" class="button" onClick={() => pickFile(ACCEPT, (f) => void s.openFiles(f), true)}>Open a file</button>
        </section>
      )}
      <Greeting />
      {Object.keys(p.parts).length > 0 && (
        <>
          <h2>Drag a material onto a part</h2>
          <p>Or choose a part, in the picture or in the list, and then a material.</p>
          <button type="button" class="button" onClick={() => pickFile(PICTURES, ([f]) => void s.startLabel(f!).catch(s.sayWhy))}>
            <Plus /> Add a label or logo
          </button>
        </>
      )}
      <Files />
    </div>
  )
}

/** For a file that was just opened: the two steps that make the most of it. */
function Greeting() {
  const g = s.greeting.value
  const guesses = s.guesses.value.length
  const n = Object.keys(s.project.value.parts).length
  if (!g || n === 0 || (g.lit && guesses === 0)) return null
  const far = trying.value
  // The best one is there already
  const lights = own.value ? own.value.length - 1 : 0
  const seeThem = (): void => {
    s.greeting.value = { ...g, lit: true }
    place.value = OWN
    s.setMode('light')
  }
  const likeTheFile = (e: { currentTarget: HTMLElement }): void => {
    const panel = e.currentTarget.closest('.hint')
    s.likeTheFile()
    // The button is gone then. The keyboard goes on with the next one
    requestAnimationFrame(() => panel?.querySelector('button')?.focus())
  }
  return (
    <section class="greeting">
      <h2>{n === 1 ? 'Your part is here' : `Your ${n} parts are here`}</h2>
      {guesses > 0 && (
        <p>
          {guesses === n ? (n === 1 ? 'Its material is' : 'Their materials are') : guesses === 1 ? 'The material of 1 is' : `The materials of ${guesses} are`} a guess from {guesses === 1 ? 'its name' : 'their names'}.{' '}
          <button type="button" class="text" onClick={likeTheFile}>Use the file's colours</button>
        </p>
      )}
      {!g.lit && (
        <button type="button" class="button own" aria-disabled={far !== null} disabled={s.saving.value} onClick={() => far === null && (lights ? seeThem() : void lightIt())}>
          {far === null ? <icon.Light /> : <progress value={far} aria-hidden="true" />}
          {far !== null ? 'Trying lamps' : lights ? `See ${lights} more lights for it` : 'Light it for me'}
        </button>
      )}
      <span class="unseen" role="status">{far !== null ? 'Trying lamps around your product' : lights ? `It has the best light, and there are ${lights} more` : ''}</span>
    </section>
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

const QUICK = { onStart: () => (s.quick.value = true), onEnd: () => (s.quick.value = false) }

function LampSettings({ l }: { l: Lamp }) {
  const p = s.project.value
  const set = (change: Partial<Lamp>): void => s.change(edit.changeLamp(p, l.id, change), `${l.id} ${Object.keys(change).join()}`)
  return (
    <>
      <Head Icon={icon.Light} aside={<button type="button" class="icon" aria-label={`Delete ${l.name}`} title="Delete this lamp" onClick={() => { s.change(edit.removeLamp(p, l.id)); s.picked.value = null; s.aim.value = null }}><Bin /></button>}>
        <Name value={l.name} label="Name of the lamp" onChange={(name) => set({ name })} />
      </Head>
      <LightMap />
      <Section title="Light">
        <Slider label="Power" value={l.power} min={0} max={100} curve={2.5} onInput={(power) => set({ power })} {...QUICK} />
        <ColorField label="Colour" value={l.color} onInput={(color) => set({ color })} />
        <div class="warmth" role="group" aria-label="White of the light">
          {[2700, 4000, 5500, 8000].map((k) => (
            <button type="button" key={k} title={`${k} kelvin`} aria-label={`${k} kelvin`} aria-pressed={l.color === kelvin(k)} onClick={() => s.change(edit.changeLamp(p, l.id, { color: kelvin(k) }))} style={{ '--white': kelvin(k) }}>
              {k} K
            </button>
          ))}
        </div>
      </Section>
      <Section title="Shape">
        <Choice label="Shape" value={l.shape} options={[['box', 'Softbox'], ['round', 'Round']]} onChange={(shape) => set({ shape })} />
        <Slider label="Width" value={l.width} min={1} max={170} unit="°" step={1} onInput={(width) => set(l.shape === 'round' ? { width, tall: clamp((l.tall / l.width) * width, 1, 170) } : { width })} {...QUICK} />
        <Slider label="Height" value={l.tall} min={1} max={170} unit="°" step={1} onInput={(tall) => set({ tall })} {...QUICK} />
        <Slider label="Rotation" value={l.roll} min={-90} max={90} unit="°" step={1} onInput={(roll) => set({ roll })} {...QUICK} />
        <Slider label="Softness" value={l.softness} min={0} max={1} onInput={(softness) => set({ softness })} {...QUICK} />
        <Slider label="Fade down" value={l.falloff} min={0} max={1} hint="Darker towards its lower edge" onInput={(falloff) => set({ falloff })} {...QUICK} />
      </Section>
    </>
  )
}

const TONES = [['film', 'Like film'], ['true', 'True colours'], ['soft', 'Soft']] as const

function LightSettings() {
  const p = s.project.value
  const l = s.currentLight.value
  const lamp = s.picked.value?.kind === 'lamp' ? l.lamps.find((x) => x.id === (s.picked.value as { id: string }).id) : undefined
  if (lamp) return <LampSettings l={lamp} />
  const set = (change: Partial<Light>): void => s.change(edit.changeLight(p, change), `light ${Object.keys(change).join()}`)
  return (
    <>
      <Head Icon={icon.Light}>All of the light</Head>
      <LightMap />
      <Section title="Brightness" aside={<button type="button" class="text" title="Measures the picture, and makes the product as bright as its materials are" aria-label="Measure the brightness" aria-disabled={measuring.value} onClick={() => void exposeIt()}>{measuring.value ? 'Measuring' : 'Measure'}</button>}>
        <Slider label="Exposure" value={l.exposure} min={-4} max={4} unit="EV" step={0.05} onInput={(exposure) => set({ exposure })} />
        <Select label="Bright parts" value={l.tone} options={TONES} onChange={(tone) => set({ tone })} />
      </Section>
      <Section title="Lamps">
        <Choice label="Where they are" value={l.near ? 'near' : 'far'} options={[['far', 'Far away'], ['near', 'In the room']]} onChange={(at) => set(at === 'near' ? { near: NEAR } : { near: undefined, ...(l.backdrop === 'sweep' ? { backdrop: 'color' } : {}) })} />
        {l.near ? (
          <Slider label="Distance" value={l.near} min={0.8} max={8} curve={2} hint="Counted in sizes of the product. Close lamps are brighter on the side that faces them, as in a real studio" onInput={(near) => set({ near })} {...QUICK} />
        ) : (
          <p class="quiet">They light everything evenly, like the sky. A paper sweep would stand in front of them, so the backdrop is one colour.</p>
        )}
      </Section>
      <Section title="Light all around">
        <Slider label="Power" value={l.ambient} min={0} max={3} curve={2} onInput={(ambient) => set({ ambient })} {...QUICK} />
        <ColorField label="From above" value={l.sky} onInput={(sky) => set({ sky })} />
        <ColorField label="From below" value={l.ground} onInput={(ground) => set({ ground })} />
      </Section>
      {l.image ? (
        <Section
          title="Light picture"
          aside={
            <button type="button" class="icon" aria-label="Remove the light picture" onClick={() => s.change(edit.changeLight(p, { image: null, imageName: '', ambient: l.ambient || 0.35 }))}>
              <Close />
            </button>
          }
        >
          <p class="quiet">{l.imageName}</p>
          <Slider label="Brightness" value={l.brightness} min={0} max={10} curve={2} onInput={(brightness) => set({ brightness })} {...QUICK} />
          <Slider label="Turn" value={l.turn} min={-180} max={180} unit="°" step={1} onInput={(turn) => set({ turn })} {...QUICK} />
        </Section>
      ) : (
        <div class="foot">
          <button type="button" class="text" onClick={() => pickFile('.hdr,.exr,image/*', ([f]) => void s.openLight(f!))}><Plus /> Light picture from a file</button>
        </div>
      )}
    </>
  )
}

const LENSES: [number, string][] = [[24, 'Wide'], [35, 'Moderate wide'], [50, 'Standard'], [85, 'Portrait'], [135, 'Tele']]
const keepSize = signal(true)

/** What this lens and this film do that perfect ones wouldn't. */
function OpticsSettings() {
  const p = s.project.value
  const o = p.camera.optics ?? PERFECT
  const set = (change: Partial<Optics>): void => {
    const { optics: _, ...camera } = p.camera
    const next = { ...o, ...change }
    s.change({ ...p, camera: sameOptics(next, PERFECT) ? camera : { ...camera, optics: next } }, `optics ${Object.keys(change).join()}`)
  }
  return (
    <Section title="Lens and film" shut={!p.camera.optics}>
      <Slider label="Sensor size" value={o.sensor} min={0.2} max={2.5} curve={2} hint="1 is 36 x 24 mm. A larger one blurs more at the same aperture, and a phone has 0.27" onInput={(sensor) => set({ sensor })} />
      <Slider label="Darker corners" value={o.falloff} min={0} max={1} hint="1 is as much as physics says for this focal length" onInput={(falloff) => set({ falloff })} />
      <Slider label="Bent lines" value={o.bend} min={-0.12} max={0.12} hint="Straight lines bend outwards, or inwards below 0" onInput={(bend) => set({ bend })} />
      <Slider label="Coloured edges" value={o.fringe} min={0} max={1} hint="Red and blue separate a little towards the corners" onInput={(fringe) => set({ fringe })} />
      <Slider label="Grain" value={o.grain} min={0} max={1} hint="The little clouds of a film" onInput={(grain) => set({ grain })} />
      {p.camera.fstop > 0 && (
        <>
          <Slider label="Blades" value={o.blades} min={0} max={16} step={1} hint="The blades of the aperture. Blurred lights get this many corners, and 0 makes them round" onInput={(blades) => set({ blades })} />
          {o.blades > 2 && <Slider label="Round blades" value={o.round} min={0} max={1} onInput={(round) => set({ round })} />}
          <Slider label="Oval lights" value={1 - o.squeeze} min={0} max={0.7} hint="Blurred lights are narrow, as with cinema lenses" onInput={(v) => set({ squeeze: 1 - v })} />
          <Slider label="Cut in the corners" value={o.cat} min={0} max={1} hint="The tube of the lens cuts blurred lights in the corners. It stops when the aperture closes" onInput={(cat) => set({ cat })} />
          <Slider label="Bright rims" value={o.ring} min={-1} max={1} hint="Blurred lights have a bright rim, or a bright middle below 0" onInput={(ring) => set({ ring })} />
        </>
      )}
    </Section>
  )
}

function CameraSettings() {
  const p = s.project.value
  const c = p.camera
  const range = sharpRange(c)
  const sharp = range.far - range.near
  const shot = p.shots.find((x) => x.id === p.shot)
  const lens = LENSES.find(([mm]) => mm === Math.round(c.lens))
  const setLens = (mm: number, key?: string): void => s.change({ ...p, camera: withLens(c, mm, keepSize.value) }, key ?? null)
  const far = focusDistance(c)
  return (
    <>
      <Head Icon={icon.Camera}>{shot?.name ?? 'Camera'}</Head>
      <Section title="Lens">
        {!c.parallel && <Select label="Lens" value={lens ? String(lens[0]) : 'own'} options={[...LENSES.map(([mm, name]) => [String(mm), `${name} (${mm} mm)`] as const), ...(lens ? [] : [['own', `${Math.round(c.lens)} mm`] as const])]} onChange={(mm) => mm !== 'own' && setLens(Number(mm))} />}
        {!c.parallel && <Slider label="Focal length" value={c.lens} min={12} max={300} curve={2} unit="mm" step={1} onInput={(mm) => setLens(mm, 'lens')} />}
        {!c.parallel && <Tick label="Keep the product's size" value={keepSize.value} hint="The camera moves nearer or further away at the same time" onChange={(v) => (keepSize.value = v)} />}
        {!c.parallel && <Tick label="Upright lines" value={!!c.upright} hint="Walls stay vertical when the camera looks up or down, as with a shift lens" onChange={(on) => s.setSeeing(on ? 'upright' : 'perspective')} />}
        <Tick label="Parallel lines" value={!!c.parallel} hint="No perspective, as in a drawing" onChange={(on) => s.setSeeing(on ? 'parallel' : 'perspective')} />
      </Section>
      <Section title="Depth of field" aside={!c.parallel && <Tick bare label="Depth of field" value={c.fstop > 0} hint="Blurs what is nearer and further" onChange={(on) => s.change({ ...p, camera: { ...c, fstop: on ? 5.6 : 0 } })} />}>
        {c.parallel ? (
          <p class="quiet">With parallel lines everything is sharp.</p>
        ) : c.fstop > 0 ? (
          <>
            <Slider label="Aperture" value={c.fstop} min={0.7} max={32} curve={2} unit="f" hint="A small number blurs more" onInput={(fstop) => s.change({ ...p, camera: { ...c, fstop } }, 'fstop')} />
            <Slider label="Focus" value={far} min={Math.min(10, far)} max={Math.max(far * 1.2, diagonal(s.bounds.value) * 8)} curve={2} step={1} unit="mm" hint="How far away it is sharp" onInput={(to) => s.change({ ...p, camera: focusAt(c, to) }, 'focus')} />
            <button type="button" class="button" aria-pressed={s.aim.value === 'focus'} onClick={() => (s.aim.value = s.aim.value === 'focus' ? null : 'focus')}>
              <icon.Turntable /> Click what should be sharp
            </button>
            <p class="quiet">{Number.isFinite(sharp) ? `${sharp < 10 ? sharp.toFixed(1) : Math.round(sharp)} mm are sharp` : 'Everything behind it is sharp too'}</p>
          </>
        ) : (
          <p class="quiet">Everything is sharp.</p>
        )}
      </Section>
      {!c.parallel && <OpticsSettings />}
    </>
  )
}

/** The curve of how bright the picture is, in red, green and blue. */
function Curve() {
  const paths = useComputed(() => {
    const from = s.plain.value
    if (!from) return null
    const px = new Uint8ClampedArray(from.px.data)
    applyGrade(px, from.px.width, from.px.height, s.project.value.grade)
    return histogram(px).map((c) => `M0 60${c.map((v, i) => `L${((i / (c.length - 1)) * 256).toFixed(1)} ${(60 - v * 56).toFixed(1)}`).join('')}L256 60Z`)
  })
  return (
    <svg class="curve" viewBox="0 0 256 60" preserveAspectRatio="none" role="img" aria-label="How bright the picture is, from black on the left to white on the right">
      {paths.value?.map((d, i) => <path key={i} d={d} fill={['#e5484d', '#46a758', '#3e7bfa'][i]} stroke={['#e5484d', '#46a758', '#3e7bfa'][i]} />)}
    </svg>
  )
}

function Grading() {
  const p = s.project.value
  const g = p.grade
  const l = s.currentLight.value
  const set = (change: Partial<Grade>): void => s.change(edit.setGrade(p, change), `grade ${Object.keys(change).join()}`)
  const light = (change: Partial<Light>): void => s.change(edit.changeLight(p, change), `light ${Object.keys(change).join()}`)
  const slider = (label: string, key: keyof Grade, hint?: string, min = -1) => <Slider label={label} value={g[key]} min={min} max={1} {...(hint ? { hint } : {})} onInput={(v) => set({ [key]: v })} />
  return (
    <>
      <Curve />
      <Select label="Bright parts" value={l.tone} options={TONES} onChange={(tone) => light({ tone })} />
      <Slider label="Exposure" value={l.exposure} min={-4} max={4} unit="EV" step={0.05} onInput={(exposure) => light({ exposure })} />
      {slider('Contrast', 'contrast')}
      {slider('Highlights', 'highlights')}
      {slider('Shadows', 'shadows')}
      {slider('Warmth', 'warmth', 'From blue to orange')}
      {slider('Saturation', 'saturation')}
      {slider('Bloom', 'bloom', 'Bright places shine over their edges', 0)}
      {slider('Vignette', 'vignette', 'Darker corners', 0)}
      {(!isNeutral(g) || g.bloom > 0 || g.vignette > 0) && <button type="button" class="text" onClick={() => s.change({ ...p, grade: NEUTRAL })}>Back to neutral</button>}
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
      <Head Icon={icon.Film} aside={<button type="button" class="icon" aria-label="Delete this movement" onClick={() => { s.change(edit.setFilm(p, { moves: p.film.moves.filter((x) => x.id !== m.id) })); s.picked.value = null }}><Bin /></button>}>
        <Name value={m.name} label="Name of the movement" onChange={(name) => set({ name })} />
      </Head>
      <p class="quiet under">{m.parts.map((id) => p.parts[id]?.name).slice(0, 3).join(', ')}{m.parts.length > 3 ? ` and ${m.parts.length - 3} more` : ''}</p>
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
  const looks = <Section title="Colours of the film" shut><Grading /></Section>
  if (s.output.value === 'still')
    return (
      <>
        <Head Icon={icon.Film}>Film</Head>
        <div class="section"><Grading /></div>
      </>
    )
  if (s.output.value === 'turntable')
    return (
      <>
        <Head Icon={icon.Turntable}>Turntable</Head>
        <Section title="Turn">
          <Choice label="Turntable" value={String(Math.sign(f.turns))} options={[['1', 'To the left'], ['-1', 'To the right'], ['0', 'Still']]} onChange={(v) => s.change(edit.setFilm(p, { turns: Number(v) * Math.max(1, Math.abs(f.turns)) }))} />
          {f.turns !== 0 && <Slider label="Full turns" value={Math.abs(f.turns)} min={0.25} max={4} step={0.25} onInput={(n) => s.change(edit.setFilm(p, { turns: n * Math.sign(f.turns) }), 'turns')} />}
          <p class="quiet">Render makes a film of it. "Website" in the same window makes a page where visitors turn the product themselves.</p>
        </Section>
        {looks}
      </>
    )
  return (
    <>
      <Head Icon={icon.Film}>Animation</Head>
      <Section title="Parts">
        <Slider label="Apart" value={f.apart} min={0} max={2} hint="All parts move away from the middle and come back" onInput={(apart) => s.change(edit.setFilm(p, { apart }), 'apart')} />
        <button type="button" class="button" disabled={chosen.length === 0} onClick={add}>
          <Plus /> {chosen.length === 0 ? 'Choose a part to move it' : chosen.length === 1 ? `Move ${p.parts[chosen[0]!]?.name}` : `Move these ${chosen.length} parts`}
        </button>
      </Section>
      {looks}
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
