# Changelog

All notable changes to Rugby Management. Versions match the tags and the
GitHub releases.

## 1.1.0 (2026-12-13)

### New: Training plans

A new **Training** page (`/training`) for planning sessions.

- **Drill library** of 51 drills, each with a small looping animated diagram,
  filtered by focus: warm-up, handling, evasion, attack, defence, tackling,
  breakdown, kicking, set piece, fitness, game, cool-down, maul, goal line
  and rush defence. Each drill has coaching points and "make it harder"
  progressions, and opens full size when clicked. Lineout drills assume
  uncontested U14 lineouts.
- **Session plan:** drag drills in, or slot in warm-ups, drinks breaks, coach
  talks, match play, cool-downs and custom blocks. Set the minutes for each
  block, reorder blocks, and see running clock times and a coloured timeline
  against the session length, plus a kit list.
- **Nine ready-made 60-minute templates:** a general session, match play,
  rucks, mauls, scrums, lineouts, faster into the breakdown, goal-line
  defence and beating a rush defence.
- **Saving:** plans save themselves as you edit (or press Save) to
  `training.json` in the data folder.
- **Session history** lists every plan, upcoming and past, with search, a
  team filter, and Open, Duplicate, HTML, PDF and Delete on each row.
- **Print** gives a one-sheet session plan.

### New: HTML and PDF downloads

- **Two download buttons, HTML and PDF,** each with a file icon (blue for
  HTML, red for PDF). They appear in the top toolbar, at the top right of
  the Session plan and on every Session history row.
- **HTML download works on iPhones.** It used to draw itself with
  JavaScript, so it came up blank when opened from Mail, Files or WhatsApp
  on an iPhone (Quick Look runs no scripts). It is now plain HTML with the
  diagram movement built into each SVG, so it shows and moves without
  JavaScript on iPhone, Android and Windows. Tapping a diagram jumps to that
  drill's full-size card with its coaching points, progressions and coach's
  notes, and a link back to the plan.
- **PDF download (A4):**
  - Starts with the session overview, followed by one page per drill.
  - Each drill page has a large diagram, a numbered 1–4 step-by-step strip,
    coaching points, progressions and coach's notes.
  - **Moving diagrams in Adobe Acrobat / Adobe Reader.** Each drill's
    diagram plays on its page; click it to pause or play. Every other viewer,
    phones included, shows the still diagram and the step strip.
  - Printed by the server with the Chrome or Edge already on the PC; set
    `PDF_BROWSER` in the env file to use another Chromium browser. A PDF
    takes about half a minute to make, and the page says so while it works.
- The page's buttons line up evenly in the Session history rows.

### New drills: the December Christmas session

Santa's sack raid; Cracker lines: depth and angles off the carrier;
Three-pad breakdown gauntlet; The Snowplough: flat line, up together;
Christmas Express: break and flood; Jackal battle; Ruck numbers: 1 v 2
defend, 2 v 1 clear; Carrier calls: stay up or go down; Paul's Super Fun
Warm-up.

### Team Builder

- **Print sub plan** prints the playing-time table with the substitution
  grid again, without its heading and with tighter rows, so both fit one A4
  landscape page with the title.
- A small gap separates the grid from the playing-time table. A bigger squad
  is scaled down so both tables still fit on one page.

### Launcher

- `runme.exe` is now a window of its own instead of a console. It starts
  Node hidden and shows the server output, with **Open in browser** and
  **Restart** buttons. It also shows the rugby ball icon and title on the
  taskbar, and stops the server when closed.
- A second double-click brings the open window forward.
- `runme.exe dev` runs the server with `node --watch`.
- Leftover servers are found through CIM, since `wmic` is gone from current
  Windows 11.
- `tools\build-runme.ps1` rebuilds the launcher and swaps it in by renaming,
  so it works while the old launcher is still running.

### Under the hood

- New dependency: `pdf-lib` (adds the animation to PDFs).
- New server modules: `server/pdf.js` (headless Chrome/Edge printing) and
  `server/pdfAnimate.js` (animation layers and the Acrobat player script).
- `drillDiagram.js` can now write a diagram's movement as SVG animation
  (`bakeAnimation`) and pick key moments (`keyMoments`). Animation timing is
  rounded so that long drills (14–15 s) still loop correctly.

## 1.0.0 (2026-11-08)

The first version for sharing.

- **First-run setup.** Every page opens the setup screen until the data
  folder, team and Spond login are filled in. Match reports can use Claude
  Code or an Anthropic API key, or be left off, which is the default.
- **Your club's badge.** Put `logo.png`, `crest.png` and/or `badge.png` in a
  `branding` folder inside the data folder to replace the plain rugby-ball
  look.
- **Squad and stat cards, the matchday Team Builder with a substitution
  plan, lineup photos, a Spond team sheet, results tracking and optional AI
  match reports.**
- **Substitution plan:** a period-by-period grid showing who comes on, who
  goes off and who moves. **Print sub plan** fits it on one A4 landscape page.
- **Launcher:** `runme.exe` with o (open browser), r (restart), l (recent
  output) and q (quit).
- The Windows download includes Node.js, so nothing needs installing.
