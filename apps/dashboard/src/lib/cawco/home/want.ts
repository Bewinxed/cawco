import { questionsOf } from "@cawco/core/question";
import type { ConversationItem } from "./home-state.svelte";

/** What a conversation asks of the person, in the words it is asked: its newest ask's question, a permission's summary, a page's ask. */
export const wantOf = ({ items: [newest] }: ConversationItem): string => {
  if (!newest) {
    return "";
  }
  if (newest.kind === "artifact") {
    return newest.title;
  }
  return newest.isQuestion
    ? (questionsOf(newest.request.toolName, newest.request.input)?.[0]
        ?.question ?? newest.ask)
    : newest.ask;
};
