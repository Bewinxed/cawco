/**
 * The kit's AskCard (Component Story Format 3, live components) in a frame
 * of its own (ask-card-frame): what an agent asks of the person, at the
 * card's least width, holding each kind of thing it asks about.
 */
import AskCardFrame from "./ask-card-frame.svelte";

export default {
  title: "Kit/Ask card",
  component: AskCardFrame,
};

/** A command to approve, its acts at opposite ends. */
export const Command = { args: { asks: "command" } };

/** A question whose options say why each is there, what it costs and what it leads to. */
export const InWords = { args: { asks: "words" } };

/** A question about a look, each answer its picture. */
export const AboutALook = { args: { asks: "look" } };

/** Its machine went away: it stands dimmed. */
export const Held = { args: { asks: "command", held: true } };
