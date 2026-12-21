#!/usr/bin/env node
// Read-aloud experiment: turns a content file (or one paragraph of it) into speech on this machine
// with Piper (local neural TTS), so the text never leaves the computer.
//
//   node scripts/tts-sample.mjs <file.md> [--paragraph N] [--voice NAME|all] [--speed X] [--out DIR]
//
// Needs the Piper venv from `npm run tts:setup`. See README, "Read-aloud sample".
// Output goes outside the repo (default ~/iszf-tts/samples): audio made from the text is text too.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { pathToFileURL } from "node:url"

export const HU_VOICES = ["hu_HU-anna-medium", "hu_HU-berta-medium", "hu_HU-imre-medium"]
const HOME = process.env.ISZF_TTS_HOME || path.join(os.homedir(), "iszf-tts")

// Lines that are site navigation or structure, not prose to read out.
const NAV = /^(Előző|Következő|Egység|Téma|Másik réteg)[\s:].*\[\[/

export function proseParagraphs(markdown) {
  const body = markdown.replace(/^---\n[\s\S]*?\n---\n/, "")
  return body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p && !/^(#|---|\[\^|[-*+] |\d+\. |>|\||```)/.test(p) && !NAV.test(p))
}

export function toSpeech(paragraph) {
  return paragraph
    .replace(/\[\^[^\]]+\]/g, "") // footnote markers
    .replace(/\[\[[^\]|]*\|([^\]]+)\]\]/g, "$1") // [[path|Label]]
    .replace(/\[\[([^\]]+)\]\]/g, (_, p) => path.basename(p)) // [[path]]
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1") // [text](url), images
    .replace(/(\*\*|__|\*|_|`)/g, "")
    .replace(/\\([[\]()])/g, "$1") // escaped brackets
    .replace(/\s*\n\s*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
}

function arg(args, name, fallback) {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: ["pipe", "inherit", "inherit"], ...opts })
  if (r.error || r.status !== 0) {
    console.error(`Failed: ${cmd} ${args.join(" ")}`)
    process.exit(1)
  }
}

function hasCommand(cmd) {
  return spawnSync("sh", ["-c", `command -v ${cmd}`], { stdio: "ignore" }).status === 0
}

function main(args) {
  const file = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")))
  if (!file) {
    console.error(
      "Usage: node scripts/tts-sample.mjs <file.md> [--paragraph N] [--voice NAME|all] [--speed X] [--out DIR]",
    )
    process.exit(2)
  }
  const only = arg(args, "--paragraph", null) // default: the whole file
  const voiceArg = arg(args, "--voice", "all")
  const voices = voiceArg === "all" ? HU_VOICES : [voiceArg]
  // Piper's length scale: above 1 is slower. --speed 0.9 reads 10% slower.
  const lengthScale = (1 / Number(arg(args, "--speed", "0.9"))).toFixed(2)
  const outDir = path.resolve(arg(args, "--out", path.join(HOME, "samples")))
  const python = process.env.ISZF_TTS_PYTHON || path.join(HOME, "venv", "bin", "python")
  const voiceDir = path.join(HOME, "voices")

  if (!fs.existsSync(python)) {
    console.error(`Piper is not installed (${python} is missing). Run: npm run tts:setup`)
    process.exit(1)
  }
  const paragraphs = proseParagraphs(fs.readFileSync(file, "utf8"))
  const picked = only === null ? paragraphs : paragraphs.slice(only - 1, only)
  if (!picked.length) {
    console.error(
      `Nothing to read (paragraph: ${only ?? "all"}); the file has ${paragraphs.length} prose paragraphs.`,
    )
    process.exit(1)
  }
  // One paragraph per line: Piper reads its input line by line.
  const text = picked.map(toSpeech).join("\n")
  fs.mkdirSync(outDir, { recursive: true })
  fs.mkdirSync(voiceDir, { recursive: true })
  const stem = path.basename(file, ".md") + (only === null ? "" : `-p${only}`)
  fs.writeFileSync(path.join(outDir, `${stem}.txt`), text + "\n")

  const mp3 = hasCommand("ffmpeg")
  for (const voice of voices) {
    const model = path.join(voiceDir, `${voice}.onnx`)
    if (!fs.existsSync(model)) {
      console.log(`Downloading voice ${voice}...`)
      run(python, ["-m", "piper_tts.download_voices", "--download-dir", voiceDir, voice])
    }
    const wav = path.join(outDir, `${stem}-${voice}.wav`)
    const started = Date.now()
    run(
      python,
      [
        "-m",
        "piper_tts",
        "-m",
        model,
        "--length-scale",
        lengthScale,
        "--sentence-silence",
        "0.4",
        "-f",
        wav,
      ],
      { input: text },
    )
    let result = wav
    if (mp3) {
      result = wav.replace(/\.wav$/, ".mp3")
      run("ffmpeg", [
        "-loglevel",
        "error",
        "-y",
        "-i",
        wav,
        "-codec:a",
        "libmp3lame",
        "-q:a",
        "4",
        result,
      ])
      fs.rmSync(wav)
    }
    console.log(`${voice}: ${result} (${((Date.now() - started) / 1000).toFixed(1)} s)`)
  }
  if (!mp3) console.log("ffmpeg not found, kept WAV files (brew install ffmpeg for MP3).")
  console.log(`Text that was read: ${path.join(outDir, `${stem}.txt`)}`)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2))
