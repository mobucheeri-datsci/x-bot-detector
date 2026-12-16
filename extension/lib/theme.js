// Matches X's display theme so injected UI looks native.
// X paints the page background white (light), dark blue (dim) or black (dark).
(function () {
  "use strict";
  function theme() {
    const bg = getComputedStyle(document.body).backgroundColor || "";
    const rgb = (bg.match(/\d+/g) || []).slice(0, 3).map(Number);
    if (rgb.length < 3) return "light";
    const [r, g, b] = rgb;
    if (r + g + b > 600) return "light";
    if (r < 10 && g < 10 && b < 10) return "dark";
    return "dim";
  }
  globalThis.XBD = Object.assign(globalThis.XBD || {}, { theme });
})();
