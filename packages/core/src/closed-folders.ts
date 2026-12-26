/**
 * THE FOLDERS OF A CLONE THAT CAN'T BE OPENED. git goes on without one: it
 * warns, leaves everything in it out of what it answers, and ends well. So
 * whatever goes by what git says of a clone, whether it may be deleted or
 * holds work that isn't committed, asks for these too.
 *
 * Each folder is asked for itself, by the access(2) of whoever runs it, and
 * no warning is read: its words are git's and may change. What is not gone
 * into: git's own folder, and the packages an installer puts there again.
 */

/** The shell that runs `then` for each such folder of the one it starts in, `$at` its path from there. In `then`, no single quote. */
export const closedFolders = (then: string): string =>
  `find . \\( -name .git -o -name node_modules \\) -prune -o -type d -exec sh -c 'for at do { [ -r "$at" ] && [ -x "$at" ]; } || { at=\${at#./}; ${then}; }; done' sh {} +`;
