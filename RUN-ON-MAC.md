# Running the Tilawa teaching app on a Mac

One screen with three modes, plus a tajweed checker:

- **Recite**: Tilawa follows a passage word by word and marks missed or wrong words.
- **Memorise**: the words stay hidden until you say them. Hint button, and an optional "Must fix mistakes" lock.
- **Imitate**: the imam recites a phrase, you repeat it, and you get a melody score and tips for each phrase.
- **Tajweed AI**: after every ayah, words with a broken rule are underlined (madd and ghunnah length, qalqalah,
  heavy/light letters, missed or wrong sounds). Tap a word to hear the imam say it and see how to fix it.
- **Progress** (streak, scores, the rules you break most) and **Learn** (tajweed lessons, quiz, maqams) are in the top bar.

## 1. Install Node.js and Python (once)

- **Node.js** 20.12 or newer: download the LTS installer from https://nodejs.org and run it.
- **Python** 3.10 or newer, for the tajweed checker: download the macOS installer from
  https://www.python.org/downloads/macos/ and run it. (The Python that comes with macOS is too old.)

To check, open **Terminal** and run `node -v` and `python3 --version`.

## 2. Download and build (once)

In Terminal, run these one at a time. The `npm ci` steps take a few minutes.

```bash
git clone https://github.com/JadSawalmeh/tilawa-teacher.git
cd tilawa-teacher/packages/tilawa-core
npm ci
npm run build
cd ../../web/frontend
npm ci
echo "VITE_TILAWA_ASSET_BASE=https://tilawa.dev/v2/" > .env.local
```

The last line points the app at the speech-recognition files hosted on tilawa.dev, so you don't have to download them.

## 3. Start the tajweed checker

In Finder, open the `tilawa-teacher/tools/tajweed-helper` folder and double-click **start.command**.
Leave its window open while you practise.

- The first time, it sets itself up (about 2 GB of downloads, 10–20 minutes) and then downloads the
  model (about 1.2 GB). After that it starts in under a minute.
- It uses the Mac's own chip when it can. If the marks ever look like nonsense, close it and run
  `TILAWA_DEVICE=cpu ./start.command` in Terminal from that folder to use the processor instead.
- If macOS says it can't open the file, right-click it, choose **Open**, then **Open** again.

You can skip this step: the app still checks words and melody, just not tajweed.

## 4. Start the app

Every time, in a second Terminal window, from the `tilawa-teacher/web/frontend` folder:

```bash
npm run dev
```

Then open **http://localhost:5173** in Chrome and click **Allow** when it asks for the microphone.
The badge at the top turns green ("Tajweed AI on") once the checker is ready. Press `Ctrl+C` in Terminal to stop.

## Getting updates

```bash
cd tilawa-teacher
git pull
cd packages/tilawa-core && npm ci && npm run build
cd ../../web/frontend && npm ci
```

## Tips

- In **Imitate**, use **headphones**, so the microphone hears you and not the imam.
- Start with short passages. "Al-Ḥuṣarī (teaching, slow)" is the easiest imam to follow; the mujawwad
  reciters show the melody most clearly.
- The tajweed marks come from an AI model. It's good on madd, qalqalah and ghunnah, weaker on ikhfāʾ, so treat
  them as suggestions and compare yourself with the imam.
