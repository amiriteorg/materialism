// A page with a product that visitors can turn: one HTML file with all pictures in it. It opens in any browser, asks no other
// address for anything and can be shown in a frame on another page.

export interface Turning {
  name: string
  /** The language of the names, for screen readers. */
  language: string
  width: number
  height: number
  /** Behind the pictures and beside them. null shows the page that the frame is on. */
  background: string | null
  /** Lets the sides fade out, so that a long shadow doesn't end at a line. Not for a picture with a scene behind the product. */
  soft: boolean
  steps: number
  rows: number
  /** The kind of picture, such as image/webp. */
  type: string
  /** For each look its pictures in base64, row by row from the bottom. */
  looks: { name: string; pictures: string[] }[]
}

const escape = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

export function turningPage(t: Turning): string {
  // Inside of a script "</script>" would end it, also in a name
  const data = JSON.stringify(t).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e')
  const many = t.looks.length > 1
  return `<!doctype html>
<html lang="${escape(t.language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>${escape(t.name)}</title>
<!-- Made with Materialism, https://materialism.app. The program below may be used under the MIT licence or the Apache License 2.0.
To begin with a certain look, write its name behind the address: #${escape(encodeURIComponent(t.looks[t.looks.length - 1]!.name))}. Another page can change it at any time. -->
<style>${STYLE}</style>
</head>
<body style="background:${escape(t.background ?? 'transparent')}">
<div id="view"${t.rows > 1 ? ' class="both"' : ''} role="slider" tabindex="0" aria-label="${escape(t.name)}" aria-valuemin="0" aria-valuemax="${t.steps - 1}" aria-valuenow="0">
<canvas${t.soft ? ' class="soft"' : ''} width="${t.width}" height="${t.height}"></canvas>
<svg id="hint" viewBox="0 0 48 24" aria-hidden="true"><path d="M13 6 7 12l6 6M35 6l6 6-6 6M7 12h34"/></svg>
</div>
${many ? `<div id="looks">${t.looks.map((l) => `<button type="button">${escape(l.name)}</button>`).join('')}</div>\n` : ''}<script id="data" type="application/json">${data}</script>
<script>${PROGRAM}</script>
</body>
</html>
`
}

/** The line that shows the file on another page. */
export function frameCode(file: string, name: string, width: number, height: number): string {
  return `<iframe src="${escape(encodeURI(file))}" title="${escape(name)}" style="width:100%;aspect-ratio:${width}/${height};border:0"></iframe>`
}

const STYLE = `
*{box-sizing:border-box;margin:0}
html,body{height:100%}
body{display:flex;flex-direction:column;overflow:hidden;font:14px/1.3 system-ui,sans-serif}
#view{position:relative;flex:1;min-height:0;display:grid;place-items:center;cursor:grab;touch-action:pan-y;-webkit-user-select:none;user-select:none;outline:0}
#view.both{touch-action:none}
#view.held{cursor:grabbing}
#view:focus-visible::after{content:"";position:absolute;inset:4px;border:2px solid #111;outline:2px solid #fff;border-radius:6px;pointer-events:none}
canvas{display:block;max-width:100%;max-height:100%;min-height:0;pointer-events:none}
canvas.soft{mask:linear-gradient(to right,#0000,#000 5%,#000 95%,#0000) intersect,linear-gradient(to top,#0000,#000 4%)}
#hint{position:absolute;left:50%;bottom:10px;width:48px;padding:5px 9px;margin-left:-24px;border-radius:20px;background:#fffd;fill:none;stroke:#111;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round;pointer-events:none;transition:opacity .3s}
#hint.gone{opacity:0}
#looks{flex:none;display:flex;gap:6px;padding:8px 10px;overflow-x:auto;scrollbar-width:none}
#looks button:first-child{margin-left:auto}
#looks button:last-child{margin-right:auto}
#looks button{flex:none;max-width:min(260px,80%);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-height:36px;padding:0 14px;border:1px solid #0003;border-radius:18px;background:#fff;color:#111;font:inherit;cursor:pointer}
#looks button[aria-pressed=true]{background:#111;color:#fff}
#looks button:focus-visible{outline:2px solid #111;outline-offset:2px;box-shadow:0 0 0 2px #fff}
@media(prefers-reduced-motion:reduce){#hint{transition:none}}
`

// Plain JavaScript, because it is written into the page as it is.
const PROGRAM = `
(() => {
  const d = JSON.parse(document.getElementById('data').textContent)
  const view = document.getElementById('view'), hint = document.getElementById('hint')
  const canvas = view.querySelector('canvas'), g = canvas.getContext('2d')
  const buttons = [...document.querySelectorAll('#looks button')]
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const images = d.looks.map(() => [])
  // Where the product is: whole numbers are pictures. "row" counts from the bottom
  let look = 0, turn = 0, row = 0, speed = 0, held = null, drawn = null
  const wrap = (n) => ((n % d.steps) + d.steps) % d.steps
  const image = (l, i) => {
    let im = images[l][i]
    if (!im) {
      im = images[l][i] = new Image()
      im.onload = show
      im.src = 'data:' + d.type + ';base64,' + d.looks[l].pictures[i]
    }
    return im
  }
  function show() {
    const step = wrap(Math.round(turn)), i = Math.round(row) * d.steps + step, im = image(look, i)
    const right = wrap(-step)
    view.setAttribute('aria-valuenow', right)
    view.setAttribute('aria-valuetext', Math.round(right * 360 / d.steps) + '°')
    if (!im.complete || !im.naturalWidth || drawn === im) return
    g.clearRect(0, 0, canvas.width, canvas.height)
    g.drawImage(im, 0, 0, canvas.width, canvas.height)
    drawn = im
  }
  // The other pictures of this look, the nearest first, a few at a time
  let round = 0
  async function prepare() {
    const mine = ++round, all = d.looks[look].pictures.map((_, i) => i)
    const far = (i) => { const a = Math.abs((i % d.steps) - wrap(Math.round(turn))); return Math.min(a, d.steps - a) + Math.abs(Math.floor(i / d.steps) - Math.round(row)) * 3 }
    all.sort((a, b) => far(a) - far(b))
    for (const i of all) {
      if (mine !== round) return
      await image(look, i).decode().catch(() => {})
    }
  }
  function choose(n) {
    look = n
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', i === n))
    const b = buttons[n], bar = b && b.parentElement
    if (bar) bar.scrollLeft = b.offsetLeft - (bar.clientWidth - b.offsetWidth) / 2
    show()
    prepare()
  }
  const used = () => hint.classList.add('gone')
  // To the right turns the front to the right, and down shows more of the top
  const perTurn = () => Math.max(view.clientWidth, 320)
  function move(dx, dy) {
    turn = wrap(turn - dx / perTurn() * d.steps)
    row = Math.min(d.rows - 1, Math.max(0, row + dy / 90))
    show()
  }
  view.addEventListener('pointerdown', (e) => {
    if (e.button || held) return
    held = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp }
    speed = 0
    view.classList.add('held')
    view.setPointerCapture(e.pointerId)
  })
  view.addEventListener('pointermove', (e) => {
    if (!held || held.id !== e.pointerId) return
    const dx = e.clientX - held.x, dy = e.clientY - held.y, dt = Math.max(1, e.timeStamp - held.at)
    speed = 0.6 * speed + 0.4 * dx / dt
    held = { id: held.id, x: e.clientX, y: e.clientY, at: e.timeStamp }
    if (dx || dy) used()
    move(dx, dy)
  })
  const letGo = (e) => {
    if (!held || held.id !== e.pointerId) return
    const fresh = e.type === 'pointerup' && e.timeStamp - held.at < 60
    held = null
    view.classList.remove('held')
    if (!fresh || calm.matches) return
    // It turns on for a moment and comes to rest on a picture
    speed = Math.max(-1.5, Math.min(1.5, speed))
    let last = performance.now()
    const on = (now) => {
      if (held || Math.abs(speed) < 0.02) return
      const dt = Math.min(40, now - last)
      last = now
      move(speed * dt, 0)
      speed *= Math.exp(-dt / 220)
      requestAnimationFrame(on)
    }
    requestAnimationFrame(on)
  }
  view.addEventListener('pointerup', letGo)
  view.addEventListener('pointercancel', letGo)
  view.addEventListener('lostpointercapture', letGo)
  view.addEventListener('keydown', (e) => {
    const by = { ArrowRight: [-1, 0], ArrowLeft: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]
    if (!by && e.key !== 'Home') return
    if (e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    used()
    speed = 0
    turn = by ? wrap(Math.round(turn) + by[0]) : 0
    row = by ? Math.min(d.rows - 1, Math.max(0, Math.round(row) + by[1])) : 0
    show()
  })
  buttons.forEach((b, i) => b.addEventListener('click', () => choose(i)))
  // The page around the frame can choose a look with the address: radio.html#Graphite
  const fromAddress = () => {
    let name = ''
    try { name = decodeURIComponent(location.hash.slice(1)) } catch {}
    return d.looks.findIndex((l) => l.name === name)
  }
  addEventListener('hashchange', () => { const n = fromAddress(); if (n >= 0) choose(n) })
  choose(Math.max(0, fromAddress()))
})()
`
