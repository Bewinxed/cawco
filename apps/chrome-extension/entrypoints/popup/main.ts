/** What the extension's icon opens: the connected CawCo, and the way to let it go for another. */
import { mount } from "svelte";
import { connectedTo } from "../../lib/connected";
import { followScheme } from "../../lib/scheme";
import Icon from "./Icon.svelte";

followScheme();
mount(Icon, {
  props: { connected: await connectedTo() },
  target: document.body,
});
