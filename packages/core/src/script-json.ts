/** A JSON value in a script tag of a page CawCo writes, nothing in it able to close the tag. */
export const scriptJson = (id: string, value: unknown): string =>
  `<script type="application/json" id="${id}">${JSON.stringify(value).replaceAll("<", "\\u003c")}</script>`;
