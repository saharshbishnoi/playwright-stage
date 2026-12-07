# Playwright Stage

**[See it in pictures: saharshbishnoi.github.io/playwright-stage](https://saharshbishnoi.github.io/playwright-stage/)**

Record a web app demo as named stages, preview it, and export a folder that plays it with
plain Playwright while you talk.

One window. Your web app is at **centre stage**, in a browser view of its own with an
address bar, back, forward and reload. A glass panel floats on either side:

- **Left: stages**, like slides. Use the app as you would in the demo; press **Insert**
  whenever the screen is worth talking about, type a name, press Enter.
- **Right: options**, in tabs (Look, Pace, Run, Demo), and **Export demo**.

What you record is kept as a **project** as you work, and is there the next time you start.

## Start it

**The standalone app** needs nothing installed: no Node.js, no npm, no terminal. The zips
are on the [releases page](https://github.com/saharshbishnoi/playwright-stage/releases).

| System | What to do |
|---|---|
| Windows | Unzip `Playwright.Stage-Windows-x64.zip` and double-click `Playwright Stage.exe` |
| Linux | Unzip `Playwright.Stage-Linux-x64.zip` and run `playwright-stage` |
| Mac | Build it on the Mac: see "Making the standalone app" below |

The app is not signed by a publisher, so Windows shows "Windows protected your PC" the
first time: choose More info, then Run anyway. To put it in the Start menu, right-click
`Playwright Stage.exe` and choose Pin to Start.

To open a web app or a saved demo straight away, name it after the program:
`& '.\Playwright Stage.exe' https://your-app.example`

After the address, if you need them: `--out <folder>` for where exports go, `--projects
<folder>` for where projects are kept, and `--env <file>` for the file sign-in details are
read from.

**From this folder**, for working on the app itself, you need [Node.js](https://nodejs.org)
20 or newer:

```powershell
npm install
npm start
```

The first start fetches Electron, the program that shows the window (about 100 MB, once).
`npm run app:install` then adds a shortcut that starts it from this folder.

## Use it

1. **Open your app.** Type its address in the bar over the stage and press Enter. Recording starts.
2. **Do the demo by hand.** Clicks, typing and shortcuts are noted under "Not yet a stage".
3. **Press Insert at each talking point** and name it. The steps so far become a stage, with
   a picture of the screen on its card. (No Insert key: Alt + S, or the Add stage button.)
4. **Press Play.** The demo runs on the stage from the start, with every feature you have
   switched on, and waits at each stage for Right Arrow. A step that could not find its
   target gets a red dot.
5. **Press Present** (the screen icon). The app goes full screen with nothing but your
   web app, and plays the demo from the start, waiting at each stage for Right Arrow.
   Esc ends it. This is the demo itself: nothing else is needed to give it.
6. **Close it when you like.** There is no Save to press: the demo is a project, kept a
   moment after each change, and the app opens where you left off.

**Export demo** is for when you want the demo as plain Playwright files instead, to run
without this app or keep with your code: a folder appears under `Playwright Stage` in your
home folder. Running those files needs Node.js.

**Export pictures and video** (Demo tab) is for where the demo cannot be played at all: a
slide, a page, a message. The demo plays once through with nobody at the keys, holding
each stage for a moment, and the same folder gets:

| File | What it is |
|---|---|
| `demo.mp4` | A video of the whole run |
| `pictures/01 Name.png` | Each stage as it ends |
| `clips/01 Name.mp4` | Each stage by itself, as a video |
| `clips/01 Name.gif` | Each stage by itself, as a GIF, for where a video cannot go |

The two under `clips` can each be switched off beside the button. Everything is the size
the stage is at the time, so choose a size first (a GIF is at most 800 wide).

On a stage card: Rename, Join (take out the pause, keep the steps) and Remove; click its
picture to see its steps.

**One stage alone.** The first Play button plays the whole demo from the start. To play
just one stage, double-click its picture, or right-click the stage to pick it and press
the second Play button (the one in a frame). Only that stage's steps are played, on the
site as it is at that moment: nothing is cleared and nothing before it is played, so you
can play the stages one after another, or put the site where you want it by hand first.
It ends where the stage ends, without waiting for a key.

**Change the recording by hand.** Drag a stage by its picture to put it somewhere else in
the order. With a stage's steps showing, press a step to change the words its target is
found by and what it types (or chooses, presses, opens), or to take the step out; drag a
step to another place, in its own stage or another.

**Clear** (the last of the buttons under Add stage) takes out the steps that are not yet a
stage: what you have done since the last Insert. The stages stay as they are, and so does
the site. **Start over**, in the Demo tab, takes out everything recorded, stages and all.
After either, **Undo** appears beside the message at the foot of the right panel, and
brings back what was taken out until you record something new.

**Asked first.** Whatever takes out a lot at once asks before it does: Clear, Start over,
Remove on a stage, and Remove on a project. Enter and Esc both say no. Taking out one step
is not asked about.

**Record a step or a stage again.** Put the site where the step happens (by hand, or by
playing the stages before it one at a time), press the step and choose **Record again**:
what you do next on the site takes that step's place, where it stands, however many
steps it comes to. **Done** keeps it; **Cancel** puts back what was there. **Record again**
on a stage card does the same for all of that stage's steps, and gives the card a new
picture when you finish; Insert says Done. Recording goes back to how it was afterwards:
paused if it was paused.

**A random key** is for a demo that makes something new each time: an order number, an
email address, a name that must not be taken. While recording, click into the field on
the stage and press **123** (digits) or **abc** (letters and digits) under the stages,
after setting how long it should be. The key is typed there and then, but the step keeps
only its place: every preview, and every run of the exported demo, makes a new one.
**again** types the same key once more, for a demo that makes a thing and then looks for
it. A field holds one key, with whatever else you type around it.

In the bar over the stage, **the sizes** (1024×768, 1280×720, 1440×900, 1920×1080) each
make the stage exactly that size with one press, by sizing the window around it; one your
screen has no room for is greyed out. The last button opens the browser's developer tools
for your app.

## Projects

A project is one demo: its address, its stages and steps, their pictures, and every
option. It begins with the first thing you record and is kept by itself from then on. The
Demo tab lists them, the one used last first:

- **Press a project** to take it up in place of the one on the stage.
- **New project** keeps the one on the stage and gives you an empty stage.
- **Remove** takes a project out for good, once you have said yes to it.
- **Open… and Save…** are still there, for a demo as a file of its own: to hand to someone,
  or keep with your code. A demo opened from a file becomes a project.

Projects are kept among your computer's application data, in `Playwright Stage/projects`
(the Demo tab says where), one file each, in the same form Save writes. What you typed to
sign in is never in one. Starting the app with an address begins a new project; starting
it with nothing takes up the last one.

## Signing in

What you type into a user name or password field is **not** recorded. The step is saved as
"type `DEMO_USERNAME`" or "type `DEMO_PASSWORD`", and the value is read from the
environment each time the demo runs, in the preview and in the export alike:

```powershell
$env:DEMO_USERNAME = 'sam@example.com'
$env:DEMO_PASSWORD = 'your password'
npm start
```

To keep them between starts, put them in a file named `.env` instead, in the folder you
start the app from (or, for the standalone app, in the `Playwright Stage` folder among
your application data: the Demo tab says where). Copy `.env.example` to begin:

```
DEMO_USERNAME=sam@example.com
DEMO_PASSWORD=your password
```

The file is read again before each preview, only names of this kind are taken from it,
and a value set in the real environment is used in place of the file's. Git is told to
leave `.env` out.

**More than one login.** A demo that signs in as a second person reads
`DEMO_USERNAME_2` and `DEMO_PASSWORD_2`, a third `_3`, and so on. While you record, a user
name you type that is already one of the logins you have set is noted as that login; one
that is new is given the first number that is free, and the password goes with the user
name before it. So one `.env` can hold the logins of every demo you record.

If they are not set when you start the app, the preview types what you typed while
recording, which is kept in memory only and gone when the app closes. The exported demo has
no such memory: it checks each is set and says so before it starts if one is missing.
The Demo tab shows which names the demo reads and whether they are set.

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
| Pace | Instant | Everything at once, with no waiting at stages: for working on a recording. Starts switched off | |
| Pace | Smooth scrolling | Scroll to things off screen instead of jumping | 700 ms a screen |
| Pace | Full screen | No address bar, no tabs, no banner | |
| Run | Arrow key stages | Wait at each stage for Right Arrow or Page Down | |
| Run | Wait for the app | Before each step, wait until the app has stopped loading from its server (a quarter of a second of quiet) | at most 3000 ms |
| Run | Fail softly | A step that cannot find its target is skipped with a small note; do it by hand, press Right Arrow, carry on | looks for 5000 ms |

Speed (Pace tab) is the pace when `DEMO_SPEED` is not set; 1 is the presenting pace.

## Good to know

- **The stage starts clean**, signed out and remembering nothing, each time the app opens
  and each time you press Play, because that is how the exported demo starts. (Your
  projects are kept; what the browser remembers of the site is not.)
- **Videos are MP4** (H.264), which plays almost everywhere; where the app cannot make
  one, they are WebM instead.
- **Things are found by their words** (the button named "Add", the field labelled "Email"),
  and by position only when there are no words. One of several alike, such as the Edit
  button of every row, is found by the row it is in: "Edit, in the row that says Green tea".
- **A thing goes by the name Playwright gives it**, which is how Playwright will look for
  it: a link whose count is for the eye only is "2 Check", not "2 Check 8 checked". Where
  there is no name to go by, it is found by what it says of itself (a password field, where
  a link goes, a list's first choice) before ever by where it stands on the page. A card
  that is one big link is found by the heading you pressed in it.
- **Enter in a form is one step.** It sends the form by pressing its button for you; only
  the key is recorded.
- **A field the page swaps when it is pressed** (a search box that becomes a box with
  suggestions) keeps its press as a step of its own, so the field typed into is there when
  the demo plays.
- **Each way of finding a thing is checked with Playwright** as you record, and the ways
  that hold are kept with the step. If the first stops finding one thing and one only, the
  preview uses the next, and so does the exported demo: such a step is written there as
  `oneOf(first way, second way)`, which the helper chooses among.
- **A step that misses says why** under its name, once you open the stage's steps: nothing
  fit its words, several things did, something was in front of it, it was switched off.
  That tells a recording that needs redoing from an app that was not ready.
- **Choosing a file** happens in a window of the computer's own, so it is recorded as a
  handover: the demo waits while you choose, then you press Right Arrow.
- **Pointing, dragging and frames are recorded.** Resting the mouse on a thing becomes a
  step only when it is what opened the menu you then pressed something in (Alt + H records a
  pointing by hand, for anything else). A thing dragged and dropped is one step, whether
  the page uses the browser's own dragging or follows the mouse itself. What you do in a
  page shown within the page (a frame) is found through that frame.
- **Not recorded:** drawing on a canvas, and what happens in another window or tab.
- **Links that open a new window** open on the stage instead.
- **The site cannot use** the camera, microphone, location or notifications on the stage.

## How it is made

Two dependencies, both pinned: Playwright's core, which drives the site, and Electron, which
shows the window. No framework, no fonts or libraries fetched, and `.npmrc` stops packages
running their own scripts on install (which is why Electron is fetched on first start, by
its own installer, checked against its published checksums).

| File | What it does |
|---|---|
| `src/kit.mjs` | Every feature as one small function. The preview runs them; export copies the chosen ones into `demo-helper.ts`, comments and all |
| `src/steps.mjs` | A recorded step, as a label, as a line of code and as an action |
| `src/record-page.mjs` | Runs in the page; watches what you do and names each target |
| `src/stage.mjs` | What the app knows and does: the recording, the preview, the messages from the panels |
| `src/projects.mjs` | The folder of projects: keep, list, read, remove |
| `src/env.mjs` | Sign-in details from the `.env` file |
| `src/webm.mjs` | Tells a recorded WebM video how long it is |
| `src/gif.mjs`, `src/gif-worker.mjs` | Writes GIFs, beside the app so the demo is never held up |
| `electron/main.mjs` | The window: the stage view, the link to Playwright, the Insert key |
| `electron/preload.cjs` | The only bridge between the panels' page and the app: send a message, be told what to draw |
| `app/` | The panels and the browser bar: one page, one stylesheet, one script |
| `src/export.mjs` | Writes the exported folder |

The site on the stage and the app are kept apart. The site runs sandboxed in a view with
no access to the app and a memory of its own; the panels are a local page that may load
only its own files. What the panels send is checked, and can only change the recording and
its options: no message can name a file or a command, exports go to one fixed folder, and
a project is named by an id the app made, never by a path.

Playwright reaches the stage through the browser's debugging port. It is open on this
computer only, on a number chosen afresh each start, and closes with the app; while the app
is open, other programs on this computer could connect to it, as with any browser run for
testing.

## Making the standalone app

```powershell
npm install
npm run package                    # for the computer you are on
npm run package -- win32 x64       # or name one: win32, linux or darwin, then x64 or arm64
```

The result is a folder in `dist/`, to zip and hand over. The script fetches Electron's
program for that system with Electron's own downloader, checks it against the checksums in
the electron package, and puts this app and Playwright's core inside. No packaging tool is
added.

What it does not do: sign the app, or give the Windows program its own file icon (the
window and taskbar show the app's icon; the file in Explorer shows Electron's). A Mac build
must be made, or at least signed, on a Mac, because a Mac will not open an app changed after
signing: after `npm run package` there, run
`codesign --force --deep --sign - "dist/Playwright Stage-Mac-arm64/Playwright Stage.app"`.

`npm test` runs the tests. They need a browser (`$env:STAGE_BROWSER = 'msedge'; npm test`
names one, or gives the path of one), and the test of the real window is skipped where
there is no screen. To test a standalone build, name its program in `STAGE_APP`.

## Making a release

The version is in `package.json`, and the app shows it at the foot of the right panel,
over Export demo. To release, set the version, commit, and push a tag of the same number:

```powershell
npm version 0.5.0 --no-git-tag-version
git commit -am "Version 0.5.0"
git tag v0.5.0
git push origin main v0.5.0
```

The tag starts `.github/workflows/release.yml`, which runs the tests, makes the standalone
folders for Windows and Linux as above, zips them, and publishes them as a release on
GitHub. If the tag and the version differ, or a test fails, nothing is published. Every
push to `main` runs the tests too (`.github/workflows/test.yml`), so a release is best
tagged once that run is green.

## License

Playwright Stage is under the [Apache License 2.0](LICENSE), the same license as
[Playwright](https://github.com/microsoft/playwright). The standalone app also carries
Playwright and Electron, each under its own license.
