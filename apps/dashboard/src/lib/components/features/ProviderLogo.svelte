<script lang="ts" module>
  /*
   * Every mark here is square, and that is a hard requirement rather than a
   * coincidence: the caller sizes this with one role, so a mark whose viewBox
   * is wider than it is tall gets letterboxed inside that square and lands
   * shorter than the number asked for. The `logos` set is a brand set, not an
   * icon set, and several of its entries are wordmarks — `logos:nvidia` is
   * 512x98, so at 9px it draws 1.7px of ink and reads as a smudge, while
   * `logos:google-gemini` (512x188) and `logos:meta-icon` (256x171) land short
   * by different amounts again. That is why a single ring could never sit at an
   * even distance from all of them. Where `logos` has only a wide mark, the
   * square sibling from `thesvg-color` is used instead. A brand whose own
   * mark is not square in any set (Figma's, 2:3; Drive's, Gmail's) stands
   * centred in the square at its full height or width.
   */
  import {
    LogoClaude as IconClaude,
    LogoDeepseek as IconDeepseek,
    LogoFigma as IconFigma,
    LogoGemini as IconGemini,
    LogoGitea as IconGitea,
    LogoGithub as IconGithub,
    LogoGitlab as IconGitlab,
    LogoGmail as IconGmail,
    LogoGoogleDrive as IconGoogleDrive,
    LogoGrok as IconGrok,
    LogoLinear as IconLinear,
    LogoMeta as IconMeta,
    LogoMinimax as IconMinimax,
    LogoMistral as IconMistral,
    LogoMoonshot as IconMoonshot,
    LogoNvidia as IconNvidia,
    LogoOpenai as IconOpenai,
    LogoQwen as IconQwen,
    LogoSlack as IconSlack,
    LogoZhipu as IconZhipu,
  } from "@cawco/icons/marks";
  import type { Component } from "svelte";
  import type { VariantProps } from "tailwind-variants/lite";
  import { cn, tv } from "#lib/utils.js";

  /** Its size by where it stands (DESIGN.md, Icons, Sizes: "12px beside meta
      text, 16px in controls and rows (the default for any unsized icon),
      20px in nav and headers"), and its callers' look: at 80%. A caller
      never tints a mark, so no look carries a colour. */
  const providerLogoVariants = tv({
    variants: {
      size: {
        meta: "size-icon-16",
        control: "size-icon-16",
        nav: "size-icon-20",
        /* Its caller's box whole: a mark standing in a box sized by the
           part it is in (an inline chip's mark box). */
        fill: "block size-full",
      },
      fade: { dim: "opacity-80" },
    },
    defaultVariants: { size: "control" },
  });

  type ProviderLogoLooks = VariantProps<typeof providerLogoVariants>;

  /* `nemotron` is the only id that resolves to this lab (see `provider.ts`), so
     the Nemotron mark is the accurate one as well as the square one. */

  const LOGOS = {
    anthropic: IconClaude,
    openai: IconOpenai,
    deepseek: IconDeepseek,
    google: IconGemini,
    xai: IconGrok,
    qwen: IconQwen,
    moonshot: IconMoonshot,
    zhipu: IconZhipu,
    meta: IconMeta,
    mistral: IconMistral,
    minimax: IconMinimax,
    nvidia: IconNvidia,
    github: IconGithub,
    gitlab: IconGitlab,
    gitea: IconGitea,
    linear: IconLinear,
    slack: IconSlack,
    gmail: IconGmail,
    figma: IconFigma,
    drive: IconGoogleDrive,
  } satisfies Record<string, Component>;

  /* The marks drawn in a single ink. Upstream they carry a fixed dark fill
     (the GitHub mark) or none at all, which paints black. */
  const INK = new Set(["openai", "xai", "moonshot", "github", "linear"]);

  /**
   * A mark's classes by its look, merged once per look: a picker draws a
   * mark on every row, each at the same look.
   */
  const looks = new Map<string, string>();
  const classesOf = (
    size: ProviderLogoLooks["size"],
    fade: ProviderLogoLooks["fade"],
    className: string
  ): string => {
    const key = `${size}|${fade}|${className}`;
    let classes = looks.get(key);
    if (classes === undefined) {
      classes = cn(providerLogoVariants({ size, fade }), className);
      looks.set(key, classes);
    }
    return classes;
  };

  /** A provider a mark is drawn for. */
  export type MarkedProvider = keyof typeof LOGOS;

  /** Whether a mark is drawn for `provider`, so a caller knows to stand its own glyph instead. */
  export const hasProviderLogo = (provider: string): boolean =>
    Object.hasOwn(LOGOS, provider);
</script>

<script lang="ts">
  /**
   * A provider's mark, as a passive glyph: the lab behind a model (next to its
   * name in a delegate's header or a picker row), or a provider named outright
   * (GitHub on the clone controls, OpenAI on the Codex tab). A caller never
   * tints a mark: it may only place it. Multi-colour marks keep their brand
   * colours. A mark drawn in one ink (see `INK`) ships as fixed black, which
   * vanishes on the dark theme, so it is filled with `--color-tx` instead and
   * follows the theme. A model nobody here has a logo for renders nothing, and
   * the caller keeps whatever it had been showing instead.
   */
  import { providerOf } from "#lib/cawco/provider.js";

  let {
    model = "",
    provider,
    size,
    class: className = "",
    fade,
  }: ProviderLogoLooks & {
    /** The model id as known on the wire; the provider is read off its name. */
    model?: string;
    /** The provider named outright, for a mark that stands for no model. */
    provider?: string;
    class?: string;
  } = $props();

  const key = $derived(provider ?? providerOf(model) ?? "");
  const Logo = $derived<Component | undefined>(
    Object.hasOwn(LOGOS, key) ? LOGOS[key as MarkedProvider] : undefined
  );
  const classes = $derived(classesOf(size, fade, className));

  // A `Record` lookup returns the component or `undefined`; that is the signal
  // the caller's own glyph should keep standing. So the whole body is guarded.
</script>

{#if Logo}
  <!--
    Sized by its role's `size-*` class: these marks arrive from
    `unplugin-icons` carrying `width="1.2em" height="1.2em"`, presentation
    attributes at the bottom of the cascade, which the class overrides as it
    does on every other icon in the app.
  -->
  <Logo
    aria-hidden="true"
    data-slot="provider-logo"
    data-ink={INK.has(key) || undefined}
    class={INK.has(key) ? cn("text-tx", classes) : classes}
  />
{/if}
