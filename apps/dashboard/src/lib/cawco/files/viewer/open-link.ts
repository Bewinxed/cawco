/**
 * A link in a Word or PowerPoint file, or in a workbook's cell, pressed: a
 * web page or an address to write to opens in a tab of its own that knows
 * nothing of this one. Whoever wrote the file wrote the link, so any other
 * address, one with no scheme among them (it would be read against the
 * dashboard's own), opens nothing.
 */
const OPENS: ReadonlySet<string> = new Set(["http:", "https:", "mailto:"]);

export const openLink = (address: string): void => {
  if (URL.canParse(address) && OPENS.has(new URL(address).protocol)) {
    window.open(address, "_blank", "noopener,noreferrer");
  }
};
