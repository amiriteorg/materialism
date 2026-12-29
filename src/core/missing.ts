/** Said when a file of the program itself, not of the user, didn't come. */
export const MISSING = 'A part of the program did not load. Check your connection, then load the page again.'

/**
 * Whether this is how a browser says that it could not load a file of the program: because the connection broke off, or
 * because a new version was put online since the page was opened. Chrome, Firefox and Safari each have their own words,
 * and MuTracer puts them behind words of its own. About its patterns it only says those.
 */
export function isMissing(e: unknown): boolean {
  for (let i = 0; i < 5 && e; i++) {
    const said = e instanceof Error ? e.message : String(e)
    if (said === MISSING || /(?:fetch|loading) dynamically imported module|Importing a module script failed|Unable to preload CSS|Failed to load Material Graph/i.test(said)) return true
    e = e instanceof Error ? e.cause : null
  }
  return false
}
