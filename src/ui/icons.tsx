import type { ComponentChildren } from 'preact'

const Icon = ({ children }: { children: ComponentChildren }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {children}
  </svg>
)
export const Close = () => <Icon><path d="M4 4l8 8M12 4l-8 8" /></Icon>
export const Plus = () => <Icon><path d="M8 3.5v9M3.5 8h9" /></Icon>
export const Undo = () => <Icon><path d="M6 3.5L3 6.5l3 3M3.4 6.5h6.1a3 3 0 010 6H7" /></Icon>
export const Redo = () => <Icon><path d="M10 3.5l3 3-3 3M12.6 6.5H6.5a3 3 0 000 6H9" /></Icon>
export const Eye = () => <Icon><path d="M1.8 8S4 3.8 8 3.8 14.2 8 14.2 8 12 12.2 8 12.2 1.8 8 1.8 8z" /><circle cx="8" cy="8" r="1.8" /></Icon>
export const EyeOff = () => <Icon><path d="M3 3l10 10M6.2 4.1A6 6 0 018 3.8c4 0 6.2 4.2 6.2 4.2a11 11 0 01-2 2.5M4 5.6A11 11 0 001.8 8S4 12.2 8 12.2c.9 0 1.7-.2 2.4-.5" /></Icon>
export const Fold = ({ open }: { open: boolean }) => <Icon><path d={open ? 'M4 6l4 4 4-4' : 'M6 4l4 4-4 4'} /></Icon>
export const Down = () => <Icon><path d="M5 6.5l3 3 3-3" /></Icon>
export const Play = () => <Icon><path d="M5 3.2l7.5 4.8L5 12.8z" fill="currentColor" /></Icon>
export const Pause = () => <Icon><path d="M5.5 3.5v9M10.5 3.5v9" stroke-width="2" /></Icon>
export const Bin = () => <Icon><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" /></Icon>
export const Frame = () => <Icon><path d="M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3" /></Icon>
export const Heart = () => <Icon><path d="M8 13S2.5 9.8 2.5 6.2A2.9 2.9 0 018 5a2.9 2.9 0 015.5 1.2C13.5 9.8 8 13 8 13z" /></Icon>
export const More = () => <Icon><circle cx="3.5" cy="8" r=".6" fill="currentColor" /><circle cx="8" cy="8" r=".6" fill="currentColor" /><circle cx="12.5" cy="8" r=".6" fill="currentColor" /></Icon>
