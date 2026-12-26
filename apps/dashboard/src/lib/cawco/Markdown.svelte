<script lang="ts">
  /**
   * The app's markdown: the kit's (components/ui/markdown) with what it
   * draws of CawCo in the words: each mention a session's reference, each
   * skill the session has its chip, a fence the console's code well, a
   * `cawco:` link its kind's element, a link to a file's path the file's
   * chip, a picture given by its file's path that file, and a link to a clip
   * a question shows that clip, played where it stands.
   */
  import { isAskClip } from "@cawco/core/ask-card";
  import { inlineBlockName } from "@cawco/core/inline-blocks";
  import { renameFences } from "@cawco/core/markdown-code";
  import { outsideCode } from "@cawco/core/outside-code";
  import { linkBareSessions, referenceHref } from "@cawco/core/references";
  import { namesIn, skillWords } from "@cawco/core/skill-words";
  import type { ComponentProps } from "svelte";
  import type {
    CodeOptions,
    MarkdownImage,
    MarkdownInlineCode,
    MarkdownLink,
  } from "svelte-words";
  import OutputBlock from "#lib/components/features/tool-cards/OutputBlock.svelte";
  import { Markdown } from "#lib/components/ui/markdown/index.js";
  import { fileAt } from "#lib/platform/hub-file.js";
  import LateModule from "#lib/platform/LateModule.svelte";
  import { markMentions } from "./find/mention.svelte";
  import { markdownBlocksHere } from "./markdown-blocks";
  import {
    markdownFleetAbove,
    markdownFleetHere,
    plainReferenceOf,
  } from "./markdown-fleet";
  import { sessionHere } from "./session-here";
  import { markSkills, skillNamed, skillsHere } from "./skill-chips";
  import { writtenPath } from "./written-path";

  let {
    said = false,
    personSaid,
    blocksAt,
    ...rest
  }: Omit<
    ComponentProps<typeof Markdown>,
    "marks" | "code" | "image" | "inlineCode" | "link" | "when"
  > & {
    /**
     * The person's own words: each `/name` of a skill the session has is
     * drawn as its chip (skill-chips.ts `markSkills`), and every mention the
     * composer wrote is its kind's reference, an old one's too
     * (mention.svelte.ts `markMentions`).
     */
    said?: boolean;
    /** With `said`, what of these words they wrote, where CawCo wrote the rest: only a skill named there is a chip. */
    personSaid?: string[];
    /**
     * The reply these words are, in a transcript that draws an agent's
     * blocks (markdown-blocks.ts): a named `openui` fence is its block, by
     * this reply. Left out, every fence is code.
     */
    blocksAt?: string;
  } = $props();

  /** The block component a transcript provides; none elsewhere. */
  const Block = markdownBlocksHere();

  /**
   * The skills of the session whose words these are (SessionPane): a code
   * span that is exactly one's name, with or without its slash, is its
   * chip, in anyone's words.
   */
  const skills = skillsHere();
  /**
   * What this markdown reads of the fleet, as its host provides it: a
   * reference's chip and a skill's. None on the stage or in a comment
   * card's thread, which draw each reference as its label and load no store.
   */
  const fleet = markdownFleetHere();
  /**
   * Whether a host provides the fleet: then every code span is drawn here,
   * a chip as soon as the skill it names and the fleet are read, whenever
   * that is. Where none does, a code span is code.
   */
  const chips = markdownFleetAbove() !== undefined;

  /** The session these words stand in, whose files a written path names. */
  const here = sessionHere();
  /**
   * The reference a link's destination is: a `cawco:` one as written, and a
   * file's path (written-path.ts) as the file of the session it stands in,
   * or, in no session, nothing to open.
   */
  function referenceIn(href: string): string {
    const path = writtenPath(href);
    return path === null
      ? href
      : referenceHref("file", `${here?.() ?? ""}/${path}`);
  }

  /** The address of the picture at `path`, a file of the session it stands in; none while the hub is asked, in no session, and where there is no such file. */
  const pictureAt = (path: string): string | undefined => {
    const session = here?.();
    return session === undefined
      ? undefined
      : fleet()?.writtenBytes(session, path)?.href;
  };

  /**
   * Words as drawn, outside their code: each mention its kind's reference
   * (mention.svelte.ts `markMentions`), and in the person's own each skill
   * marked.
   */
  function marked(words: string): string {
    const blocks = Block && blocksAt !== undefined ? named(words) : words;
    // An agent's reply with no "@" holds no mention, and one with no
    // session link standing bare none to draw: drawn as written, with no
    // walk of its lines on every chunk.
    if (!(said || blocks.includes("@") || blocks.includes("cawco:session/"))) {
      return blocks;
    }
    const known = skills().keys();
    const names = said
      ? skillWords(personSaid ? namesIn(personSaid, known) : known)
      : null;
    return outsideCode(blocks, (run) =>
      markMentions(run, said, (between) =>
        markSkills(linkBareSessions(between), names)
      )
    );
  }

  /**
   * The language a named block's fence is drawn under: `openui:` and its
   * name. Markdown hands a fence's code only the first word of its info
   * string, and a block's name is in the rest (`name="…"`).
   */
  const BLOCK = "openui:";

  /** `words` with each fence naming a block written under its block's language ({@link BLOCK}). */
  function named(words: string): string {
    if (!words.includes("openui")) {
      return words;
    }
    return renameFences(words, ({ lang, meta }) => {
      const name = inlineBlockName(lang, meta);
      return name ? `${BLOCK}${encodeURIComponent(name)}` : null;
    });
  }

  /** The block a fence's language names, or null when it is code. */
  const blockNamed = (language: string): string | null =>
    language.startsWith(BLOCK)
      ? decodeURIComponent(language.slice(BLOCK.length))
      : null;
</script>

<!-- A fence is code, and the console has one surface for code: the same
     well a tool result opens into, painted by the same highlighter, whose
     house code tokens carry both appearances. The well is `not-prose`, so
     prose's `pre` and `code` dressing leaves it alone; inline code keeps
     it, because it is prose, not a listing. A fence's lines each end in a
     line feed, and the well's text ends at its last line. -->
{#snippet code({ code: lines, language, isIncomplete }: CodeOptions)}
  {const text = $derived(lines.endsWith("\n") ? lines.slice(0, -1) : lines)}
  {const name = $derived(
    Block && blocksAt !== undefined ? blockNamed(language) : null
  )}
  {#if Block && blocksAt !== undefined && name}
    <!-- A named openui fence in a reply is the agent's block (tsk-330),
         drawn in place of its code; one still open is being written. -->
    <Block
      at={blocksAt}
      {name}
      source={text}
      streaming={!!rest.streaming && isIncomplete}
    />
  {:else}
    <div class="not-prose my-items">
      <OutputBlock
        language={language === "text" ? undefined : language}
        {text}
      />
    </div>
  {/if}
{/snippet}

<!-- A code span naming a skill of this session, exactly, is that skill's
     chip (SkillChip); any other is code. -->
{#snippet inlineCode({ code: text }: MarkdownInlineCode)}
  {const skill = $derived(skillNamed(skills(), text))}
  {const Chip = $derived(fleet()?.SkillChip)}
  {#if skill && Chip}
    <Chip {skill} />
  {:else}
    <code dir="ltr">{text}</code>
  {/if}
{/snippet}

<!-- A `cawco:` reference is drawn as its kind's element (a session as its
     chip), or as its label alone when the dashboard knows no such kind or
     id (references.ts). A file's path is that file's chip, or the label
     alone where neither the session nor its project has the file. Every
     other link is markdown's own anchor. A clip a question shows is its
     player. -->
{#snippet link({ href, html, text, title }: MarkdownLink)}
  {#if href && isAskClip(href)}
    <LateModule load={() => import("./tasks/MediaPlayer.svelte")}>
      {#snippet children({ default: MediaPlayer })}
        <MediaPlayer
          capped
          kind="video"
          name={title ?? text}
          source={fileAt(href)}
        />
      {/snippet}
    </LateModule>
  {:else}
    {@render reference(href, html, text)}
  {/if}
{/snippet}

{#snippet reference(href: string | null, html: string, text: string)}
  {const drawn = $derived(
    (fleet()?.referenceOf ?? plainReferenceOf)(referenceIn(href ?? ""))
  )}
  {#if drawn.draw === "element"}
    <drawn.element at={drawn.at} id={drawn.id} kind={drawn.kind} label={text} />
  {:else}
    {@html html}
  {/if}
{/snippet}

<!-- A picture given by a file's path is that file's, found as a link to it
     is; its words alone where there is no such file. Any other is markdown's
     own. -->
{#snippet image({ alt, src, title }: MarkdownImage)}
  {const file = $derived(pictureAt(writtenPath(src) ?? src))}
  {#if file}
    <img {alt} src={file} {title} />
  {:else}
    {alt}
  {/if}
{/snippet}

<Markdown
  {...rest}
  {code}
  {image}
  {inlineCode}
  {link}
  marks={marked}
  when={{
    image: ({ src }) => writtenPath(src) !== null,
    inlineCode: () => chips,
    link: ({ href }) =>
      !!href &&
      (href.startsWith("cawco:") ||
        isAskClip(href) ||
        writtenPath(href) !== null),
  }}
/>
