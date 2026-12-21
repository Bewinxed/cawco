/**
 * The pane's own line: what last went wrong in the frame.
 */
interface Failure {
  again: "reload" | null;
  message: string;
}
export class PaneNotice {
  /**
   * What last went wrong, and what trying again means: the frame's own
   * errors (a capture the page refused) reload the frame. A page's own send
   * the hub refused, and a field the hub's bounds refused, have no way back
   * here: the page sends again from its own button, and says a field's
   * problem under the field; the band goes once the page is heard from
   * again.
   */
  failure = $state<Failure | null>(null);

  say(next: Failure | null) {
    this.failure = next;
  }
}
