# Playwright Stage

Record a web app demo as named stages, preview it, and export a folder that plays it with
plain Playwright while you talk.

One window. Your web app is at **centre stage**, in a browser view of its own with an
address bar, back, forward and reload. A glass panel floats on either side:

- **Left: stages**, like slides. Use the app as you would in the demo; press **Insert**
  whenever the screen is worth talking about, type a name, press Enter.
- **Right: options**, in tabs (Look, Pace, Run, Demo), and **Export demo**.

## Start it

You need [Node.js](https://nodejs.org) 20 or newer. In PowerShell, in this folder:

```powershell
npm install
npm start
```

The first start fetches Electron, the program that shows the window (about 100 MB, once).
To open your app straight away: `npm start -- https://your-app.example`.

If PowerShell says that running scripts is disabled, type `npm.cmd` in place of `npm`.
On a Mac or Linux the two commands are the same, in Terminal.

To start it like any other app, with no terminal, run `npm run app:install` once after the
first start. It adds Playwright Stage to the Start menu (Windows), the applications menu
(Linux) or `~/Applications` (Mac); `npm run app:remove` takes it away again.

## Use it

1. **Open your app.** Type its address in the bar over the stage and press Enter. Recording starts.
2. **Do the demo by hand.** Clicks, typing and shortcuts are noted under "Not yet a stage".
3. **Press Insert at each talking point** and name it. The steps so far become a stage, with
   a picture of the screen on its card. (No Insert key: Alt + S, or the Add stage button.)
4. **Press Play.** The demo runs on the stage from the start, with every feature you have
   switched on, and waits at each stage for Right Arrow. A step that could not find its
   target gets a red dot.
5. **Press Export demo.** A folder appears under `Playwright Stage` in your home folder.

On a stage card: Rename, Join (take out the pause, keep the steps) and Remove; click its
picture to see its steps. In the bar over the stage, the last two buttons open the
browser's developer tools for your app, and hide the panels to give the stage the whole window.

## Signing in

What you type into a user name or password field is **not** recorded. The step is saved as
"type `DEMO_USERNAME`" or "type `DEMO_PASSWORD`", and the value is read from the
environment each time the demo runs, in the preview and in the export alike:

```powershell
$env:DEMO_USERNAME = 'sam@example.com'
$env:DEMO_PASSWORD = 'your password'
npm start
```

If they are not set when you start the app, the preview types what you typed while
recording, which is kept in memory only and gone when the app closes. The exported demo has
no such memory: it checks both are set and says so before it starts if one is missing.
The Demo tab shows which of the two the demo reads and whether they are set.

A field counts as the user name if the page marks it so, or if it is the first field of a
form that also asks for a password.

## What is exported

| File | What it is |
|---|---|
| `demo.spec.ts` | The recording as ordinary Playwright, with `await page.pause();` at the end of each stage |
| `demo-helper.ts` | The features you chose, and nothing you switched off |
| `README.md` | How to set up, present, check and change speed, written for PowerShell |
| `playwright.config.ts`, `package.json` | What Playwright needs to run it |

In that folder: `npm install`, then `npm run demo` to present and `npm run check` to play it
instantly and unseen, to see that every step still finds its target.

## The features

Each is a switch in the right panel. The numbers start at the values the script has always used.

| Tab | Feature | What it does | Numbers |
|---|---|---|---|
| Look | Pointer | A glass arrow glides to where the mouse goes | glide 0.45 s |
| Look | Click effect | The arrow dips and a thin ring spreads from the spot | ring colour #2EAD33 |
| Look | Key badges | Shortcuts and named keys (Ctrl + K, Enter, Esc) show as key caps | stays 1400 ms |
| Pace | Slow hands | Rest on a thing before pressing it; type key by key | rest 550 ms, 90 ms a key |
| Pace | Smooth scrolling | Scroll to things off screen instead of jumping | 700 ms a screen |
| Run | Full screen | No address bar, no tabs, no banner | |
| Run | Arrow key stages | Wait at each stage for Right Arrow or Page Down | |
| Run | Fail softly | A step that cannot find its target is skipped with a small note; do it by hand, press Right Arrow, carry on | looks for 5000 ms |

Speed (Pace tab) is the pace when `DEMO_SPEED` is not set; 1 is the presenting pace.

## Good to know

- **The stage starts clean**, signed out and remembering nothing, each time the app opens
  and each time you press Play, because that is how the exported demo starts.
- **Things are found by their words** (the button named "Add", the field labelled "Email"),
  and by position only when there are no words. If the wording or the data changes, record
  that part again or change the line in `demo.spec.ts`.
- **Choosing a file** happens in a window of the computer's own, so it is recorded as a
  handover: the demo waits while you choose, then you press Right Arrow.
- **Not recorded:** dragging, hovering, and what happens inside a page shown within the
  page (a frame). Add those lines by hand, or with `npx playwright codegen`.
- **Links that open a new window** open on the stage instead.
- **The site cannot use** the camera, microphone, location or notifications on the stage.

## How it is made

Two dependencies, both pinned: Playwright, which drives the site, and Electron, which shows
the window. No framework, no fonts or libraries fetched, and `.npmrc` stops packages
running their own scripts on install (which is why Electron is fetched on first start, by
its own installer, checked against its published checksums).

| File | What it does |
|---|---|
| `src/kit.mjs` | Every feature as one small function. The preview runs them; export copies the chosen ones into `demo-helper.ts`, comments and all |
| `src/steps.mjs` | A recorded step, as a label, as a line of code and as an action |
| `src/record-page.mjs` | Runs in the page; watches what you do and names each target |
| `src/stage.mjs` | What the app knows and does: the recording, the preview, the messages from the panels |
| `electron/main.mjs` | The window: the stage view, the link to Playwright, the Insert key |
| `electron/preload.cjs` | The only bridge between the panels' page and the app: send a message, be told what to draw |
| `app/` | The panels and the browser bar: one page, one stylesheet, one script |
| `src/export.mjs` | Writes the exported folder |

The site on the stage and the app are kept apart. The site runs sandboxed in a view with
no access to the app and a memory of its own; the panels are a local page that may load
only its own files. What the panels send is checked, and can only change the recording and
its options: no message can name a file or a command, and exports go to one fixed folder.

Playwright reaches the stage through the browser's debugging port. It is open on this
computer only, on a number chosen afresh each start, and closes with the app; while the app
is open, other programs on this computer could connect to it, as with any browser run for
testing.

`npm test` runs the tests. They need a browser (`$env:STAGE_BROWSER = 'msedge'; npm test`
names one), and the test of the real window is skipped where there is no screen.
