// Read-aloud player component. Hand-written plain ESM (no build step), so `dist/` is the
// source here. The browser part is read-aloud.client.js, the styles read-aloud.css.
import fs from "node:fs"
import { h } from "preact"

const read = (name) => fs.readFileSync(new URL(name, import.meta.url), "utf8")
const script = read("./read-aloud.client.js")
const css = read("./read-aloud.css")

const button = (action, label, icon) =>
  h("button", { type: "button", class: `ra-btn ra-${action}`, "data-action": action, "aria-label": label, title: label }, icon)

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
  )

ReadAloud.afterDOMLoaded = script
ReadAloud.css = css

export const ReadAloudComponent = () => ReadAloud
export { ReadAloudComponent as ReadAloud }
export default ReadAloudComponent
