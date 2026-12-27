/** The extension's window: asks, and says yes to the frame that opened it (entrypoints/link), which goes on in this same window. A no closes it. */
import { mount } from "svelte";
import { accessTo, questionHere, type Yes } from "../../lib/question";
import { followScheme } from "../../lib/scheme";
import Ask from "./Ask.svelte";

const question = questionHere();

/** In the press itself: the browser asks for a site only on one. */
const yes = async (): Promise<void> => {
  const granted = await chrome.permissions.request({
    origins: [accessTo(question.origin)],
  });
  await chrome.runtime.sendMessage({
    type: "yes",
    ceremony: question.ceremony,
    granted,
  } satisfies Yes);
};

followScheme();
mount(Ask, { props: { question, yes }, target: document.body });

/** Taller for a name that takes more lines than the window has room for. */
await document.fonts.ready;
const over = document.documentElement.scrollHeight - innerHeight;
const { id } = await chrome.windows.getCurrent();
if (id !== undefined && over > 0) {
  await chrome.windows.update(id, { height: outerHeight + over });
}
