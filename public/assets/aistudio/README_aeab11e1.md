# Long Life Vision Academy — LMS

The program code of the Long Life Vision Academy learning management system.

**Open the working Academy:** https://claude.ai/artifact/TqgoAJHidsv1mMBoFP8C1C

## What is here
| Path | What it is |
| --- | --- |
| `index.html` | The complete LMS in one file (HTML, CSS, JavaScript). |
| `brand/` | Academy crest, banner, icon and thumbnail. |
| `avatars/` | AI-generated teacher portraits used in video lessons. |
| `modules/` | Readable source of the feature modules (already built into `index.html`). |

## How it runs
The LMS runs as a Claude artifact and uses Claude's built-in runtime for its database, sign-in, file storage, AI and text-to-speech.
Opened on GitHub Pages or as a plain file, the page shows a link to the live Academy instead of the app.

## Data and secrets
This repository holds code only — no courses, learners, payments, passwords or keys. The admin code exists only as a PBKDF2 hash.
Back up the Academy's data from the **Learning engine & security** tab (encrypted backup).

© Long Life Vision Academy, founded by Mohammed Tura.
