# Jeopardy! Party

A Jeopardy game for friends and family. You host on your computer, everyone buzzes in from their phone, and the board goes on a TV or into a Discord screen share.

- Real buzzers. They're locked until you press **Space**, and buzzing early gives a ¼-second lockout. **Classic** TV rules (fastest buzz only; buzzers re-open after a wrong answer) or a **Queue** mode. Buzzes are ordered by reaction time, so a slow connection doesn't cost anyone.
- Scores update automatically on ✓ / ✗. Click any score to give or take any number of points (even 1), and **U** undoes the last change.
- **Teams mode:** phones join a team, anyone in the team can buzz, and there's one score per team.
- **Personal buzzer sounds:** each player picks one of 20 sounds (ding, horn, quack, ba-dum-tss, cowbell, gong…) and can change it between clues. When they win the buzz, it plays on **their own phone** (so in the same room you hear who buzzed) and/or on the board. Choose where in ⚙ Rules.
- **Lobby with your own show title:** the TV shows the name of your show, a QR code and everyone who has joined, until you press Start.
- Daily Doubles, multiple rounds and Final Jeopardy (players type **or draw** their answer). Every rule can be switched off.
- Clues can mix text, pictures, sound, video and YouTube clips (with start and end times).
- A game editor, plus export and import for moving games between computers.
- No server to run. It's hosted free on **GitHub Pages**, and live play goes through **Firebase** (free tier).

---

## 1. Put it on GitHub Pages

1. Unzip the download.
2. On github.com, click **New repository**. Name it, for example, `jeopardy`, make it **Public**, and click **Create**.
3. Click **uploading an existing file** and drag in **everything inside** the unzipped folder: `index.html`, `config.js`, `css/`, `js/` and so on. `index.html` must end up at the top level of the repository. Then click **Commit changes**.
4. Go to **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**, then branch **main**, folder **/ (root)**, and click **Save**.
5. Wait a minute or two. Your game is now at `https://YOUR-USERNAME.github.io/jeopardy/`.

You can now make games and play in **Test mode**. To let people join from their own phones, do step 2.

> Double-clicking `index.html` on your PC won't work, because browsers block this kind of app from local files. Use the GitHub Pages link instead. If you'd rather test locally, run `python -m http.server` in the folder and open `http://localhost:8000`.

## 2. Set up Firebase (once, about 10 minutes, free)

Firebase passes buzzes, scores and Final Jeopardy answers between devices. Pictures, sound and video **never** go to Firebase. They stay on your computer and are only played on the board, so the free plan is plenty.

1. Go to <https://console.firebase.google.com>, click **Create a project**, and give it a name. You can turn Google Analytics off.
2. **Turn on anonymous sign-in.** This lets players connect without accounts.
   Go to *Build → Authentication → Get started → Sign-in method → Anonymous* and click **Enable → Save**.
   Then open the **Settings → Authorized domains** tab and **Add domain**: `YOUR-USERNAME.github.io`.
3. **Create the database.**
   Go to *Build → Realtime Database → Create database*. Pick a location (for example *Belgium (europe-west1)*), choose **Start in locked mode**, and click **Enable**.
   Open the **Rules** tab, replace everything with the contents of `database.rules.json` from this folder, and click **Publish**.
4. **Get your config.**
   Click the ⚙ gear → *Project settings*. Under *Your apps*, click the **`</>` (Web)** icon, give the app any nickname (don't tick Hosting), and click **Register app**.
   Firebase shows a block that starts with `const firebaseConfig = { apiKey: ...`. Copy the `{ ... }` part.
5. **Paste it into `config.js`.**
   On GitHub, open `config.js`, click the ✏️ pencil, and replace `null` so it reads:
   ```js
   window.JEOPARDY_FIREBASE_CONFIG = {
     apiKey: "…",
     authDomain: "…",
     databaseURL: "https://…firebasedatabase.app",
     projectId: "…",
     appId: "…"
   };
   ```
   Make sure **`databaseURL`** is there. If Firebase didn't include it, copy the URL shown at the top of the *Realtime Database → Data* page. Click **Commit changes**.
6. Wait a minute for GitHub Pages to update and reload the site. The **🌐 Online** option on the host screen is now available.

These config values aren't secret. They're meant to be in web pages. The database rules only let signed-in visitors of your app read or write game rooms.

---

## 3. Playing

**Host (your computer):** open your site, pick a game, and click **▶ Host**. Give the show a name, choose **Everyone for themselves** or **Teams**, choose **🌐 Online**, and click **Start new game**.

**Lobby:** the TV shows your show title, the QR code and everyone who joins. In teams mode you can rename teams, add teams, or click a name to move someone. Players can also switch team on their phone. Press **Start the game** (or Enter) when everyone is in.

**Board:** click **🖥 Open board window**.
- *TV:* drag that window to the TV over HDMI, click it once (this turns on sound), and press F11 for fullscreen.
- *Discord:* screen-share **just the board window** and turn on *share audio*, so friends hear the sound clips. Keep the host window to yourself, because it shows the answers.

**Players:** scan the QR code on the board, or go to your site, tap **Join a game** and type the 4-letter room code. They pick a name and a **buzzer sound** (tap to preview), and can play on a phone or a PC (on a PC, the space bar buzzes). In the lobby and between clues, tapping the button just plays their sound.

**Teams:** any member can buzz for the team. When the team is wrong, the whole team is locked out for that clue. In Final Jeopardy, the first wager sent by anyone in the team counts. Any member can submit the answer, and a later submission replaces an earlier one (the phones show who submitted).

**Someone without a phone?** In individual mode, click **+ Add** in the Players list. When they shout, click 🔔 next to their name to put them in the buzz queue.

### Host keys

| Key | What it does |
|---|---|
| **Space** | Open or close the buzzers (open them when you've finished reading) |
| **C** | Correct: adds the money and gives that player control |
| **X** | Wrong: takes the money away, and the next player in the queue gets a turn |
| **Enter** | Reveal the answer, then go back to the board |
| **Esc** | Skip the clue and go back to the board |
| **M** | Replay the clue's sound or video on the board |
| **U** | Undo the last score change |

Click any player's score to give or take points, set an exact score, rename them, or remove them. ♛ marks who picks the next clue. Click it to change who has control.

Opened the wrong clue? **↩ Put back unplayed** closes it without using it up. Click a played (empty) square to play it again.

The top bar shows whether the board window is open (🖥) and whether its sound is on. If it says 🔇, click the board window once, because browsers only allow sound after a click. Double-click the board for fullscreen.

### Rules (⚙ Rules)

Daily Doubles (marked by hand in the editor, or placed at random), Final Jeopardy (optionally letting players with 0 or less play, with a minimum wager everyone may bet), negative scores, whether others get a chance after a wrong answer, **Classic or Queue buzzing**, the early-buzz lockout (250 ms on the TV show), timers (all off by default except Final), currency symbol (`$`, `kr`, `€`…), sound effects, and showing the QR code on the board. Set the defaults per game in the editor. You can also change them while a game is running.

### Final Jeopardy on the phones

Players type and/or draw, then tap **Submit answer**. The button turns green (**✓ Answer submitted**). If they change anything afterwards, it says **Submit changes** until they submit again. When time runs out, the phone locks, and any changes they forgot to submit are handed in automatically.

### How buzzing is made fair

Each phone measures its own **reaction time**, from the moment *that phone* showed "BUZZ!" until the player tapped. Buzzes that arrive within 0.4 s of each other are ordered by reaction time, not arrival time, so someone on a slow connection isn't punished. Pressing before the buzzers open locks that phone out for 0.25 s.

---

## 4. Making games

Use **+ New game**, or **Duplicate** the demo game.

- Each **round** is a grid. Use + Category, + Row, and *Set values…* to fill in the money amounts.
- Click a square to edit its **clue** and **answer**. Each one can mix any of these:
  - **Text**
  - **Picture** (upload, drag in, paste, or use an image URL)
  - **Sound** and **Video** (upload, with optional autoplay)
  - **YouTube**: paste any link and set **Start** and **End** (for example `1:23`). A `?t=` link sets the start automatically.
- Tick **Daily Double** on a clue to place one by hand.
- **📋 Paste from spreadsheet:** write your questions in Excel or Google Sheets with the columns *Category, Value, Clue, Answer*, copy the cells, and paste. A whole round is filled in at once. Add pictures and sounds afterwards.
- Squares left empty are skipped on the board.
- Everything saves automatically.

### Moving a game to another computer

Click **⬇ Export** on a game. This saves a single `.jeopardy.json` file with all its pictures and sounds inside. On the other computer, open your site and click **⬆ Import game file**.

> Games are stored in the browser on the computer where you made them. Export now and then as a backup, because clearing browser data deletes them.

---

## Files

```
index.html            the app (one page; #/host, #/board, #/play, #/edit)
config.js             ← your Firebase config goes here
database.rules.json   paste into Firebase → Realtime Database → Rules
css/style.css
js/app.js             home screen and page routing
js/host.js            host control panel
js/board.js           TV / shared-screen board
js/player.js          phone buzzer, wager and answer pad
js/editor.js          game editor
js/engine.js          game rules and scoring
js/net.js             Firebase online play and same-browser Test mode
js/db.js              stores games and media in the browser (IndexedDB), export and import
js/vendor/            Firebase SDK and QR-code library (bundled, no CDN needed)
```

## Troubleshooting

- **Online option is greyed out:** `config.js` still says `null`, or it has no `databaseURL`.
- **"Connection failed: … admin-restricted-operation":** anonymous sign-in isn't enabled (step 2.2).
- **"permission denied":** the database rules weren't published (step 2.3).
- **No sound on the board:** click the board window once. Browsers only allow sound after a click.
- **YouTube clip won't play:** some videos block being embedded. Try another upload of the same clip.
