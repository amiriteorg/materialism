/** Said when a file of the program itself, not of the user, didn't come. */
export const MISSING = 'A part of the program did not load. Check your connection, then load the page again.'

/**
 * Whether this is how a browser says that it could not load a file of the program: because the connection broke off, or
 * because a new version was put online since the page was opened. Chrome, Firefox and Safari each have their own words.
 */
export const isMissing = (said: string): boolean =>
  said === MISSING || /(?:fetch|loading) dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(said)
