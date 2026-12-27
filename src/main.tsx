import { render } from 'preact'
import '@fontsource-variable/instrument-sans/wdth.css'
import './ui/style.css'
import { setPhotographer } from './app/chips.ts'
import { photograph } from './app/photographer.ts'
import { App } from './ui/app.tsx'

render(<App />, document.getElementById('app')!)
setPhotographer(photograph)
