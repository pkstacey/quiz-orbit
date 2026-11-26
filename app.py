"""Quiz Orbit: a one-process, real-time, classroom quiz app.

Run: uvicorn app:app --host 0.0.0.0 --port 8765

This deliberately uses in-memory state and WebSockets. Run ONE worker, not
multiple; use a persistent WebSocket-friendly host for classroom usage.
"""
from __future__ import annotations

import asyncio
import io
import json
import ipaddress
import os
import socket
import secrets
import hmac
import time
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit
from typing import Any

import qrcode
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect, Header
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parent
# A private lecturer bank can override the public demonstration questions without
# risking accidental Git commits; questions.local.json is gitignored.
QUESTION_BANK = ROOT / "questions.local.json"
DEFAULT_QUESTIONS = json.loads((QUESTION_BANK if QUESTION_BANK.exists() else ROOT / "questions.json").read_text(encoding="utf-8"))
PUBLIC_BASE_URL = os.getenv("PUBLIC_BASE_URL", "").rstrip("/")
BUILD_ID = "ORBIT-1.0-OSS"
HOST_PASSCODE = os.getenv("HOST_PASSCODE", "")
# Never silently expose lecturer controls if the operator forgot to configure a secret.
# A strong passcode is required even for localhost, to avoid accidentally exposing
# an unauthenticated instance when a tunnel is started.
if len(HOST_PASSCODE) < 12:
    raise RuntimeError(
        "Set HOST_PASSCODE to a unique secret of at least 12 characters before starting Quiz Orbit. "
        "See README.md."
    )
app = FastAPI(title="Quiz Orbit", docs_url=None, redoc_url=None)
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data:; connect-src 'self' ws: wss:; "
        "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    )
    if request.url.path.startswith('/api/') or request.url.path == '/host':
        response.headers['Cache-Control'] = 'no-store'
    return response


def require_host_passcode(value: str) -> None:
    # Uniform 403 response also avoids revealing whether a passcode was close.
    if not value or not secrets.compare_digest(value, HOST_PASSCODE):
        raise HTTPException(status_code=403, detail="Invalid lecturer passcode")


@dataclass
class Player:
    token: str
    name: str
    avatar: str = "moss"
    score: int = 0
    streak: int = 0
    answers: dict[int, int] = field(default_factory=dict)
    answer_times: dict[int, float] = field(default_factory=dict)
    last_gain: int = 0
    sockets: set[WebSocket] = field(default_factory=set)


@dataclass
class Game:
    pin: str
    host_token: str
    questions: list[dict[str, Any]]
    phase: str = "lobby"
    index: int = -1
    deadline: float = 0
    players: dict[str, Player] = field(default_factory=dict)
    host_sockets: set[WebSocket] = field(default_factory=set)
    timer_task: asyncio.Task | None = None
    created: float = field(default_factory=time.time)
    updated: float = field(default_factory=time.time)


GAMES: dict[str, Game] = {}


def detect_lan_ip() -> str | None:
    """Find the Mac/PC LAN-facing IPv4 address without sending any network data.

    The OS selects an outbound interface for the UDP socket. This is usually
    the Wi-Fi address. If a VPN changes routing, set PUBLIC_BASE_URL manually.
    """
    for target in ("1.1.1.1", "192.0.2.1"):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
                sock.connect((target, 80))  # UDP connect chooses a route; sends no packet.
                address = sock.getsockname()[0]
                if ipaddress.ip_address(address).is_private and not ipaddress.ip_address(address).is_loopback:
                    return address
        except (OSError, ValueError):
            pass
    try:
        for result in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            address = result[4][0]
            if ipaddress.ip_address(address).is_private and not ipaddress.ip_address(address).is_loopback:
                return address
    except (OSError, ValueError):
        pass
    return None


def phone_base_url(request: Request) -> tuple[str, str]:
    """Use a public configured address, or LAN IP if the host uses localhost."""
    if PUBLIC_BASE_URL:
        return PUBLIC_BASE_URL, "configured"
    hostname = request.url.hostname or ""
    try:
        loopback = hostname.lower() == "localhost" or ipaddress.ip_address(hostname).is_loopback
    except ValueError:
        loopback = hostname.lower() == "localhost"
    if not loopback:
        return str(request.base_url).rstrip("/"), "request"
    lan_ip = detect_lan_ip()
    if lan_ip:
        port = request.url.port
        port_part = f":{port}" if port else ""
        return f"{request.url.scheme}://{lan_ip}{port_part}", "lan"
    return str(request.base_url).rstrip("/"), "unavailable"


class CreateGame(BaseModel):
    questions: list[dict[str, Any]]
    passcode: str = ""


class JoinGame(BaseModel):
    pin: str
    name: str
    avatar: str = "moss"
    token: str = ""


def check_questions(raw: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not 1 <= len(raw) <= 100:
        raise HTTPException(400, "Provide between 1 and 100 questions")
    cleaned = []
    for i, item in enumerate(raw):
        try:
            question = str(item["question"]).strip()[:300]
            choices = [str(c).strip()[:150] for c in item["choices"]]
            correct = int(item["correct"])
            seconds = int(item.get("seconds", 20))
        except (TypeError, ValueError, KeyError):
            raise HTTPException(400, f"Question {i + 1} is invalid") from None
        if not question or len(choices) != 4 or any(not c for c in choices) or correct not in range(4) or not 5 <= seconds <= 120:
            raise HTTPException(400, f"Question {i + 1}: use 4 choices, an answer 0–3, and 5–120 seconds")
        cleaned.append(dict(question=question, choices=choices, correct=correct, seconds=seconds))
    return cleaned


def clean_old_games() -> None:
    # Prevent unused classrooms lingering indefinitely (12 hours).
    for pin, game in list(GAMES.items()):
        if time.time() - game.updated > 12 * 3600:
            if game.timer_task:
                game.timer_task.cancel()
            del GAMES[pin]


def leaderboard(game: Game) -> list[dict[str, Any]]:
    sorted_players = sorted(game.players.values(), key=lambda p: (-p.score, p.name.casefold()))
    return [{"name": p.name, "avatar": p.avatar, "score": p.score, "token": p.token, "rank": i + 1, "gain": p.last_gain} for i, p in enumerate(sorted_players)]


def public_state(game: Game, player: Player | None = None, host: bool = False) -> dict[str, Any]:
    q = game.questions[game.index] if game.index >= 0 else None
    revealed = game.phase in ("reveal", "finished")
    current = None
    if q and game.phase in ("question", "reveal", "finished"):
        current = {"question": q["question"], "choices": q["choices"], "seconds": q["seconds"]}
        if revealed:
            current["correct"] = q["correct"]
    scores = leaderboard(game) if game.phase in ("reveal", "finished") or host else []
    # Each player receives only their own token; don't leak others' resume credentials.
    for entry in scores:
        entry.pop("token", None)
    payload = {
        "type": "state", "pin": game.pin, "phase": game.phase, "index": game.index,
        "total": len(game.questions), "playerCount": len(game.players),
        "answeredCount": sum(game.index in p.answers for p in game.players.values()) if game.index >= 0 else 0,
        "deadline": game.deadline * 1000, "serverNow": time.time() * 1000,
        "current": current, "leaderboard": scores[:10],
    }
    if game.phase == "reveal" and q:
        payload["counts"] = [sum(p.answers.get(game.index) == k for p in game.players.values()) for k in range(4)]
    if host:
        payload["players"] = [{"name": p.name, "avatar": p.avatar} for p in game.players.values()]
    if player:
        payload["me"] = {
            "name": player.name, "avatar": player.avatar, "score": player.score, "streak": player.streak,
            "answer": player.answers.get(game.index), "gain": player.last_gain,
            "rank": next((x["rank"] for x in leaderboard(game) if x["token"] == player.token), 0),
        }
    return payload


async def broadcast(game: Game) -> None:
    game.updated = time.time()
    sends = []
    for ws in list(game.host_sockets):
        sends.append(ws.send_json(public_state(game, host=True)))
    for player in game.players.values():
        for ws in list(player.sockets):
            sends.append(ws.send_json(public_state(game, player=player)))
    if sends:
        await asyncio.gather(*sends, return_exceptions=True)


async def notify_answer(game: Game, player: Player) -> None:
    """Only host and answering player need each answer update; avoids O(N²) fan-out."""
    game.updated = time.time()
    sends = [ws.send_json(public_state(game, host=True)) for ws in list(game.host_sockets)]
    sends += [ws.send_json(public_state(game, player=player)) for ws in list(player.sockets)]
    if sends:
        await asyncio.gather(*sends, return_exceptions=True)


def get_game(pin: str) -> Game:
    game = GAMES.get(pin)
    if not game:
        raise HTTPException(404, "No live game with that PIN")
    return game


@app.get("/")
async def home():
    return FileResponse(ROOT / "static" / "index.html", headers={"Cache-Control": "no-store", "X-Quiz-Orbit-Build": BUILD_ID})


@app.get("/host")
async def host_page():
    return FileResponse(ROOT / "static" / "host.html", headers={"Cache-Control": "no-store", "X-Quiz-Orbit-Build": BUILD_ID})


@app.get("/play/{pin}")
async def play_page(pin: str):
    return FileResponse(ROOT / "static" / "play.html", headers={"Cache-Control": "no-store", "X-Quiz-Orbit-Build": BUILD_ID})


@app.get("/api/questions")
async def questions(x_host_passcode: str = Header(default="")):
    """Teacher-only question bank: includes answer keys, so it must be authenticated."""
    require_host_passcode(x_host_passcode)
    return DEFAULT_QUESTIONS


@app.get("/api/network")
async def network(request: Request):
    """Tell the host which URL a different device should use to join."""
    base_url, source = phone_base_url(request)
    return {
        "baseUrl": base_url,
        "source": source,
        "build": BUILD_ID,
        "warning": ("Could not find a reachable LAN address. Set PUBLIC_BASE_URL "
                    "to your Mac's Wi-Fi IP and restart the server.") if source == "unavailable" else "",
    }


@app.post("/api/create")
async def create(payload: CreateGame):
    require_host_passcode(payload.passcode)
    clean_old_games()
    quiz = check_questions(payload.questions)
    if len(GAMES) >= 100:
        raise HTTPException(503, "Maximum live game limit reached")
    while True:
        pin = str(secrets.randbelow(900000) + 100000)
        if pin not in GAMES:
            break
    host_token = secrets.token_urlsafe(32)
    GAMES[pin] = Game(pin=pin, host_token=host_token, questions=quiz)
    return {"pin": pin, "hostToken": host_token}


@app.post("/api/join")
async def join(payload: JoinGame):
    game = get_game(payload.pin.strip())
    name = " ".join(payload.name.strip().split())[:24]
    if payload.avatar not in ("moss", "plum", "peach", "nova", "bloo", "tango", "lumi", "fizz"):
        raise HTTPException(400, "Choose a valid furry alien avatar")
    if not name:
        raise HTTPException(400, "Enter a nickname")
    if payload.token and payload.token in game.players:
        player = game.players[payload.token]
        return {"token": player.token, "name": player.name, "avatar": player.avatar, "pin": game.pin}
    if game.phase != "lobby":
        raise HTTPException(409, "The quiz has already started. Join before the first question.")
    if len(game.players) >= 250:
        raise HTTPException(409, "Classroom is full")
    if any(p.name.casefold() == name.casefold() for p in game.players.values()):
        raise HTTPException(409, "That nickname is taken. Try another.")
    token = secrets.token_urlsafe(24)
    game.players[token] = Player(token=token, name=name, avatar=payload.avatar)
    await broadcast(game)
    return {"token": token, "name": name, "avatar": payload.avatar, "pin": game.pin}


def validated_join_base(base: str) -> str:
    """Validate a lecturer-supplied base URL before putting it in the QR code."""
    base = base.strip().rstrip("/")
    if not base or len(base) > 250:
        raise HTTPException(400, "Enter a valid phone URL, e.g. http://192.168.1.105:8765")
    try:
        parsed = urlsplit(base)
        valid = (parsed.scheme in ("http", "https") and parsed.hostname
                 and not parsed.username and not parsed.password and not parsed.path
                 and not parsed.query and not parsed.fragment and parsed.port != 0)
    except ValueError as exc:
        raise HTTPException(400, "Invalid phone URL") from exc
    if not valid:
        raise HTTPException(400, "Invalid phone URL")
    host = parsed.hostname.lower()
    if host == 'localhost' or host == '127.0.0.1' or host == '::1':
        raise HTTPException(400, "localhost cannot be used from a phone")
    return base


@app.get("/api/qr/{pin}")
async def game_qr(pin: str, request: Request, base_url: str | None = None):
    get_game(pin)
    root = validated_join_base(base_url) if base_url else phone_base_url(request)[0]
    url = f"{root}/play/{pin}"
    image = qrcode.make(url, error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=10, border=2)
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return Response(buffer.getvalue(), media_type="image/png", headers={"Cache-Control": "no-store"})


def reveal(game: Game) -> None:
    if game.phase != "question":
        return
    game.phase = "reveal"
    game.deadline = 0
    correct = game.questions[game.index]["correct"]
    seconds = game.questions[game.index]["seconds"]
    for p in game.players.values():
        answer = p.answers.get(game.index)
        if answer == correct:
            elapsed = p.answer_times.get(game.index, seconds)
            speed = max(0, 1 - elapsed / seconds)
            p.streak += 1
            p.last_gain = int(500 + 500 * speed + min(p.streak - 1, 5) * 75)
            p.score += p.last_gain
        else:
            p.streak = 0
            p.last_gain = 0


async def auto_reveal(pin: str, question_index: int, deadline: float) -> None:
    await asyncio.sleep(max(0, deadline - time.time()))
    game = GAMES.get(pin)
    if game and game.index == question_index and game.phase == "question":
        reveal(game)
        await broadcast(game)


async def next_question(game: Game) -> None:
    if game.timer_task:
        game.timer_task.cancel()
        game.timer_task = None
    if game.index + 1 >= len(game.questions):
        game.phase = "finished"
        game.deadline = 0
        await broadcast(game)
        return
    game.index += 1
    game.phase = "question"
    game.deadline = time.time() + game.questions[game.index]["seconds"]
    game.timer_task = asyncio.create_task(auto_reveal(game.pin, game.index, game.deadline))
    await broadcast(game)


@app.websocket("/ws/{pin}")
async def game_ws(ws: WebSocket, pin: str):
    game = GAMES.get(pin)
    role = ws.query_params.get("role", "player")
    token = ws.query_params.get("token", "")
    # Browsers must only open the WebSocket from the same site. This prevents
    # cross-site WebSocket hijacking of sessions whose bearer tokens are present.
    origin = ws.headers.get("origin", "")
    if origin:
        parsed_origin = urlsplit(origin)
        if (parsed_origin.scheme not in ("http", "https") or
                parsed_origin.netloc.lower() != ws.headers.get("host", "").lower()):
            await ws.close(code=1008)
            return
    if not game or (role == "host" and not secrets.compare_digest(token, game.host_token)) or (role != "host" and token not in game.players):
        await ws.close(code=1008)
        return
    await ws.accept()
    player = game.players.get(token) if role != "host" else None
    if role == "host":
        game.host_sockets.add(ws)
    elif player:
        player.sockets.add(ws)
    await ws.send_json(public_state(game, player=player, host=role == "host"))
    try:
        while True:
            msg = await ws.receive_json()
            action = msg.get("type")
            if role == "host":
                if action == "next" and game.phase in ("lobby", "reveal"):
                    await next_question(game)
                elif action == "reveal" and game.phase == "question":
                    if game.timer_task:
                        game.timer_task.cancel()
                        game.timer_task = None
                    reveal(game)
                    await broadcast(game)
                elif action == "end":
                    if game.timer_task:
                        game.timer_task.cancel()
                        game.timer_task = None
                    if game.phase == "question":
                        reveal(game)
                    game.phase = "finished"
                    await broadcast(game)
            elif player and action == "answer" and game.phase == "question":
                option = msg.get("option")
                if type(option) is int and 0 <= option < 4 and game.index not in player.answers and time.time() <= game.deadline:
                    player.answers[game.index] = option
                    player.answer_times[game.index] = max(0, time.time() - (game.deadline - game.questions[game.index]["seconds"]))
                    await notify_answer(game, player)
                    if len(game.players) and all(game.index in p.answers for p in game.players.values()):
                        if game.timer_task:
                            game.timer_task.cancel()
                            game.timer_task = None
                        reveal(game)
                        await broadcast(game)
    except (WebSocketDisconnect, RuntimeError, ValueError):
        pass
    finally:
        if role == "host":
            game.host_sockets.discard(ws)
        elif player:
            player.sockets.discard(ws)
