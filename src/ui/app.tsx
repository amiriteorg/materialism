import { useSignal } from '@preact/signals'
import { useEffect, useRef } from 'preact/hooks'
import * as edit from '../core/project.ts'
import * as s from '../app/store.ts'
import type { Mode } from '../app/store.ts'
import { ACCEPT, pickFile } from './controls.tsx'
import { Filters } from './grade.tsx'
import * as icon from './icons.tsx'
import { Close, Down, Folder, Mark, Redo, Undo } from './icons.tsx'
import { Left } from './left.tsx'
import { SaveDialog, Working } from './save.tsx'
import { Settings } from './settings.tsx'
import { Tray } from './tray.tsx'
import { Viewport } from './viewport.tsx'

const MODES: [Mode, string, () => preact.JSX.Element][] = [
  ['materials', 'Materials', icon.Materials],
  ['light', 'Light', icon.Light],
  ['camera', 'Camera', icon.Camera],
  ['film', 'Film', icon.Film],
]

function Top({ onSave }: { onSave: () => void }) {
  const p = s.project.value
  return (
    <header class="top">
      <div class="left">
        <a class="mark" href="./about.html" target="_blank" rel="noopener" title="About Materialism"><Mark /><span>Materialism</span></a>
        <button type="button" class="file" popovertarget="menu" aria-haspopup="menu" aria-label={`Project: ${p.name}`}>
          <Folder /><span>{p.name}</span><Down />
        </button>
        <Menu />
      </div>
      <nav class="modes" aria-label="What you work on">
        {MODES.map(([m, name, Icon], i) => (
          <button type="button" key={m} aria-pressed={s.mode.value === m} onClick={() => s.setMode(m)} title={`${name} (${i + 1})`}>
            <Icon /><span>{name}</span>
          </button>
        ))}
      </nav>
      <div class="right">
        <button type="button" class="icon" aria-label="Undo" title="Undo" disabled={!s.steps.value.undo} onClick={s.undo}><Undo /></button>
        <button type="button" class="icon" aria-label="Redo" title="Redo" disabled={!s.steps.value.redo} onClick={s.redo}><Redo /></button>
        <button type="button" class="button main" disabled={s.saving.value} onClick={onSave} aria-haspopup="dialog">Render<Down /></button>
      </div>
    </header>
  )
}

function Menu() {
  const menu = useRef<HTMLDivElement>(null)
  const item = (name: string, run: () => void, title?: string) => (
    <button type="button" role="menuitem" title={title} onClick={() => { menu.current?.hidePopover(); run() }}>{name}</button>
  )
  const step = (e: KeyboardEvent): void => {
    const way = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!way) return
    e.preventDefault()
    const all = [...menu.current!.querySelectorAll<HTMLElement>('[role=menuitem]')]
    all[(all.indexOf(document.activeElement as HTMLElement) + way + all.length) % all.length]!.focus()
  }
  return (
    <div popover="auto" id="menu" class="menu" role="menu" aria-label="Project" ref={menu} onKeyDown={step} onToggle={(e) => (e as unknown as ToggleEvent).newState === 'open' && menu.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus()}>
      <label class="rename">
        <span>Name</span>
        <input aria-label="Name of the project" value={s.project.value.name} onKeyDown={(e) => e.key === 'Enter' && menu.current?.hidePopover()} onChange={(e) => { const name = e.currentTarget.value.trim(); if (name) s.change({ ...s.project.value, name }) }} />
      </label>
      {item('New project', () => void s.startNew())}
      {item('Open a file', () => pickFile(ACCEPT, (f) => void s.openFiles(f), true))}
      {item('Save project', () => void s.download(), 'One file with everything in it. Open it again here, on any computer')}
      {item('Open the sample', () => void s.openSample())}
      <a role="menuitem" href="./about.html" target="_blank" rel="noopener">About Materialism</a>
    </div>
  )
}

/** The project is only in this browser, and another one is about to take its place. */
function Leaving() {
  const dialog = useRef<HTMLDialogElement>(null)
  const answer = s.leaving.value
  useEffect(() => {
    if (answer) dialog.current?.showModal()
    else dialog.current?.close()
  }, [answer])
  return (
    <dialog ref={dialog} aria-labelledby="leaving-title" onCancel={(e) => { e.preventDefault(); answer?.('stay') }}>
      <h2 id="leaving-title">Save {s.project.value.name} first?</h2>
      <p>It is only kept in this browser, and the other project takes its place.</p>
      <footer>
        <button type="button" class="button quiet" onClick={() => answer?.('stay')}>Cancel</button>
        <button type="button" class="button" onClick={() => answer?.('drop')}>Don't save</button>
        <button type="button" class="button main" onClick={() => answer?.('save')}>Save project</button>
      </footer>
    </dialog>
  )
}

export function App() {
  const saveOpen = useSignal(false)
  const over = useSignal(false)
  useEffect(() => {
    void s.start()
    const key = (e: KeyboardEvent): void => {
      const field = (e.target as HTMLElement).closest('input:not([type=range]):not([type=checkbox]), select, textarea, dialog')
      const command = e.metaKey || e.ctrlKey
      if (command && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void s.download()
        return
      }
      if (field) return
      if (command && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) s.redo()
        else s.undo()
      } else if (command && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        s.redo()
      } else if (command && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        s.choose([...s.boxes.value.keys()])
      } else if (command) return
      else if (e.key >= '1' && e.key <= '4') s.setMode(MODES[Number(e.key) - 1]![0])
      else if (e.key === 'f') s.frameAll()
      else if (e.key === 'v') s.useTool('select')
      else if (e.key === 'm') s.useTool(s.tool.value === 'measure' ? 'select' : 'measure')
      else if (e.key === 'h' && s.chosenParts.value.length > 0) {
        const ids = s.chosenParts.value
        s.change(edit.hideParts(s.project.value, ids, !ids.every((id) => s.hiddenParts.value.has(id))))
      } else if (e.key === ' ' && s.mode.value === 'film' && s.output.value !== 'still' && !(e.target as HTMLElement).closest('button, summary, input[type=checkbox]')) {
        e.preventDefault()
        s.playing.value = !s.playing.value
      } else if (e.key === 'Escape') {
        if (s.tool.value !== 'select') s.useTool('select')
        else if (s.aim.value && s.aim.value !== 'lamp') s.aim.value = null
        else {
          s.picked.value = null
          s.aim.value = null
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') remove()
    }
    const enter = (e: DragEvent): void => {
      if (![...(e.dataTransfer?.types ?? [])].includes('Files')) return
      e.preventDefault()
      over.value = true
    }
    const out = (e: DragEvent): void => {
      if (!e.relatedTarget) over.value = false
    }
    const drop = (e: DragEvent): void => {
      over.value = false
      if (!e.dataTransfer?.files.length) return
      e.preventDefault()
      void s.openFiles([...e.dataTransfer.files])
    }
    addEventListener('keydown', key)
    addEventListener('dragover', enter)
    addEventListener('dragleave', out)
    addEventListener('drop', drop)
    return () => {
      removeEventListener('keydown', key)
      removeEventListener('dragover', enter)
      removeEventListener('dragleave', out)
      removeEventListener('drop', drop)
    }
  }, [])
  const note = s.note.value
  const nothing = s.ready.value && !s.busy.value && Object.keys(s.project.value.parts).length === 0
  return (
    <>
      <Top onSave={() => (saveOpen.value = true)} />
      <main data-mode={s.mode.value} data-nothing={nothing || undefined}>
        <Left />
        <Viewport />
        <Settings />
        <Tray />
      </main>
      {nothing && (
        <div class="nothing">
          <h2>Drop a CAD or 3D file here</h2>
          <p>STEP, IGES, GLB, OBJ, STL, 3MF, FBX and more</p>
          <button type="button" class="button main" onClick={() => pickFile(ACCEPT, (f) => void s.openFiles(f), true)}>Open a file</button>
        </div>
      )}
      {note && (
        <div class="note" role={note.bad ? 'alert' : 'status'} data-bad={note.bad || undefined}>
          <p>{note.text}</p>
          {note.action && <button type="button" class="text" onClick={() => { s.note.value = null; note.action!.run() }}>{note.action.name}</button>}
          <button type="button" class="icon" aria-label="Close this message" onClick={() => (s.note.value = null)}><Close /></button>
        </div>
      )}
      {s.busy.value && <div class="busy" role="status"><i />{s.busy.value}</div>}
      {over.value && <div class="drop"><p>Let go to open it</p></div>}
      <SaveDialog open={saveOpen.value} onClose={() => (saveOpen.value = false)} />
      <Leaving />
      <Filters />
      <Working />
    </>
  )
}

function remove(): void {
  const p = s.project.value
  const it = s.picked.value
  if (!it) return
  if (it.kind === 'label') s.change(edit.removeLabel(p, it.id))
  else if (it.kind === 'lamp') s.change(edit.removeLamp(p, it.id))
  else if (it.kind === 'move') s.change(edit.setFilm(p, { moves: p.film.moves.filter((m) => m.id !== it.id) }))
  else {
    s.change(edit.removeParts(p, it.ids))
    s.say(`${it.ids.length === 1 ? 'Part' : `${it.ids.length} parts`} deleted`, false, { name: 'Undo', run: s.undo })
  }
  s.picked.value = null
  s.aim.value = null
}
