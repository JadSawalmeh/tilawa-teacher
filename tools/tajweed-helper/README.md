# Tajweed checker (local helper)

The app at `/app/` sends each ayah you recite to this small program, which runs the open
[Quran Muaalem](https://github.com/obadx/quran-muaalem) model ([weights](https://huggingface.co/obadx/muaalem-model-v3_2))
on your graphics card and says, word by word, what was wrong: madd and ghunnah length, qalqalah,
heavy/light letters, wrong, missing or added sounds.

- **Start:** double-click `start.bat` and leave the window open. The first run sets up Python packages
  (a few GB) and downloads the model (about 1.2 GB); later runs start in under a minute.
- **Check it's on:** the badge in the app's top bar turns green ("Tajweed AI on").
- **Privacy:** it only listens on `127.0.0.1:8765`; audio never leaves the computer.
- **Accuracy:** the model is strong on madd, qalqalah and ghunnah on نّ/مّ, weaker on ikhfāʾ. Treat marks as
  suggestions and compare yourself with the imam.

API: `GET /health` → `{ready}`; `POST /check?surah=S&ayah=A` with mono float32 16 kHz audio as the body →
`{score, words: [{index, ref, heard, issues: [{kind, title, detail, severity}]}]}`.

Model licence: see the quran-muaalem repository (Quran Muaalem License 1.0); for personal use.
