/*
 * Applies this browser's personal settings to <html> before the first paint, so no page ever shows
 * another theme first (specs/008-user-settings, FR-014). Loaded as a blocking script from <head>.
 * It mirrors src/features/settings/{preferences,store}.ts; boot-script.test.ts keeps the two equal.
 */
(function () {
  var options = {
    theme: ["light", "dark", "blossom", "mint", "system"],
    textSize: ["small", "default", "large"],
    motion: ["system", "reduce"],
    density: ["comfortable", "compact"],
  };
  var defaults = { theme: "system", textSize: "default", motion: "system", density: "comfortable" };
  var stored = null;
  var chosen = {};
  try {
    stored = JSON.parse(window.localStorage.getItem("myhcmus.settings"));
  } catch {
    stored = null;
  }
  for (var key in defaults) {
    chosen[key] = stored && options[key].indexOf(stored[key]) > -1 ? stored[key] : defaults[key];
  }
  var theme = chosen.theme;
  if (theme === "system") {
    theme = "light";
    try {
      if (window.matchMedia("(prefers-color-scheme: dark)").matches) theme = "dark";
    } catch {
      theme = "light";
    }
  }
  var root = document.documentElement;
  root.setAttribute("data-theme", theme);
  if (chosen.textSize !== "default") root.setAttribute("data-text-size", chosen.textSize);
  if (chosen.motion === "reduce") root.setAttribute("data-motion", "reduce");
  if (chosen.density === "compact") root.setAttribute("data-density", "compact");
})();
