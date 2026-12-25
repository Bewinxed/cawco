/**
 * A section as the canvas page has it before its module loads (the stage
 * reads it from the states file itself, no transform): its name in plain
 * words and its stories, so the page names the section and stands each
 * story's frame in its place while it draws.
 */
export interface SectionPlan {
  /** The states file's `title`, else its component's name, else its file's. */
  name: string;
  /** Whether it sets a story up (`beforeEach`), which may hold modules of its own (stage.ts `OWN_PATH`): the page asks for them as it opens. */
  seeds: boolean;
  /** Each story with the window it is laid out in (stage.ts `storyWindow`). */
  stories: { label: string | null; name: string; width: number }[];
}
