# Running the Tilawa teaching app on a Mac

This fork adds teaching tools to the Tilawa demo site:

- **Memorise**: the Quran stays hidden until you recite each word.
- **Tajweed** (`/tajweed/`): lessons for each rule, any passage coloured by rule, a quiz, and a madd clock that times how long you hold a madd or ghunnah.
- **Maqam** (`/maqam/`): the 8 main maqamat. Hear each scale, see your pitch live, practise note by note, and get a guess of which maqam you're reciting in.
- **Imam** (`/imam/`): listen to a famous reciter, recite the same ayah, and see where your melody and long notes differ from his.

## 1. Install Node.js (once)

You need Node.js 20.12 or newer. Download the LTS installer from https://nodejs.org and run it.
To check it worked, open **Terminal** and run:

```bash
node -v
```

## 2. Download and build (once)

In Terminal, run these one at a time. The `npm ci` steps take a few minutes.

```bash
git clone https://github.com/roguewastakn/tilawa-teacher.git
cd tilawa-teacher/packages/tilawa-core
npm ci
npm run build
cd ../../web/frontend
npm ci
echo "VITE_TILAWA_ASSET_BASE=https://tilawa.dev/v2/" > .env.local
```

The last line points the app at the speech-recognition files hosted on tilawa.dev, so you don't have to download them.

## 3. Start it

Every time you want to use it, run this from the `tilawa-teacher/web/frontend` folder:

```bash
npm run dev
```

Then open **http://localhost:5173** in Chrome. Use `localhost`: browsers only allow the microphone on localhost or secure (https) sites.
When the page asks to use the microphone, click **Allow**. Press `Ctrl+C` in Terminal to stop the app.

## Getting updates

```bash
cd tilawa-teacher
git pull
cd packages/tilawa-core && npm ci && npm run build
cd ../../web/frontend && npm ci
```

## Tips

- Use **headphones** whenever the app plays sound while you recite: the base-note drone, "Recite along with him" on the Imam page, and the madd clock's ticks. Otherwise the microphone hears the app instead of you.
- On the **Maqam** page, press "Find it from my voice" first, so the scales start from your own base note.
- On the **Imam** page, start with short ayahs. The mujawwad reciters (al-Minshāwī, ʿAbd al-Bāsiṭ) show the maqam most clearly.
- The scores are a guide, not a ruling. Pitch and lengths are measured from sound alone; the app doesn't yet judge how individual letters are pronounced.
