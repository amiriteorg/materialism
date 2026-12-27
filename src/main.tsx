import { render } from 'preact'
import '@fontsource-variable/instrument-sans/wdth.css'
import './ui/style.css'
import { setPhotographer } from './app/chips.ts'
import { photograph } from './app/photographer.ts'
import { App } from './ui/app.tsx'

// A browser keeps the projects of each address apart, so there is only one address
if (location.hostname === 'www.materialism.app') location.replace(`https://materialism.app${location.pathname}`)
else {
  render(<App />, document.getElementById('app')!)
  setPhotographer(photograph)
}
