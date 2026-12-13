# Rugby Management

Team-management tool for Rugby. Squad and stat cards, a
drag-and-drop matchday builder (starting XV + replacements), Sky-Sports-style
lineup graphics, a Spond-ready team sheet with a pitch formation, results
tracking and AI match reports.

## Requirements

- **Windows**, for `runme.exe` and the folder picker. The site itself runs
  anywhere Node does.
- **Node.js 20 or newer**, from https://nodejs.org (the LTS installer is
  fine). The Windows download on the Releases page already includes Node in
  its `node` folder, so it runs without installing it. Running from the
  source code needs Node installed on the machine.

## Setup

```
npm install
```

Run the site with `runme.exe`: a small window of its own that installs
dependencies on the first run, starts the server hidden inside it, shows the
server's output, and opens the browser. **Restart** picks up code changes;
closing the window stops the server. Double-clicking it again while it's
open brings the window forward. `runme.exe dev` restarts the server on every
save. Rebuild it with `tools\build-runme.ps1`. `runme.bat` still works for
anyone who prefers a console, or run:

```
npm run dev
```

Open http://localhost:3001. **On first run every page opens the Setup screen**
(`/setup`) until these are filled in:

1. **Data folder**: where the squad, results, photos and videos are saved. Use a
   shared folder (e.g. a NAS share) on each PC to share one squad.
2. **Your team**: age group and team name, free text.
3. **Spond login**: used to read match availability.
4. **Match reports** (optional, off by default): Claude Code on this PC, an
   Anthropic API key, or off.

Setup saves the per-PC answers (Spond login, data folder, Claude choice, API
key) to the gitignored `pw.env` in this folder. To keep them outside the app
folder instead, put them in `..\secrets\rugby-management.env`, or point
`RUGBY_ENV` at a file; setup then saves there.
The age group and team name go in `settings.json` in the data folder, so every
PC sharing it sees the same team. Settings ▸ **Run setup again** changes any
of it later. `PORT` (default 3001) can be set in the same env file.

If the data folder is set but can't be reached (NAS off), the app shows the
Setup screen with a warning rather than starting an empty squad somewhere else.

## Sections

- **Squad** — `/squad`: a stat card per player (appearances, starts, tries, points,
  conversions, penalties, drop goals, Player of the Match awards, cards, last-5
  form). Filter by season and team.
- **Team Builder** — `/builder`: drag players from the pool onto shirt numbers
  1–15 and the bench (16+). Supports 15s, 13s, 10s and 7s. Pick a captain,
  vice-captain and goal kicker. Players picked out of their listed positions
  are shown in amber, and the builder warns if there's no front-row cover on
  the bench. Spond RSVPs float available players to the top of the pool.
- **Lineup Photo** — `/lineup-photo`: 1080×1350 PNG graphic for social media.
- **Spond Sheet** — `/spond`: team sheet PNG / print, plus a draggable pitch formation.
- **Results** — `/results`: record each match's score, who played and who
  scored. **All player stats are built from these records.**
- **Match Report** — `/report`: Claude writes a report from a recorded match.
- **Fixtures** — `/fixtures`: enter the season's fixtures by hand. Away games
  show the driving distance from your home postcode. The Team Builder's
  "Use next fixture" button reads from this list.
- **Training** — `/training`: plan training sessions. A library of drills,
  each with a small animated diagram, filtered by focus (warm-up, handling,
  evasion, attack, defence, tackling, breakdown, kicking, set piece, fitness,
  games, cool-down). Drag drills into the session or click Add, slot in
  warm-ups, drinks breaks, coach talks, match play and cool-downs, and set
  each block's minutes. Running start times are shown against the session
  length, with a kit list. A new session can start from a ready-made 60-minute
  template (rucks, mauls, scrums, uncontested lineouts, breakdown speed,
  goal-line defence, beating a rush defence). Print gives a one-sheet session
  plan. Plans save themselves as you edit (or press Save), and **Session
  history** lists every saved plan, upcoming and past, with search, a team
  filter, and Open / Duplicate / HTML / PDF / Delete. The **HTML** and **PDF**
  download buttons are also in the top toolbar and at the top right of the
  Session plan.
  - **HTML** saves the session as one self-contained web page that works
    offline on iPhone, Android and Windows. It needs no JavaScript (an
    iPhone's Quick Look preview from Mail, Files or WhatsApp runs none), so
    the diagrams move by SVG animation built into the file. Tapping a diagram
    jumps to that drill's card with its coaching points.
  - **PDF** is A4: the session overview, then one page per drill with a large
    diagram, a numbered step-by-step strip and the coaching points. The
    diagrams move in Adobe Acrobat / Adobe Reader (allow JavaScript if it
    asks; click a diagram to pause or play). Other viewers, phones included,
    show the still diagram and step strip. The server prints the PDF with the
    Chrome or Edge already on the PC (set `PDF_BROWSER` in the env file to use
    another Chromium browser) and adds the animation with `pdf-lib`. Making
    one takes about half a minute.

  Drills and templates live in `public/js/drills.js`; plans are saved to
  `training.json` in the data folder.
- **Settings** — `/settings`: club name and colours, team names, season, Spond
  login, report tone, and the player roster (paste names in bulk, tag positions).

## Data

Player names and photos never go in the repo. Everything is stored in the data
folder chosen during Setup (saved as `RUGBY_DATA_DIR`), e.g.
`\\YourNAS\share\RugbyData` to share one squad between PCs. The JSON
files, `photos/` and `videos/` live there. If that folder can't be reached, the
app holds on the Setup screen, so it can't quietly create an empty squad
somewhere else. The old in-project `data/`, `photos/` and `videos/` folders are
gitignored and no longer used.

The JSON files:

- `squad.json`: players `{ id, name, positions, teams, notes }`
- `selection.json`: the Team Builder's current matchday squad
- `fixtures.json`: the season schedule
- `matches.json`: recorded results (the source of all stats)
- `settings.json`: club and tool settings

Player photos go in `photos/<player id>.jpg` (ids are shown in Settings → Players).

### Your club's badge

The app comes with a plain rugby-ball logo. To use your own, make a `branding`
folder inside the data folder and add any of these PNGs. They show straight
away, on every PC that shares the folder:

- `logo.png`: the wordmark in the top bar and on the lineup photo. It sits on
  the club colour, so a transparent background works best.
- `crest.png`: a square badge for the team sheet and the browser tab.
- `badge.png`: the picture on the lineup photo when the featured player has
  no photo.

## Tech

- Node 20+, Express + EJS, vanilla JS
- `public/js/rugby.js`: shared formats, positions, points values and season
  helpers, used by both the server and the browser
- `html2canvas` and `html-to-image` (CDN) for PNG export
- Match reports are off until chosen in Setup: the local Claude Code CLI
  (`claude -p`, no key needed) or an Anthropic API key
- Driving distances: postcodes.io + the OSRM public router
