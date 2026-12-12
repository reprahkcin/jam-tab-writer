# Jam Tab Writer

A no-frills, single-page web app for writing **chords-over-lyrics** song sheets.
Paste in your verses, drop chords into brackets, and see them positioned above
the lyrics in real time. No accounts, no server, no build step.

**Live:** https://reprahkcin.github.io/jam-tab-writer/

## Running it

Open the hosted version above, or open `index.html` locally in any browser
(double-click it, or drag it into a tab).

The hosted site is served over HTTPS, so **folder mode also works there** — no
local server needed. (Editing `file://` locally still can't use folder mode; run
`./serve.sh` for that.)

Everything runs locally in the page. Your songs are saved automatically in the
browser (localStorage), and you can also export/import them as files.

## Opening the app: the welcome screen, the example song and the tour

Each time the app opens it shows a **welcome screen**: what the app does in
three lines, and the three ways in — **Take the tour**, **Open the example
song**, or **Continue** to where you left off (so do Esc and a click outside
it). Its tick box, *Don't show this when the app opens*, turns it off for this
browser; **Help** has the same switch to bring it back.

A new browser also opens on an **example song**, *Brackets and Bars* — an original
song whose lyrics explain the writing syntax as you read them. It fills every
chart from the first second: sections for the form, eight chords of different
kinds (a slash chord, a sus, an add9, a 7th) for every instrument's diagrams,
the key and tempo cards, two strumming patterns and an intro riff. The example
is yours to change or delete, and it never comes back uninvited once a browser
has been offered it. A browser that
already has songs, or folders waiting to reconnect, isn't given one.

**Help** (the **?** button, or press **?**) holds two ways in and the
welcome-screen switch, above the keyboard shortcuts:

- **Take the tour** — about thirty steps through the whole app on the example
  song: the library, the song strip, the editor and its tools, parts, the chart,
  sharing and printing, every reference panel, and the tools and modes in the
  header. Each step brings its pane on screen first — the Split view, the
  right-hand tab, or on a phone the bottom tab — and at the end everything goes
  back: the song you had open, the view, the tabs. An example the tour opened
  just for itself is removed again unless you changed it. Arrow keys step
  through; **Esc** leaves at any point.
- **Open the example song** — opens the copy in your list, or a fresh one. With
  a folder open it arrives as an unsaved draft, so nothing is written to disk
  unless you press **Save**.

The tour is drawn by [driver.js](https://driver.js.org) 1.8.0 (MIT), vendored in
`vendor/driver/` so it needs no network.

For **folder mode** (editing `.cho` files on disk, below) run it over localhost
instead, since the browser only allows file access from `http://`/`https://`:

```
./serve.sh            # serves on http://localhost:8137
```

then open that URL in Chrome or Edge.

## The layout

Controls live with the thing they act on, so the top row is short:

| Where | Controls |
| --- | --- |
| Header | **Metronome**, **Tuner**, **Record** (the button lights while its panel is open; Record turns red while a take is rolling), then **Learn**, **Perform** (filled — the one you hit mid-song) and **?** — Help: the tour, the example song and the keyboard shortcuts |
| Songs sidebar | **New** and **Import** in its head — the two ways to add a song — and under them one **source picker** saying where the songs live: *Saved in this browser*, or your **Collection** and open folders. Pick an option to set up a Collection or open a folder; in folder mode **Reopen** appears when saved folders are waiting on a permission click. **Setlists** sits beside the search box, above the list it draws from |
| Song strip | Row 1: title, artist, the save breadcrumb (folder mode) and the **View** switch. Row 2: three cards — **Key** (shapes · transpose · capo, what it sounds in, and **Apply to text**), **Tempo** (with the song's **time signature** and **Count in**), **Tuning** |
| Editor head | **Dictate**, **Words**, **Page break**, then the chart-wide cleanup — **Reprocess**, **Clear chords** — quiet at the far end |
| Chart pane head | Three tabs — **Chart**, **Notes** and **Reference** — then **Numbers**, then the ways a chart leaves the room: **Share**, **Export**, **Print ▾**. In the Preview view, where both columns show, the tabs are **Chart** (chart and reference together) and **Notes**, with a **Reference** tick box that puts the reference column away. On a phone the Chart tab carries a **Chart / Notes** switch |

Two dividers are draggable: the strip between the song list and the workspace
sets the list's width, and the gap between the editor and the chart in Split view
sets their share of the width. Double-click either to reset. Both are remembered.

Below about 1200px wide the header labels drop away and the row becomes icons
(hover for the name). On a phone the app is five places shown one at a time from
a **bottom tab bar** — **Songs · Edit · Chart · Charts · Tools** — with **Perform**
floating above it on the chart tabs and the song strip folded to one tappable
line.

## Folder mode — edit folders of charts on disk

The app starts in **browser mode** (songs in localStorage), so you can jot
something down instantly. When you're ready to keep charts as real files, you
**establish a collection** and the app switches to editing files on disk — good
for repos of songs you track in git. You can keep **several folders open at
once**; each open folder is a *library*.

- Pick **Open a folder of .cho files…** from the sidebar's source picker and
  choose a directory (Chrome/Edge only). The first time,
  your existing browser songs are **copied into that folder** as `.cho` files
  and the app switches to file-backed mode (your browser copy is kept as a
  backup). The folder is scanned recursively for `.cho` files.
- Pick **Add a folder…** from the source picker to open **additional** folders. The sidebar groups songs
  under a collapsible header per folder, each with **↻ reload from disk** and
  **× close** controls.
- Edits **save straight back to the file** (auto-saved, debounced; or press
  **Cmd/Ctrl+S**, or the **Save** button). Then commit in that repo as usual.
- Folders are remembered. Next session the app reconnects the ones it still has
  permission for; any that need a fresh grant appear behind a single
  **Reopen** button in the sidebar (browsers can't silently re-grant folder access
  on a cold start). Closing the **last** folder returns you to browser songs.
- **+ New** and **Import** land in the **active** folder, shown as
  `+ New → <folder>` at the top of the sidebar and marked with a dot on its
  header. Selecting a song makes its folder active; to target a different
  folder (including an **empty** one you just made in Finder), **click that
  folder's name** in the sidebar. The caret (▸/▾) collapses the group.
- Deleting is disabled in folder mode — manage files in your repo / file
  manager, then hit **↻** on the folder to resync.

The on-disk format is the same `.cho` used by Import/Export: a `{title}` /
`{artist}` / `{key}` / `{capo}` / `{transpose}` directive block, then the body
with inline `[chord]` tags. Round-trips losslessly.

### Where charts live: systems, colours & the breadcrumb

Charts can live in three places, and each is **colour-coded** so they never look
like they belong together:

- ⚪ **Browser** — localStorage, the neutral default.
- 🟢 **Collection** — your managed home folder (always green, with a ring).
- 🔵 **External folders** — ad-hoc folders you open for a task (each a distinct
  colour from a palette).

A **breadcrumb under the song title** always shows where the current chart is
saved: the system's colour, the folder path (subfolders included), the file
name, and a live state (`Saving…` / `Saved ✓` / `Draft` / `Save failed`).

### The Collection

Click **Collection** to set up a managed home folder. **Important:** the folder
you pick in the dialog is the **parent** — a folder named
`GuitarTabWriterCollection` is created *inside* it to hold your charts. So pick a
location like *Documents*, not an existing collection folder. (The picker opens
in Documents by default.) It reconnects each session like any other folder.

### Subfolders & where new charts go

- Each folder shows as a **collapsible tree**: subfolders nest (with counts) and
  even **empty** subfolders appear so you can aim at them.
- **New charts go to a target** you control, shown as `+ New → Folder / sub` and
  highlighted in the tree. Click any folder or subfolder name to change it;
  selecting a chart points the target at that chart's folder. **+ New**,
  **Import**, and **PDF drop** all create files there.
- The **+** on any folder row creates a **subfolder on disk** inside it.
- **Hover** any chart or folder to see its path *within the collection* (e.g.
  `Collection/verses/hard-sun.cho`). The **◎** button on a folder **shows its
  location on disk** — browsers can't open Finder or reveal the absolute path, so
  this re-opens the system folder dialog focused on that folder (its full path is
  visible there; close the dialog when done).
- If a remembered folder has been moved or deleted, it's dropped from the sidebar
  on the next launch (with a brief note) instead of erroring.
- **+ New** asks for a **file name** — that names the `.cho` file only. The
  song's **title** and **artist** are set separately inside the editor and can
  differ from the file name.

## Shared library — a private cloud library for a small group

Besides browser and folder storage there is a third place songs can live: one
**shared library** in Firebase (Firestore) that a short list of invited people
sign in to with Google. Everyone on the list sees and edits the same songs and
setlists, synced live between devices, and it keeps working offline (edits sync
when the connection returns). **Takes** recorded on a shared song are uploaded
too: each one is kept on the recording device first, then uploaded in the
background (or once the connection returns), and the Record panel lists
everyone's takes for the open song. Deleting a shared take deletes it for
everyone. Unfiled takes stay on the device until they're filed under a song.

It's kept out of sight for everyone else. Firebase is only downloaded once
someone opens the shared library, and the source picker only offers **Open the
shared library…** in a browser that has visited the site once with `?cloud` on
the end of the address (https://reprahkcin.github.io/jam-tab-writer/?cloud).
The option being hidden isn't what keeps the songs private: the Firestore rules
are. They let in only the email addresses on the list.

- **Opening it** signs you in with Google and offers to copy the songs you have
  open now (this browser's, or your open folders') into the library. The
  browser then stays on the shared library across reloads.
- **Leaving** — the source picker's **Back to this browser's songs** (or
  **Sign out**) — returns to whatever this browser had before. Nothing local is
  touched while you're in the shared library.
- **Folders.** Songs in the shared library sit in folders, drawn as a tree
  like folder mode: songs copied in from your folders keep their place (the
  folder's name, then any subfolders) and their filename's order, so albums
  stay in track order. Click a folder's name to make it where **+ New** and
  **Import** put songs; **+ Folder** (by the "+ New →" line) starts a top-level
  folder and a folder's **+** one inside it; **✎** renames a folder and
  everything in it; **×** deletes an empty one. Move a song by dragging it onto
  a folder, or with its **↪** button (the way on a phone). Songs in no folder
  are listed under **Ungrouped**. Everyone sees the same folders.
- **Copying in again** checks what's already there: a song with the same title
  and lyrics isn't added twice, and if it has no folder yet it's given the one
  it came from — so opening the shared library again from your folders sorts
  an earlier copy without duplicating anything.
- **Updating charts from your folders**: a song whose title is already in the
  same folder of the library but whose chart has changed (lyrics, chords,
  capo, key, riffs…) is an *update*: the library's copy takes your file's chart
  and keeps everything else — its id, so its takes and album-checklist ticks
  stay with it, and its folder and place. To push edited charts up, leave the
  shared library (**Back to this browser's songs**), open the folder, then
  open the shared library again.
- **Album recordings come along.** For a chart at
  `<album>/charts/<Album>/NN-song.cho`, the mix at
  `<album>/audio/full/NN-song.mp3` is offered as a shared take on that song
  (open the folder that holds the album, not just its charts, so the app can
  reach the audio). Opening a folder higher up than before is fine: a song
  whose folder path ends in one the library already has (`…/charts/Go Heart
  Yourself` and `Go Heart Yourself`) is matched in that folder. Each song gets at most one: a recording already uploaded is
  never offered again, and one that failed is offered next time. Needs Cloud
  Storage, as all shared takes do.
- **A preview comes first.** Before anything is written, a dialog lists every
  changed chart (click one to see its line-by-line diff, the library's version
  against your file's), every new song, every album recording to upload (with
  its size), and any songs to be sorted into folders.
  Untick anything to leave it alone. A chart someone else saved last is
  flagged, since updating it replaces their version. **Cancel** writes nothing
  and stays where you are.
- **Two people on one song**: an edit from someone else replaces the open copy
  unless you've changed it more recently, in which case your next save wins.
- **Saving back down to a folder**: the source picker's **Save “<folder>” to
  a folder…** (the folder **+ New** points at) or **Save the whole library to a
  folder…** writes the library's charts as `.cho` files into a folder you pick
  (Chrome/Edge), so a repo can hold what the band has been editing. Each song
  goes under its library folder's full path, named after the file it was first
  copied in from, or after its title if it never came from one. A library folder
  whose path passes through a folder of the picked folder's name starts below
  it, so picking the repo a folder was copied in from writes back into that
  repo rather than into a second copy nested inside. A preview lists every file
  that would change (with its diff) and every new file; untick anything to leave
  it. Ungrouped songs start unticked, since they'd land loose in the folder.
  Files the library doesn't have are left alone, and nothing is deleted. Opening
  that folder and then the shared library again finds every song where it left,
  so the round trip adds nothing. When the album's folder is part of the save, its
  Details (Direction, Constraints, Notes) go with it as `album-notes.md` in that
  folder; copying the folder back in reads only `.cho` files, so the notes never
  come back as a song. Takes and the checklist stay in the library.

### The band: invite link, tour and album board

The shared library is set up for a band writing an album together. Its details
live in the library at `shared/library/meta/band`:
`{ album: 'Greatest Hits Album', people: { 'email': 'Name', … } }`.

- **Invite link**: https://reprahkcin.github.io/jam-tab-writer/?join opens a
  one-screen invitation with a **Sign in with Google** button, then the band
  tour. (`?cloud` still just reveals the option in the source picker.)
- **Secret switch**: no link needed. Five quick taps on the **Jam Tab Writer**
  title open the same sign-in screen as the invite ("Backstage pass
  unlocked") and reveal the option in the source picker. It only shows the
  door; the member list still decides who gets in.
- **Band tour**: on someone's first visit to the library, in place of the
  general welcome screen. It greets them by name, shows the album folder, opens
  the album song whose notes mention them (and quotes that line), then covers
  writing, recording a take, the board and Perform. Once per person per
  browser; **Help → Take the band tour** runs it again.
- **Album first**: the album's folder leads the sidebar, and a first visit opens
  its first song with the other folders folded away.
- **Album details**: the album panel's **Details** tab holds three boxes the
  whole band edits: **Direction** (what the album is), **Constraints** (the
  rules it holds to) and **Notes**. Each saves as you type and shows who last
  changed it; each is its own document (`shared/library/meta/album-direction`,
  `-constraints`, `-notes`), so two people in different boxes never clash.
- **Album board**: the **Album** button on the album folder lists the album's
  songs, each with a **checklist** anyone in the band ticks by hand (by
  default: Lyrics drafted, Lyrics final, Chords & structure, Demo recorded,
  Solos and features recorded), its count of boxes ticked, who changed the song
  last and when, and the most recent changes across the library. Hover a box
  to see who ticked it. The items are the album's own list, renamed, added or
  removed under **Checklist** in the Details tab
  (`shared/library/meta/album-checklist`). Ticks are stored one document per
  song (`shared/library/checks/{songId}`), one field per box, so ticks never
  collide with each other or with lyric edits. Click a song's title to open it.
- **Changed since you looked**: a dot marks songs (and their folders) that
  someone else saved after you last opened them. A first visit starts that
  clock, so the whole back catalog isn't news.

### Setting it up (once)

1. Create a project at https://console.firebase.google.com. Songs fit the free
   Spark plan; shared takes need Cloud Storage, which needs the Blaze
   (pay-as-you-go) plan — a handful of people stays inside its free allowance.
2. **Authentication → Sign-in method**: enable **Google**. Under **Settings →
   Authorized domains** add `reprahkcin.github.io` (localhost is there already).
3. **Firestore Database → Create database** (production mode).
4. **Project settings → Your apps → Web app**: register one and paste its
   `apiKey`, `authDomain`, `projectId` and `appId` into `cloud-config.js`
   (bump `?v=` on its import in `cloud.js` when it changes).
5. **Storage → Get started** (a US region, for the free allowance), then deploy
   both rule sets: `npx firebase-tools login`, then
   `npx firebase-tools deploy --only firestore:rules,storage --project <project-id>`
   — or paste `firestore.rules` and `storage.rules` into each product's Rules
   tab. The Storage rules read the member list across services; allow that
   when the console asks.
6. In **Firestore → Data**, create the document `config/members` with one
   field, `emails` (an array of lowercase strings), listing who may sign in.
   Add or remove people there at any time.

Data layout: `shared/library/songs/{id}` (each song as JSON in `data`, plus
`title`, `updated`, `updatedBy`), `shared/library/meta/setlists`, `shared/library/meta/groups` (every folder
path, so empty folders stay), and
`shared/library/takes/{id}` (a take's details) with its audio in Storage at
`library/takes/{id}.{ext}`.

## Convert a PDF chart

Drag a chords-over-lyrics PDF anywhere onto the window (or pick it via
**Import**) and it's converted to an editable draft — chords lifted into inline
`[chord]` tags over the lyrics, sections turned into `{labels}`, title/artist/key
scraped from the header. It opens in the editor unsaved so you can review and
fix the odd chord before keeping it (in folder mode, hit **Save** to write it
into the active folder).

- PDFs that carry a real text layer convert instantly.
- Image-only PDFs (e.g. Ultimate Guitar's exported charts) are read with OCR.
  The first such conversion downloads the OCR engine (~6 MB, from a CDN) and then
  caches it; conversion needs an internet connection that first time. Keep the
  tab visible while it works.
- Pure tablature (ASCII fret numbers, not chords-over-lyrics) can't be
  meaningfully converted. Treat all output as a **draft** to skim, not a
  finished chart — it's the same engine as the `tools/` batch converter.

## Writing syntax

- **Chords** go in square brackets, placed right before the syllable they land on:

  ```
  [G]When the night has [Em]come
  ```

  renders as:

  ```
  G                Em
  When the night has come
  ```

- **Section labels** use curly braces (or a lone bracketed word):

  ```
  {Verse 1}
  {Chorus}
  [Bridge]
  ```

- **Blank lines** are preserved as spacing.
- A line with only chords and no lyrics renders as an instrumental/chord line.
- **Chord palette**: every chord already used in the chart appears as a chip
  above the editor — click one to insert that `[chord]` at the cursor. New
  chords join the palette as you introduce them.
- **Keyboard chord placement** (no mouse trip to the palette):
  - **Alt/Option + 1–9** drops the corresponding palette chord at the caret. The
    chip shows its number (the first nine chords in the song).
  - **Type `[`** (or **Cmd/Ctrl + K**) to open a type-ahead popup at the caret
    over your song's chords plus common ones. Keep typing to filter, **↑/↓** to
    pick, **Enter/Tab** to insert (the `]` is added for you), **Esc** to cancel.
    Typing a chord that isn't listed works too — it's inserted as you typed it.

  Position the caret with the arrow keys and you can chord an entire song without
  touching the mouse.
- **Drag a chord in the preview** to move it: grab it and slide it along the line
  and it snaps character by character, so where it sits mid-drag is exactly where
  it lands. Drop it on another line's chord row to move it up or down, or drag it
  off the preview pane and let go to call the move off. The drag edits the bracket
  in the editor text — the source stays the one truth — so Cmd/Ctrl+Z undoes a
  move like any other edit. What's on screen may be transposed or in Nashville
  numbers; the chord is still written back exactly as you typed it. A chord past
  the end of the words holds its column with spaces, which is how chords-only
  lines space themselves. Read-only in performance mode, and on a phone the
  preview wraps lines instead of aligning them, so dragging is a desktop/tablet
  gesture.
- **Section buttons**: a toolbar (Intro, Verse, Pre-Chorus, Chorus, Bridge,
  Solo, Outro) inserts a `{Section}` label at the cursor on its own line.
  **Verse** auto-increments to the next number already in the chart.
- **Reprocess**: runs the chart through the import processing *again*. Import only
  ever gets one pass at a file, so a chart that arrived with mangled syntax used
  to stay that way; this points the same steps at the chart in front of you, so
  you can fix the text by hand and run it through again as many times as it takes.
  Every step is idempotent — running it on a clean chart reports "nothing to
  reprocess" and changes nothing. It does four things:
  - **Folds plain chord lines into the lyrics.** A chart written the old way —
    chords on their own line, lyrics beneath — has each chord's position held in
    whitespace, which only a fixed-width font understands. Reprocessing reads the
    column and turns it into an inline `[chord]`, then drops the empty chord line.
    A chord sitting in the gap between two words goes to the word that follows;
    padding runs in the lyric are tidied. Alignment is taken at face value, so a
    chord landing part-way into a word stays there — that's often what was meant.
    A chord row with **no** lyrics under it (an instrumental bar) keeps its
    columns instead, because that spacing is its timing.
  - **Drops OCR junk** — the garbled echo lines a scanned PDF leaves under a
    chord row.
  - **Tidies whitespace** — trailing spaces, and runs of blank lines down to one.
  - **Lifts directives and tab blocks out of the text** — `{title:}`,
    `{artist:}`, `{capo:}`, `{key:}`, `{tempo:}`, `{time:}`, `{tuning:}` move into the song's
    own fields, and `{start_of_tab}…{end_of_tab}` blocks become riff grids. Only
    what the text actually declares is touched: a chart whose text never mentions
    `{transpose:}` keeps the transpose you set by hand.

  With a **selection**, only the text-level steps run (over whole lines) — handy
  right after pasting one verse into an otherwise-finished chart. Directives and
  tab blocks belong to the whole chart, so they're left alone in that case.
  Cmd/Ctrl+Z undoes the text changes; lifted fields stay lifted. It shares its
  chord grammar with the PDF converter, so a chart that came out plain gets
  exactly the logic a PDF drop uses.
- **Clear chords**: the **Clear chords** button (editor header) strips every
  `[chord]` from the chart at once — handy for a complete re-harmonisation. It
  keeps lyrics, section labels, and `{page}` markers, and can be undone with
  Cmd/Ctrl+Z.
- **Page breaks** use `{page}` on its own line (or click **Insert page break**).
  On screen it shows as a labelled dashed divider; when you print, the page
  breaks there. `{pagebreak}` and `{newpage}` also work.

### Notes

A song's notes (the outline, decisions, reminders) are separate from its chart.
They live on the **Notes** tab beside the chart, in one box you read and type
in; the tab shows a dot when a song has any. Notes never push the chart down
the page.

- **Stored** as their own `notes` field on the song, beside `body` (the chords
  and lyrics). A song that has never had notes has no `notes` field.
- **In a `.cho` file** they sit in a block after the header lines:
  `{start_of_notes}` … `{end_of_notes}`. Export, folder mode and **Save to a
  folder** all write it, and reading it back gives the same notes exactly.
- **Older songs and files** kept notes as a `{Notes}` section at the top of the
  chart. That form is still read: the section is lifted onto the Notes tab when
  the song is opened. Nothing is rewritten until you edit that song; in the
  shared library its stored copy stays as it was until then. If a song has both
  forms, the same text is kept once and different text is kept in full, one
  under the other.
- A `{Notes}` section **further down** a chart is part of the chart (a reminder
  mid-song) and stays there, shown as plain wrapped text.
- Notes stay in the app: a **Share** link, the **performance view** and paper
  carry the chart alone. To print them, tick **Include notes** in the Print
  menu; they get a sheet of their own ahead of the chart.
- **Dictate** types into the notes box when the cursor is in it.

## Recording takes

Press **R** — anywhere, performance mode included — to start and stop a take.
A red timer sits on screen the whole time it's rolling, so you can't be
recording without knowing it. The point is that catching an idea never costs you
more than one keystroke.

- **Your interface** — open **Record** and pick your input (a Focusrite or any
  other interface shows up by name once you've allowed microphone access once).
  The choice is remembered. Echo cancellation, noise suppression and auto-gain
  are all **off**: they're built for voices and would wreck an instrument.
  If the interface is unplugged, recording falls back to the default input
  rather than losing the take.
- **Format** — **WAV** (16-bit, drops straight into a DAW, ~10 MB/min stereo) or
  **Opus** (~1 MB/min, for reference listening). Set it per session.
- **Where takes go** — onto whichever song is open. With no song open they land
  in an **Unfiled** bin, and **File** moves one onto the current song later.
  Recording never stops to ask.
- **In folder mode** the take is also written **next to the chart on disk**, so
  it's a real file in the folder you already sync or commit — no export step.
- Each take has inline playback, a download, and delete.

### Uploading demos, works in progress and stems

Audio made somewhere else goes onto a song too. In **Record**, under Takes,
pick what the files are — **Demo**, **Work in progress**, **Stem** or
**Take** — and hit **Upload audio…**; pick as many files as you like (MP3, WAV,
M4A, AIFF, FLAC, Ogg…). They're filed under the open song exactly like a
recorded take: kept in this browser, written into the `takes/` folder beside the
chart in folder mode (named after the song, and never over a file already
there), and shared with the band in the shared library (500 MB a file at most).

The song's audio is listed by kind — Album mix, Demos, Works in progress,
Stems, Takes — and each file has a picker to refile it; in the shared library
that refiles it for everyone. Recordings copied in from an album's
`audio/full/` count as the album mix.

## Dictating lyrics

Press **D** (or hit **Dictate** above the editor) and speak; words land at the
cursor, one spoken line per pause. **Esc** stops. Words still being decided show
in a strip above the editor until the engine commits them.

- **Runs entirely on your machine.** Recognition is pinned to on-device
  processing, so audio never leaves the computer and it works with no internet.
  The first use offers a one-time voice-model install; the button only appears
  where the local model can run, and there is no cloud fallback.
- **Spoken structure** — say **"new verse"**, **"chorus"**, **"bridge"**,
  **"pre-chorus"**, **"intro"**, **"outro"**, **"solo"** or **"refrain"** to drop
  a section label; verses number themselves off what's already written. Say
  **"new line"** or **"blank line"** to break. Only a whole utterance counts as a
  command, so the lyric *"the chorus of angels sang"* stays a lyric.
- **It knows your song** — the title, artist and capitalised words already in the
  chart are fed to the recognizer as hints, so names and coinages come out right.
- **Cmd/Ctrl+Z** steps back through dictated text like anything you typed.
- Note the speech API offers **no input selection** — unlike Record, it always
  uses your *system default* input, so set that to the mic you're speaking into.

## Synonyms and rhymes

Right-click a word, or put the cursor on it (or select a few) and press
**Alt/⌥+W** or hit **Words** above the editor. **Shift+right-click** still
brings up the system menu (with the Mac's own Look Up). A small popup opens under the word with three
lists: **Similar** words, **Rhymes** and **Near rhymes**. **←/→** switches list,
**↑/↓** picks, **Enter** swaps the word in and **Esc** closes.

- **Syllables for the meter** — every word shows its syllable count, and the
  ones that match the word you're replacing are in bold.
- **Chords stay put** — `[G]Hel[D]lo` looks up *Hello*; swapping in another
  word keeps each chord on its letter (or the new word's last), and the chords
  after it slide along. Capitals follow the original (*Fire* → *Flame*).
- **Cmd/Ctrl+Z** undoes a swap.
- **Online, then cached** — words come from [Datamuse](https://www.datamuse.com/api/),
  a free service; only the word you look up is sent. The last 300 answers are
  kept in this browser, so a word you've looked up before works offline.

## Metronome & tuner

Two utilities open as small floating panels from the toolbar's icon trio (their
button lights up while the panel is open):

- **Metronome** — set the tempo (BPM stepper + slider, or **Tap** the beat),
  pick the beats per measure (2/3/4/6, with an accented downbeat), and **Start**.
  A row of dots pulses on the beat. Uses the Web Audio clock for steady timing.
  Opening a song sets the drum grid to one bar of that song's time signature,
  with the click on each beat (on each group of three in 6/8, 9/8 and 12/8).

## Time signatures

Each song has a **time signature** in its Tempo card — 4/4 unless you pick
another (2/4, 3/4, 5/4, 6/8, 7/8, 9/8, 12/8). It sets:

- **Count in** — one bar of the meter: three clicks for 3/4, six eighths for
  6/8 (accenting 1 and 4).
- **The metronome** — one bar in the drum grid and the click on the beat.
- **New strum patterns** — start one bar long (3 beats for 3/4, "1 & 2 & 3 &"
  for 6/8).
- **The chart** — anything but 4/4 shows above the chart and on the printout
  ("In 3/4"), next to an alternate tuning if there is one.

Tempo is always in quarter notes, like the metronome, so a 6/8 count in clicks
its eighths twice as fast as the BPM. The meter saves in the `.cho` file as
`{time: 3/4}` (the ChordPro directive), so it travels with the chart.
- **Tuner** — pick a tuning, click **Start**, allow microphone access, then play
  one string. Readings are measured against the strings of the chosen tuning
  rather than the nearest chromatic note, so half a semitone flat on the low E
  reads as *"tighten the 6th"*, not *"that's a nicely tuned D#"*.
  - **Tunings**, grouped by instrument in the picker — everything in the jam
    tunes here, and your choice is remembered:
    - *Guitar* — Standard, Drop D, DADGAD, James Taylor (sweetened)
    - *Bass* — Standard (EADG), 5-string (BEADG), Drop D (DADG)
    - *Mandolin* — Standard (GDAE), Cross G (GDGD)
    - *Ukulele* — Standard C (gCEA, re-entrant), Low G (GCEA), Baritone (DGBE)
    - *Lap steel* — C6, A6, Open G (Dobro, GBDGBD), Open G low bass (DGDGBD),
      Open D, Open E, E7, E13 — the same list the lap steel's charts offer
  - **String row** — each chip shows a string over the pitch it's aiming at in
    Hz, in string order: the thickest string first, which is the 6th on a guitar
    and the 4th on a bass, mandolin or ukulele. (On a re-entrant ukulele that
    thickest-first order puts the high *g* at the left, where the 4th string
    belongs.) The one you're playing lights up; it earns a **✓** once you've
    brought it in tune, so you can see at a glance which strings are still to do.
    **Click a chip** to lock the tuner to that string (click again to unlock);
    a line under the row says which state the lock is in.
  - **Locking is what rescues a badly flat string**, and it matters most on the
    close-spaced instruments. Left to pick the nearest string itself, the tuner
    can only be right within half the gap between neighbours — 250¢ on a guitar,
    but just 100¢ on a re-entrant ukulele, whose *g* and A are a whole tone
    apart. A *g* sitting 300¢ flat **is** the E string's pitch, and no tuner can
    tell those apart by ear. Lock the string and the tuner takes your word for
    it: it reads against that string however far out you are, up to a fifth,
    past which you really are on a different string and it says so. While you're
    more than half a semitone off, the readout also names the note you're
    currently on — *"339.3 Hz (F4) → 392.00 Hz"* — so a big number becomes a
    landmark you can watch climb, and a mis-plucked string names itself.
  - **Low strings** are read the way they actually sound. A bass fundamental is
    slower than a guitar's and often weaker than the harmonics above it — a
    laptop mic barely reproduces 41 Hz at all — so bass tunings listen over a
    four-times-longer window, and every reading is also checked against each
    target's 2nd, 3rd and 4th harmonic. An octave-up reading of an in-tune low E
    reads as *an in-tune low E*, not as a badly sharp D.
  - **Meter** — a fixed scale spanning a full semitone either way (±100 cents),
    labelled at −100/−50/0/+50/+100 so you can read the remaining distance off
    it rather than watching the needle peg. Past a semitone it pegs anyway and an
    arrow points the way. The green band *is* the in-tune window (±5 cents), so
    the needle sitting in the green and the words underneath can never disagree.
    Flat is to the left (tighten), sharp to the right (loosen).
  - **What to do** — under the meter, in words: *"Tighten a touch — 8¢ flat"*,
    *"Loosen a lot — 47¢ sharp"*, *"In tune — hold it"*.
  - Readings are median-smoothed over several frames, so the number settles
    instead of flickering. Needs the HTTPS site or localhost for mic access.

## The theory panel

Above the instrument charts, a **Theory** panel gives the key context for the
chart you have open — toggled with the **Theory** checkbox in the Preview header,
alongside Chords and Scales:

- **Key**, with its signature and relative minor. Detected from the first chord;
  the picker overrides it when the song starts somewhere other than home.
- **Chords in the key** — all seven with their Roman numerals, and the ones this
  song actually uses picked out, so the shape of the progression is visible at a
  glance.
- **Borrowed** — any chord of yours from outside the key, with a note on hover
  saying what the key would have given you instead.
- **Notes** — the seven notes of the key, properly spelled.
- **Chromatic** — all twelve semitones from the tonic with their interval
  shorthand (R, b2, 2, b3 …), the seven in the key picked out from the five that
  aren't. This is the ruler every chord, scale and interval in the song is
  measured against.

It describes the chords **as written** — the shapes under your fingers — and when
a capo is on it says what that sounds like, matching how the chord diagrams
behave. Notes are spelled to agree with their interval name, so the slot labelled
`b5` reads `Db` and never `C#`; in a flat key that honesty produces the correct
but unusual `Cb`, and hovering names the everyday equivalent.

The panel is built from the same engine as the Learn charts (`Learn.theory`), so
the two can never describe a key differently. It prints with the chart, with the
picker replaced by the facts written out.

## Learn — music theory charts

**Learn** (toolbar) opens a full-screen set of theory charts. Every diagram in it
is drawn by the same engine as the chord panels — `chordIntervals`, `triadShape`,
the fretboard and keyboard renderers — so the charts can't drift out of step with
what the app shows you while you play, and improving the engine improves the
teaching. Esc closes it; **Print** gives you the open topic as a clean
black-on-white sheet for the music stand.

Five topics:

- **Chords** — the interval ruler every chord name is shorthand for, the triads
  (major, minor, sus4, sus2, dim, aug) and sevenths (maj7, 7, m7, 6) as formulas
  with keyboard diagrams, and how to read a chord name part by part, including
  what the slash means.
- **Keys** — the circle of fifths, key signatures, relative major/minor, and the
  seven chords a major key gives you with their Roman numerals and what each one
  is for.
- **Inversions** — root position vs 1st and 2nd inversion on the keyboard, why a
  slash chord *is* an inversion, the same triad on adjacent string sets up the
  neck, and a worked voice-leading example showing the bass step down instead of
  leap.
- **Rhythm** — note values with drawn glyphs, dots and triplets, what the two
  numbers in a time signature mean, counting the subdivisions out loud, and four
  strumming patterns as down/up grids.
- **Words** — a glossary of the vocabulary that gets used around you as though
  everyone already knows it, in plain language: bars (and why "measure" is the
  same thing), beats, downbeats and offbeats, modes, phrases, riffs versus licks,
  verses and vamps and turnarounds, hammer-ons, voicings, tone. Grouped by area —
  time, pitch and harmony, shape of a song, playing it — with a **Find a word**
  box that searches definitions as well as headings. Where the app itself does
  the thing a word names, the entry says where to find it; where another topic
  shows it properly, the entry links straight there.

### The "In this song" lens

With the lens on (and a chart open that has chords), every topic is worked in
**your song's key** instead of a neutral C, and each one gains a section about the
chart in front of you: your chords taken apart into their notes, where each sits
in the key as a Roman numeral, which ones are borrowed from outside it, whether
you're already playing the relative minor, and the voicings available for what
you've written. Turn the lens off and the same charts read as plain theory.

Chords are matched to the key by the notes in them rather than by spelling, so a
shape the app writes as `A#` still reads as the `I` of B flat, and a `G7` still
reads as the `V`. The lens disables itself when nothing with chords is open,
rather than guessing.

## Performance mode

Click **Perform** (top bar) for a full-screen stage view of the current song:

- **Auto-fit** (on by default) — **Fit** lights up and every song sizes itself to
  exactly one screen at the largest text that will fit, picking both the column
  count and the font. It re-fits on each song change, when a panel is toggled,
  and when the window resizes, so pedalling through a set never means stopping to
  work the ± steppers. A song too long to fit even at the smallest size falls
  back to paging.
- **Newspaper columns** — the song flows across a number of columns (**Columns**
  ±). Touching **Columns** or **Size** ± turns auto-fit off so your choice sticks;
  click **Fit** to hand sizing back. With auto-fit off the font still auto-sizes
  to whatever column count you pick, so chord/lyric lines never overlap.
- **Page turning** — <kbd>→</kbd>/<kbd>PageDown</kbd>/<kbd>Space</kbd> go
  forward, <kbd>←</kbd>/<kbd>PageUp</kbd> back. Long songs page sideways one
  screenful at a time; pedalling past the end flows into the **next song in the
  folder** (and back past the start into the previous one). Set an **AirTurn**
  (or any Bluetooth page turner) to send Left/Right Arrow.
- **`{page}`** markers force a hard column break, so you control where breaks
  land.
- **Toggleable panels** — **Chords**, **Lead**, **Scale**, and **Harp** each
  show/hide independently (all off by default) so lyrics and chord changes get
  the whole screen when you want.
- **Esc** exits. Auto-fit, column count, size, and panel choices are remembered.

## Strumming patterns

Below the editor, the **Strumming** panel authors the pattern for a song. Click
**+ Add pattern**, name it, and click each slot to cycle it:

| Mark | Means |
| --- | --- |
| **↓** | downstroke |
| **↑** | upstroke |
| **×** | muted chuck — hit the strings with the fretting hand relaxed |
| *blank* | a slot the hand passes through without hitting the strings |

That last one is the point of the grid rather than a string of letters: the
strumming hand keeps moving up and down the whole bar, so a slot you *skip* is
information about the motion, not an absence. The counting row under each slot
("1 & 2 &…") is what you say out loud while playing it.

Per pattern: **8ths / 16ths** switches the subdivision (what you already wrote
keeps its place in the bar), **+ beat** and **− beat** change the length, and a
song can hold as many patterns as it needs — one for the verse, another for the
chorus.

Patterns render with the chart rather than on their own page, since you read them
while playing it, and they print with it. They save into the `.cho` file as a
`{start_of_strum: name}` block holding the counting row and the pattern row, so
the file stays legible to anyone who opens it in a text editor and round-trips
exactly:

```
{start_of_strum: Verse}
1 & 2 & 3 & 4 &
D - D U x U D U
{end_of_strum}
```

## Riffs & solos

Below the editor, the **Riffs & Solos** panel lets you author tablature. Click
**+ Add riff**, give it a name, and fill in the grid — six string rows (high e
down to low E), one column per step. Click a cell and type the fret; two-digit
frets (10, 12) just work, no dash-alignment to fight. **+ step / − step** grow or
trim the length, and you can add as many riffs as you like.

Add a **technique** after a fret to link it to the next step: **h** hammer-on,
**p** pull-off, **b** bend, **/** slide up, **\\** slide down. Type `5h` in one
cell and `7` in the next and it renders `5h7`.

Each riff renders as clean tab in the preview and — for now — **prints on its own
page**, after the chart. Riffs are saved with the song as standard ChordPro
`{start_of_tab: Label}` … `{end_of_tab}` blocks, so they round-trip through your
`.cho` files in folder mode.

## Printing

Click **Print** in the Chart pane header to open the print menu — the paper-only
options (**1 or 2 columns**, **Include notes**) and the **Print / save as PDF** action, kept behind
one button so a column setting never looks like something the preview should be
showing. Printing opens your browser's print dialog; from there you can print on
paper or "Save as PDF". Cmd/Ctrl+P does the same thing from anywhere, including
Editor-only view where the preview (and so the button) is hidden. The printout is
a clean black-on-white chord sheet with the song title and artist at the top; the
editor, sidebar, and toolbar are hidden. Chord lines stay glued to the lyric line
below them, and `{page}` markers force a new page — in two-column prints as
well, where each stretch between markers gets its own pair of columns.

Use the **1 col / 2 cols** control beside that button to lay the chart out in
**1 or 2 columns** (2 is handy for fitting a long song on one page). Chord + lyric
pairs never split across a column, and the chord diagrams stay full-width above
the columns.

Every lyric line reserves a chord row above it, so lines with and without chords
share a uniform grid and even spacing (on screen and in print).

## Features

- Live preview as you type
- **Drag chords in the preview** to place them — character-snapped, across lines
  too, and undoable (see "Writing syntax")
- **Theory panel** — the key of the open chart, the chords it gives you, what you
  borrowed, and the chromatic ruler, beside the chord and scale charts
- **Strumming patterns** — author down/up/mute/skip patterns per song; they print
  with the chart and round-trip through the `.cho` file
- **Learn** — theory charts for chords, keys, inversions and rhythm, drawn by the
  same engine as the chord panels and workable in your song's own key
- **Print / Save as PDF** with clean print styling and manual page breaks
- **Transpose** up/down by semitone (chords shift, e.g. G → A)
- **Capo** — set a capo fret; a "Capo N" banner shows the resulting sounding
  key, and the harmonica suggestions rise with the capo (see below)
- **Chord diagrams** — an auto-generated fretboard diagram for every chord used,
  each with a **voicing dropdown**: alternate barre positions (E/A/D shapes up
  the neck) and triad inversions on the top and middle string sets — handy for
  writing alternate parts
- **Rhythm & Lead sets** — two independent diagram rows plus a full-neck **scale
  map**, for sketching lead parts and solos against your rhythm voicings
- **Harmonica suggestions** — recommended harp keys for the song's sounding key
- Auto-save per song + a song list in the sidebar
- **Export** a song to a `.cho` text file, **Import** one back
- **Drop a PDF** to convert it to an editable chart (text layer or OCR) — see
  "Convert a PDF chart" above
- Slash chords (`[D/F#]`) and any suffix (`[Cadd9]`, `[Asus4]`, `[Bbm7]`) supported

## Capo, chord diagrams & harmonica

- **Capo**: type the chord *shapes* you finger, then set a capo fret. Two views
  of every chord matter, and the app shows both:
  - **Shape** (what you fret) = your chords + **transpose**. A capo does *not*
    change the shape — a G shape stays a G shape.
  - **Sounding** (what it actually sounds as) = shape + **capo**. This is what a
    capo-less bandmate plays, and what the harmonica must match.

  Example: song in G, Capo 2 → you fret a **G** shape, it sounds as **A**, use
  an **A** harp. Transpose +2 first and you fret an **A** shape that (with the
  same capo) sounds as **B**.

  A banner shows the capo, the offset, and the sounding key. Each chord diagram
  is labelled with what its shape *sounds as*. The **Chords above lyrics** toggle
  in that banner switches the sheet between **Shapes to fret** (for you) and
  **Sounding (for others)** — flip to Sounding to hand a bandmate the real
  chords. The harmonica always follows the sounding key.
- **Chord diagrams** render above the sheet (toggle with the **Chord diagrams**
  checkbox). Common open chords use their standard shapes; others fall back to
  movable barre shapes. Unusual chords show "shape n/a".
- **Voicing dropdown**: under each diagram, pick a different way to play the
  chord — the default shape, movable **E / A / D barre** forms further up the
  neck, or **triad inversions** (root / 1st / 2nd) on the top (G-B-e) and middle
  (D-G-B) string sets. Triads are compact three-note shapes, great for coming up
  with alternate parts and voice leading. Your pick per chord is remembered and
  prints with the sheet.

## Instruments — the jam

Charts are organized **by instrument**, on the right column's **Reference** tab
(the Preview view shows the chart and the reference side by side instead, and
its **Reference** tick box, beside Numbers, puts the reference away so the chart
has the whole width — remembered, and screen-only: paper is unaffected). A row
of chips at the top is your jam roster — switch each instrument on or off. Every
instrument you turn on gets its own section with **its chord diagrams and its
scale map**, all open by default so you can see the whole band at once; click any
section's heading — Theory, Harmonica, or an instrument — to fold it shut, and
again to open it. Folds are remembered and are screen-only: paper always gets
every section whole.

- **Guitar 1 / Guitar 2** — two guitar parts (your first and second guitar).
  Both show fretboard diagrams with the voicing dropdown; **Guitar 1** defaults
  to standard open shapes, **Guitar 2** to **triads up the neck**, and each
  remembers its own picks — hold an open rhythm voicing on one while the other
  builds a line from a triad inversion.
- **Ukulele** — a 4-string (gCEA) fretboard diagram per chord, voicings found
  automatically; anything unreachable shows "shape n/a".
- **Mandolin** — a 4-course (GDAE, fifths) diagram per chord, plus a mandolin
  scale map.
- **Lap steel** — pick the tuning in the panel's heading: **C6**, **A6**,
  **Open G** (Dobro *GBDGBD* or low-bass *DGDGBD*), **Open D**, **Open E**,
  **E7** or **E13**. Nothing is fretted on a lap steel, so each chord diagram is
  a **bar position** — the bar drawn across the strings at its fret (or open
  strings at the nut) — with dots on the strings to pick, crosses on the ones to
  leave alone, and each picked string's chord tone (R/3/5 …) underneath. Grips
  are straight-bar only: where a tuning can't give the whole chord that way (a
  dominant 7th in C6, a minor in an open major tuning) the best partial is shown
  and labelled with what it leaves out ("no b7"). The dropdown lists the other
  bar positions that give the chord, and your pick is remembered per tuning.
  The lap steel charts **sounding chords** — nobody capos a lap steel — so with
  a capo on, each diagram also names the guitar shape it goes with.
  Its **fret map** is the scale map drawn in that tuning with the notes sitting
  **on** the frets, where the bar goes, and a row under the fret numbers naming
  the chord a straight bar gives at every fret (C / Am up the neck in C6), with
  this song's chords picked out in bold. Its notes take the shape of the
  **position** they sit in — circle, square, diamond for the I, IV and V bars,
  the same shapes as the printed insert below — with a row of glyphs under
  the ruler showing where each position runs and a line beneath naming them.
  The printout names the tuning, and the strings are named down the map's
  left edge.
  **Triad zones** (the switch in the panel's heading, on by default) are the
  map for playing single-note triads over a progression: each chord's root,
  3rd and 5th picked one at a time on three neighbouring strings, all within
  two frets, so the bar — or its tip — barely moves. Under the fret map, on
  the same fret columns, each of this song's chords gets its **clusters**: the
  three notes joined by a line, marked in the chord's own shape and colour
  (circle, square, diamond … — shapes alone on paper, with solid, dashed and
  dotted lines). A **zone** is a stretch of a few frets where every chord of the
  song has one, so the whole progression stays in one place; brackets under the
  map show where each zone runs, and the zones are chosen for how little the
  notes move from chord to chord, in the order the song plays them. In open G
  for a C–F–C–G that gives three zones, frets 0–3, 3–7 and 7–10 (and 0–3 again
  at 12): in each, one chord is a straight bar and the other two lean off it by
  a fret or two, keeping a note in common at every change. A small **tab** per
  zone gives the frets, top string first. The heading's picker chooses the
  three strings (1–3 by default; 2–4, 3–5 and 4–6 too — in open G, 4–6 repeat
  1–3 an octave down). G and G7 share a triad; 7ths, 6ths and added tones
  drop away, and a power chord, having no 3rd, has none. A chord with no
  cluster on the chosen strings says so. A song with no chords yet gets the
  key's I, IV and V.
  **Neck insert…** (beside the tuning picker) prints a **true-size paper
  fretboard** to cut out and slide beneath the strings: pick a tuning, key and
  scale (or **All notes**, a note map of the whole neck) and every scale tone
  becomes a labelled dot sitting on its fret line under its string — root
  filled, note name and scale degree inside — with the board's position markers,
  fret numbers and straight-bar chords alongside. It opens on the panel's tuning
  and the song's key, but its picks are its own, so printing a batch doesn't
  move the song's scale. **Your neck** takes the measurements, in inches: scale
  length, board length, fret count, width at each end, and the string spread at
  each end; they're remembered, and a line underneath says where frets 12 and
  the last one should land so you can check the scale against the real board.
  The neck comes out as strips short enough for Letter paper (two for an
  18 in board), cut mid-space so no fret line lands on a join, with rulers on the
  sheet to prove the printer kept the size. Lettering reads from the playing
  position. **Print at 100% — never "fit to page".**
  **Positions** (on by default) are the lap steel's answer to CAGED. A
  guitarist learns a scale in five positions, each built round a chord shape;
  a lap steel has one chord shape — the bar — so its positions are the frets
  where a straight bar gives a chord of the key: **I, IV and V**, with the
  relative minors alongside them in a 6th tuning (in C6 for a song in G: G/Em
  at bar 7, C/Am at 12, D/Bm at 2). Every fret belongs to the nearest chord bar,
  and each position gets its own **mark shape** — circle for the tonic's
  position, square for IV, diamond for V — so the positions read on a
  black-and-white print without any colour: root still solid black, scale
  tones white. A fret midway between two bars belongs to both, and its notes
  are drawn with both shapes, one round the other. The fret-number ruler leads
  each number with its position's glyph, and the legend lists the positions
  with their chords, degrees and bar frets. In a tuning with only a major bar
  (the open tunings) a minor key's positions are its relative major's I, IV
  and V. The **All notes** map has no key, so no positions.
  **Triad zones** (on by default) put the same clusters on the insert, for the
  key's I, IV and V (i, iv and v in a minor key) on strings 1–3: each chord's
  three notes get a **ring** — solid for I, dashed for IV, dotted for V — with
  the numeral beside the top one, and a note two chords share wears both.
  Rings rather than the screen's lines, because at true scale the frets near
  the nut are over an inch apart. A chord tone the scale leaves out (the 4th
  of a major pentatonic, in the IV chord) gets a grey note. The legend keys
  the rings and gives each zone's frets as tab, with its repeats up the neck.
- **Piano** — a keyboard per chord with the chord tones highlighted (root
  orange, other tones gold) and labelled by interval degree (R/3/5/7 …), plus a
  piano scale roll.
- **Bass** — a scale map on the bass neck (EADG); no chord grid.
- **Harmonica** — its own panel (see below), toggled from the roster like the
  rest.

The lineup is **global** — one jam applies to every song. Fretted-instrument
voicings and piano inversions are remembered per chord; the scale root, scale
type, and focused chord are shared across all the instruments' scale maps.

The **scale map** is a full-neck (15-fret) fretboard: the **root** is filled
orange, other **scale tones** teal. Pick the **root** (defaults to the song's
sounding key, or override it) and the **scale** — major/minor pentatonic, blues,
major, natural minor, Dorian, or Mixolydian.

**Chord-tone highlight**: click any chord's name, or use the **Chord** dropdown
in the scale controls, to overlay that chord's notes on **every** scale map. Each
chord tone is labelled with its **interval degree**
(R, 3, 5, b7, …): tones that are in the scale get a gold ring with the label;
tones that fall *outside* the scale are drawn as hollow gold markers with the
label, so you can see the whole chord across the neck and aim for specific
targets (e.g. land on the 3 or the R). Click the same chord again to clear it.
Everything prints with the sheet.
- **Harmonica** suggests diatonic harp keys for the sounding key: 2nd position
  (cross harp — blues/folk), 1st (straight — melody), and 3rd (slant — minor).
  The song key is auto-detected from the first chord; override it with the
  dropdown. Toggle it from the instrument roster. Both diagrams and harmonica
  picks are included when you print.

## Files

- `index.html` — layout
- `styles.css` — styling (including print styles)
- `app.js` — editor, rendering, transpose/capo, storage, import/export
- `chords.js` — chord shape library, diagram SVGs, harmonica suggestions
- `cloud.js` — the shared library (Firebase), loaded only when it's opened
- `band.js` — the band's invite link, tour, album board and changed-since-you-looked dots
- `cloud-config.js` — the Firebase project's web config
- `firestore.rules`, `storage.rules`, `firebase.json` — who may use the shared library; deployed with firebase-tools
- `tour.js` — the example song, first-visit seeding, and the guided tour's steps
- `vendor/driver/` — driver.js 1.8.0 (MIT, with its licence), which draws the tour
- `tools/verify-chords.js` — `node tools/verify-chords.js` audits every chord
  shape, the lap steel engine and insert, and that each chord in the example song
  draws on every instrument
