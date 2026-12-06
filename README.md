# Playwright Stage

Record a web app demo as named stages, preview it, and export a folder that plays it with
plain Playwright while you talk.

One window. Your site is the stage, in the middle. Two glass panels float over it:

- **Left: stages**, like slides. Use the site as you would in the demo; press **Insert**
  whenever the screen is worth talking about, type a name, press Enter.
- **Right: options**, in tabs (Look, Pace, Run, Demo), and **Export demo**.

## Start it

You need [Node.js](https://nodejs.org) 20 or newer. In PowerShell, in this folder:

```powershell
npm install
npm start
```

It opens in Chrome if you have it, otherwise Edge, so on Windows there is nothing more to
download. To open your app straight away: `npm start -- https://your-app.example`.

If PowerShell says that running scripts is disabled, type `npm.cmd` in place of `npm`.
On a Mac or Linux the two commands are the same, in Terminal.

To start it like any other app, run `npm run app:install` once. It adds Playwright Stage to
the Start menu (Windows), the applications menu (Linux) or `~/Applications` (Mac);
`npm run app:remove` takes it away again.

## Use it

1. **Open your app.** Type its address in the Demo tab and press Enter. Recording starts.
2. **Do the demo by hand.** Clicks, typing and shortcuts are noted under "Not yet a stage".
3. **Press Insert at each talking point** and name it. The steps so far become a stage, with
   a picture of the screen on its card. (No Insert key: Alt + S, or the Add stage button.)
4. **Press Play.** The demo runs on the stage from the start, with every feature you have
   switched on, and waits at each stage for Right Arrow. A step that could not find its
   target gets a red dot.
5. **Press Export demo.** A folder appears under `Playwright Stage` in your home folder.

On a stage card: Rename, Join (take out the pause, keep the steps) and Remove. The small
bar at the top right of either panel hides both; the green dot brings them back.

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
- **Passwords are never saved.** What you type into a password field is kept in memory for
  previews only. The export reads it from `DEMO_PASSWORD` when it runs.
- **Things are found by their words** (the button named "Add", the field labelled "Email"),
  and by position only when there are no words. If the wording or the data changes, record
  that part again or change the line in `demo.spec.ts`.
- **Choosing a file** happens in a window of the computer's own, so it is recorded as a
  handover: the demo waits while you choose, then you press Right Arrow.
- **Not recorded:** dragging, hovering, and what happens inside a page shown within the
  page (a frame). Add those lines by hand, or with `npx playwright codegen`.
- **Pop-up windows** the site opens are not part of the recording.

## How it is made

One dependency, pinned: Playwright. No framework, no fonts or libraries fetched, and
`.npmrc` stops packages running their own scripts on install.

| File | What it does |
|---|---|
| `src/kit.mjs` | Every feature as one small function. The preview runs them; export copies the chosen ones into `demo-helper.ts`, comments and all |
| `src/steps.mjs` | A recorded step, as a label, as a line of code and as an action |
| `src/record-page.mjs` | Runs in the page; watches what you do and names each target |
| `src/panels-page.mjs` | Runs in the page; draws the two panels, each in a frame of its own |
| `src/stage.mjs` | The app: the window, the recording, the preview |
| `src/export.mjs` | Writes the exported folder |

The panels are drawn inside the page you are recording, so that any site can be the stage.
What they send to the app is checked, and can only change the recording and its options:
no message can name a file or a command, and exports go to one fixed folder.

`npm test` runs the tests. The app tests need a browser: `STAGE_BROWSER=chrome npm test`,
or in PowerShell `$env:STAGE_BROWSER = 'msedge'; npm test`.
