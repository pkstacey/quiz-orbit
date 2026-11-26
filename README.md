# Quiz Orbit 🪐

**Free, open-source classroom quiz game**, made for educators who want the excitement of a live game without participant-based subscription limits.

- Live FastAPI/WebSocket quizzes with QR-code joining, no student accounts
- Eight furry alien avatars, host-only synthesised sounds, countdowns and animated leaderboards
- Correctness, response speed and streak-based scoring
- Lecturer-controlled rounds, 5–120 second server-side timers, up to **100 questions per game**
- Up to **250 players per game in application logic** (not a hosting performance guarantee)
- Demo question bank included. **Your real lecture questions stay out of Git** when stored in `questions.local.json`.

**Status:** Community release candidate. Tests cover essential flows, but performance and security in an institution-wide deployment have not been independently audited. Use for low-stakes formative activities, not graded assessment.

## Requirements

Python 3.11+ (tested on Linux/macOS; Windows launcher included). This app uses **ASGI/WebSockets**: ordinary WSGI-only shared hosting will not run this edition.

## Quick start — macOS / Linux

```bash
# From the project folder
bash run-mac-linux.sh
```

On first run you will be prompted for a **unique lecturer passcode of 12+ characters**. The script creates `.venv`, installs dependencies and starts one Uvicorn worker on port **8765**. The lecturer uses <http://localhost:8765/host>.

For automation instead of the prompt:

```bash
export HOST_PASSCODE='replace-with-a-long-unique-secret'
bash run-mac-linux.sh
```

On Windows, run `run-windows.bat` in Command Prompt after installing Python 3.11+. Or use:

```powershell
$env:HOST_PASSCODE = 'replace-with-a-long-unique-secret'
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app:app --host 0.0.0.0 --port 8765
```

**Do not commit a real passcode or publish it in screenshots.** The passcode is required to create a game or load the lecturer's question bank. It is not a student login.

## Preparing questions

The repository ships with five generic demonstration MCQs. To use your own, create **`questions.local.json`** in the project root (this file is ignored by Git). It overrides the demos on server startup.

```json
[
  {
    "question": "Which HTML tag defines a paragraph?",
    "choices": ["<p>", "<h1>", "<div>", "<img>"],
    "correct": 0,
    "seconds": 20
  }
]
```

`correct` is **zero-based** (`0` = A, `1` = B, etc.). There must be exactly four nonempty choices, 1–100 questions, and a timer of 5–120 seconds. After starting the server, open `/host`, enter your passcode and select **LOAD QUESTION BANK**. You can then edit questions in the browser; drafts live in that browser's local storage, not in a shared database.

**Privacy:** Do not commit identifiable student information, class-specific unpublished assessment banks or private files. This repository intentionally does not include the original university question bank or answer key. `questions.local.json` is excluded via `.gitignore`.

## Classroom hosting with Cloudflare Tunnel

Running on your laptop is possible with a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) so students may use eduroam, 4G or 5G. **Ensure your institution permits tunnels** and test on the actual classroom network in advance.

In **Terminal A**, install and start a temporary tunnel (for testing only):

```bash
brew install cloudflared  # macOS, if needed
cloudflared tunnel --url http://localhost:8765
```

Cloudflare prints a `https://...trycloudflare.com` address. In **Terminal B**, launch Quiz Orbit using the same public URL:

```bash
export HOST_PASSCODE='replace-with-a-long-unique-secret'
export PUBLIC_BASE_URL='https://your-generated-address.trycloudflare.com'
bash run-mac-linux.sh
```

Open `https://your-generated-address.trycloudflare.com/host` on the lecturer's laptop. Enter the passcode, **LOAD QUESTION BANK**, create a game and scan the resulting QR using a phone on mobile data. **Both Terminal windows must remain open; the laptop must stay awake.** Temporary tunnel URLs change on restart and have no uptime guarantees; use a named tunnel/stable hostname for planned teaching, with appropriate access controls and testing. A Cloudflare tunnel exposes the app publicly, so never use a shared/default host passcode.

If you instead run locally over Wi-Fi, set `PUBLIC_BASE_URL` to your Mac's LAN address or use the lecturer dashboard's **UPDATE QR** field. If students cannot reach the LAN IP, the campus Wi-Fi may isolate clients; use a permitted tunnel instead.

## Scoring

Correct answers earn `500 + 500 × (1 − response_seconds / allotted_seconds)`, plus `75` per preceding consecutive correct answer (maximum streak bonus 375). Incorrect or missing answers score zero. The server records time and rejects submissions after the deadline.

## Operations and constraints

- **Single worker only:** all live games are stored in memory. Do **not** configure multiple Uvicorn/Gunicorn workers or multiple replicas without replacing the state store.
- Restarting the server ends active rooms. There is no persistent score database.
- The provided scripts bind to `0.0.0.0` to allow phones and tunnels. Exposing the app to the internet requires securing the host passcode and your machine/network.
- The default `GET /api/questions` requires `X-Host-Passcode` because its response contains correct answers. The game-creation API requires the passcode too. Only the lecturer holds the host session token; joining students receive separate random player tokens.
- The host's game token is retained in browser local storage for reconnects. Do not use the host dashboard on a public/shared computer; clear site data afterward.
- Nicknames appear publicly to the game host and on leaderboards; advise students to use nicknames rather than full names.
- Keep the app patched and use HTTPS for remote access.

## Run tests

```bash
python -m pip install -r requirements.txt -r requirements-dev.txt
python -m pytest -q
```

GitHub Actions runs these tests automatically on pushes and pull requests.

## Open source

Copyright © 2026 Patrick Stacey. Released under the [MIT License](LICENSE). Read [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md) before contributing or deploying. Please check that any **new** images, sounds or other third-party assets you contribute can be redistributed under a compatible licence.

