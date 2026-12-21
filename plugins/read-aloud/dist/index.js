// Read-aloud player component. Hand-written plain ESM (no build step), so `dist/` is the
// source here. The browser part is read-aloud.client.js, the styles read-aloud.css.
import fs from "node:fs"
import { h } from "preact"

const read = (name) => fs.readFileSync(new URL(name, import.meta.url), "utf8")
const script = read("./read-aloud.client.js")
const css = read("./read-aloud.css")

const button = (action, label, icon) =>
  h("button", { type: "button", class: `ra-btn ra-${action}`, "data-action": action, "aria-label": label, title: label }, icon)

// Keyboard shortcuts, shown by "?" (read-aloud.client.js handles the keys).
const SHORTCUTS = [
  [["p"], "Lejátszás / szünet"],
  [["←"], "Előző mondat"],
  [["→"], "Következő mondat"],
  [["r"], "Mondat ismétlése"],
  [["0"], "Ugrás a szöveg elejére"],
  [["1", "9"], "Ugrás a szöveg 10–90%-ára (pl. a 7 a 70%-ára)"],
  [["<"], "Lassabb tempó"],
  [[">"], "Gyorsabb tempó"],
  [["?"], "Billentyűparancsok"],
  [["Esc"], "Ablak bezárása"],
]

// Touch gestures, while playing (read-aloud.client.js).
const GESTURES = [
  ["Húzás balra", "Következő mondat"],
  ["Húzás jobbra", "Előző mondat"],
  ["Dupla koppintás jobb oldalt", "Következő mondat"],
  ["Dupla koppintás bal oldalt", "Előző mondat"],
  ["Koppintás egy mondatra", "Ugrás arra a mondatra"],
]

const keys = (list) =>
  list.length === 2 ? [h("kbd", null, list[0]), " – ", h("kbd", null, list[1])] : h("kbd", null, list[0])

const help = () =>
  h(
    "dialog",
    { class: "ra-keys", "aria-labelledby": "ra-keys-title" },
    h("h2", { id: "ra-keys-title" }, "Billentyűparancsok – felolvasás"),
    h(
      "table",
      null,
      h("tbody", null, ...SHORTCUTS.map(([k, label]) => h("tr", null, h("td", null, label), h("td", null, keys(k))))),
    ),
    h("h3", null, "Érintőképernyőn, lejátszás közben"),
    h(
      "table",
      null,
      h("tbody", null, ...GESTURES.map(([gesture, label]) => h("tr", null, h("td", null, label), h("td", null, gesture)))),
    ),
    h("form", { method: "dialog" }, h("button", { type: "submit", class: "ra-keys-close" }, "Bezárás")),
  )

const ReadAloud = ({ displayClass }) =>
  h(
    "div",
    { class: ["read-aloud", displayClass].filter(Boolean).join(" "), role: "group", "aria-label": "Felolvasás", hidden: true },
    button("toggle", "Felolvasás indítása", "▶"),
    button("prev", "Előző mondat", "⏮"),
    button("repeat", "Mondat ismétlése", "↻"),
    button("next", "Következő mondat", "⏭"),
    h(
      "label",
      { class: "ra-rate" },
      h("span", { class: "ra-sr" }, "Tempó"),
      h(
        "select",
        { "data-setting": "rate", "aria-label": "Tempó" },
        ["0.8", "0.9", "1", "1.1", "1.25"].map((v) => h("option", { value: v, selected: v === "1" }, `${v.replace(".", ",")}×`)),
      ),
    ),
    h("label", { class: "ra-voice" }, h("span", { class: "ra-sr" }, "Hang"), h("select", { "data-setting": "voice", "aria-label": "Hang" })),
    h("span", { class: "ra-status", "aria-live": "polite" }),
    button("help", "Billentyűparancsok (?)", "?"),
    help(),
  )

ReadAloud.afterDOMLoaded = script
ReadAloud.css = css

export const ReadAloudComponent = () => ReadAloud
export { ReadAloudComponent as ReadAloud }
export default ReadAloudComponent
