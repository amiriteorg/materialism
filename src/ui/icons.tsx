import type { ComponentChildren } from 'preact'

const Icon = ({ children, size = 18 }: { children: ComponentChildren; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {children}
  </svg>
)


export const Close = () => <Icon><path d="M4.5 4.5l9 9M13.5 4.5l-9 9" /></Icon>
export const Plus = () => <Icon><path d="M9 3.5v11M3.5 9h11" /></Icon>
export const Undo = () => <Icon><path d="M6.5 3.5L3 7l3.5 3.5M3.3 7h7.2a4 4 0 010 8H8" /></Icon>
export const Redo = () => <Icon><path d="M11.5 3.5L15 7l-3.5 3.5M14.7 7H7.5a4 4 0 000 8H10" /></Icon>
export const Eye = () => <Icon><path d="M1.8 9S4.3 4.2 9 4.2 16.2 9 16.2 9 13.7 13.8 9 13.8 1.8 9 1.8 9z" /><circle cx="9" cy="9" r="2.2" /></Icon>
export const EyeOff = () => <Icon><path d="M3 3l12 12M6.9 4.5A7.5 7.5 0 019 4.2c4.7 0 7.2 4.8 7.2 4.8a13 13 0 01-2.4 3M4.3 6.2A13 13 0 001.8 9s2.5 4.8 7.2 4.8c1 0 2-.2 2.8-.6" /></Icon>
export const Fold = ({ open }: { open: boolean }) => <Icon><path d={open ? 'M4.5 7L9 11.5 13.5 7' : 'M7 4.5L11.5 9 7 13.5'} /></Icon>
export const Down = () => <Icon size={16}><path d="M5 7.2l4 4 4-4" /></Icon>
export const Play = () => <Icon><path d="M6 3.8L14 9l-8 5.2z" fill="currentColor" /></Icon>
export const Pause = () => <Icon><path d="M6.2 4v10M11.8 4v10" stroke-width="2.2" /></Icon>
export const Bin = () => <Icon><path d="M3.5 5h11M7.3 5V3.4h3.4V5M5 5l.7 9.6h6.6L13 5" /></Icon>
export const Frame = () => <Icon><path d="M3 6.5V3h3.5M11.5 3H15v3.5M15 11.5V15h-3.5M6.5 15H3v-3.5" /></Icon>
export const Heart = () => <Icon size={16}><path d="M9 14.8S2.8 11.2 2.8 7a3.3 3.3 0 016.2-1.5A3.3 3.3 0 0115.2 7c0 4.2-6.2 7.8-6.2 7.8z" /></Icon>
export const Search = () => <Icon size={16}><circle cx="7.8" cy="7.8" r="4.6" /><path d="M11.3 11.3L15 15" /></Icon>
export const Dice = () => <Icon size={16}><rect x="3" y="3" width="12" height="12" rx="2.5" /><path d="M6.4 6.4h.01M11.6 6.4h.01M9 9h.01M6.4 11.6h.01M11.6 11.6h.01" stroke-width="2" /></Icon>
export const Folder = () => <Icon><path d="M2.2 5.2a1.4 1.4 0 011.4-1.4h3l1.6 1.8h6.2a1.4 1.4 0 011.4 1.4v6a1.4 1.4 0 01-1.4 1.4H3.6a1.4 1.4 0 01-1.4-1.4z" /></Icon>
export const Lock = () => <Icon><rect x="4" y="8" width="10" height="7" rx="1.5" /><path d="M6 8V6a3 3 0 016 0v2" /></Icon>
export const Grid = () => <Icon><rect x="2.8" y="2.8" width="12.4" height="12.4" rx="1" /><path d="M7 2.8v12.4M11 2.8v12.4M2.8 7h12.4M2.8 11h12.4" /></Icon>
export const Dashed = () => <Icon><rect x="2.8" y="4" width="12.4" height="10" rx=".5" stroke-dasharray="2.6 2" /></Icon>

// The four kinds of work
export const Materials = () => <Icon><path d="M9 2.8l6.5 3.3L9 9.4 2.5 6.1zM2.5 9L9 12.3 15.5 9M2.5 11.9L9 15.2l6.5-3.3" /></Icon>
export const Light = () => <Icon><circle cx="9" cy="9" r="3" /><path d="M9 1.9v1.7M9 14.4v1.7M1.9 9h1.7M14.4 9h1.7M4 4l1.2 1.2M12.8 12.8L14 14M14 4l-1.2 1.2M5.2 12.8L4 14" /></Icon>
export const Camera = () => <Icon><path d="M2.3 6.3a1.2 1.2 0 011.2-1.2h2l1.1-1.6h4.8l1.1 1.6h2a1.2 1.2 0 011.2 1.2v6.9a1.2 1.2 0 01-1.2 1.2h-11a1.2 1.2 0 01-1.2-1.2z" /><circle cx="9" cy="9.5" r="2.7" /></Icon>
export const Film = () => <Icon><rect x="2.3" y="3" width="13.4" height="12" rx="1" /><path d="M5.6 3v12M12.4 3v12M5.6 9h6.8M2.3 6h3.3M2.3 9h3.3M2.3 12h3.3M12.4 6h3.3M12.4 9h3.3M12.4 12h3.3" /></Icon>
export const Part = () => <Icon><path d="M9 1.9l6.2 3.5v7.2L9 16.1l-6.2-3.5V5.4zM2.8 5.4L9 8.9l6.2-3.5M9 8.9v7.2" /></Icon>
export const Label = () => <Icon><path d="M2.8 3.8a1 1 0 011-1h4.7l6.7 6.7-5.7 5.7-6.7-6.7z" /><circle cx="6" cy="6" r="1" /></Icon>

// What the mouse does
export const Arrow = () => <Icon><path d="M4.3 2.8l9.6 6.7-4.3.700-2.3 3.8z" /></Icon>
export const Hand = () => <Icon><path d="M5.8 9.5V4.7a1 1 0 012 0V8m0-.5V3.6a1 1 0 012 0V8m0-3.7a1 1 0 012 0V8.6m0-2.4a1 1 0 012 0v4.4c0 2.9-1.7 4.8-4.4 4.8-2 0-3-.9-4-2.5L3.5 10.4c-.7-1.2.800-2.1 1.6-1.1l.7.900" /></Icon>
export const Turn = () => <Icon><path d="M6.3 12.3C3.7 11.8 2 10.7 2 9.3c0-1.9 3.1-3.4 7-3.4s7 1.5 7 3.4c0 1.5-1.9 2.7-4.6 3.2" /><path d="M8.3 9.9l-2.2 2.4 2.5 2" /></Icon>
export const Ruler = () => <Icon><path d="M2.6 12.2L12.2 2.6l3.2 3.2-9.6 9.6zM5 9.8l1.3 1.3M7.2 7.6l1.9 1.9M9.4 5.4l1.3 1.3" /></Icon>
export const Closer = () => <Icon><circle cx="7.8" cy="7.8" r="4.8" /><path d="M11.5 11.5L15.3 15.3M7.8 5.9v3.8M5.9 7.8h3.8" /></Icon>

// What comes out
export const Still = () => <Icon><rect x="2.3" y="3.5" width="13.4" height="11" rx="1" /><path d="M2.6 12.6l3.7-3.8 3 3 2-1.9 4 3.8" /><circle cx="11.5" cy="6.7" r="1.1" /></Icon>
export const Turntable = () => <Icon><circle cx="9" cy="9" r="5.6" /><path d="M9 1.6v3M9 13.4v3M1.6 9h3M13.4 9h3" /></Icon>

/** A lamp as it hangs around the product: its shape and its colour. */
export const LampShape = ({ round, color, off }: { round: boolean; color: string; off: boolean }) => (
  <svg width="26" height="22" viewBox="0 0 26 22" aria-hidden="true" opacity={off ? 0.35 : 1}>
    {round ? <circle cx="12" cy="10" r="7" fill={color} stroke="#0008" /> : <path d="M4 5.5L18 2.5v13L4 12.5z" fill={color} stroke="#0008" />}
    {!round && <path d="M18 2.5l3.5 2.7v7.6L18 15.5z" fill="#6a6a6a" />}
    <path d={round ? 'M12 17v4' : 'M20 14v6'} stroke="#8a8a8a" stroke-width="1.6" />
  </svg>
)

/** Our sign: a cube of orange glass in another one. */
export const Mark = () => (
  <svg width="28" height="28" viewBox="0 0 64 64" aria-hidden="true">
    <path d="M32 3l25 14.5v29L32 61 7 46.5v-29z" fill="#a83200" />
    <path d="M32 3l25 14.5L32 32 7 17.5z" fill="#c94400" />
    <path d="M32 32l25-14.5v29L32 61z" fill="#e25200" />
    <path d="M32 18.5l12 7v14l-12 7-12-7v-14z" fill="#ff6a00" />
    <path d="M32 18.5l12 7-12 7-12-7z" fill="#ffae2b" />
    <path d="M32 32.5l12-7v14l-12 7z" fill="#ff8412" />
    <path d="M7 17.5L32 32l25-14.5M32 32v29" fill="none" stroke="#ffb35c" stroke-width="1.6" stroke-opacity=".8" />
    <path d="M32 3l25 14.5v29L32 61 7 46.5v-29z" fill="none" stroke="#ff9a45" stroke-width="2" stroke-linejoin="round" />
  </svg>
)

