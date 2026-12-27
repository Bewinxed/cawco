/** The page in the person's scheme, light or dark, and with it as it changes: the house's colours read the class (dashboard design.css). */
export const followScheme = (): void => {
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const follow = () =>
    document.documentElement.classList.toggle("dark", dark.matches);
  dark.addEventListener("change", follow);
  follow();
};
