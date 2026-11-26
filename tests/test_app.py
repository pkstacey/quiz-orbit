import os
import subprocess
import sys
from pathlib import Path

import pytest
from starlette.websockets import WebSocketDisconnect

PASSCODE = os.environ.get('HOST_PASSCODE', 'test-only-secret-at-least-12-characters')


def test_no_lecturer_passcode_fails_closed():
    env = os.environ.copy()
    env.pop('HOST_PASSCODE', None)
    result = subprocess.run([sys.executable, '-c', 'import app'], env=env,
                            capture_output=True, text=True, timeout=10,
                            cwd=Path(__file__).resolve().parents[1])
    assert result.returncode != 0
    assert 'HOST_PASSCODE' in result.stderr


def test_unauthenticated_create_rejected(client, questions):
    for value in ('', 'guessed-passcode'):
        r = client.post('/api/create', json={'passcode': value, 'questions': questions})
        assert r.status_code == 403
    assert client.get('/api/questions').status_code == 403
    assert client.get('/api/questions', headers={'X-Host-Passcode': 'wrong'}).status_code == 403


def test_question_bank_requires_host_passcode(client):
    r = client.get('/api/questions', headers={'X-Host-Passcode': PASSCODE})
    assert r.status_code == 200
    assert len(r.json()) == 5
    assert 'no-store' in r.headers['cache-control']
    assert r.headers['x-content-type-options'] == 'nosniff'
    assert r.headers['x-frame-options'] == 'DENY'
    assert 'no-referrer' in r.headers['referrer-policy']


def test_demo_question_bank_not_private_course_material(client):
    r = client.get('/api/questions', headers={'X-Host-Passcode': PASSCODE})
    text = r.text.lower()
    assert 'stacey' not in text
    assert 'nbs-7171a' not in text
    assert 'coursework' not in text


def test_question_validation(client, questions):
    invalid = client.post('/api/create', json={'passcode': PASSCODE, 'questions': questions * 101})
    assert invalid.status_code == 400
    bad_answers = [{'question': 'Invalid?', 'choices': ['A', 'B', 'C', 'D'], 'correct': 4, 'seconds': 20}]
    assert client.post('/api/create', json={'passcode': PASSCODE, 'questions': bad_answers}).status_code == 400


def test_join_limits_and_avatar_validation(client, game):
    pin = game['pin']
    invalid = client.post('/api/join', json={'pin': pin, 'name': 'A', 'avatar': 'pira'})
    assert invalid.status_code == 400
    first = client.post('/api/join', json={'pin': pin, 'name': 'Nova', 'avatar': 'nova'})
    assert first.status_code == 200
    second = client.post('/api/join', json={'pin': pin, 'name': 'Nova', 'avatar': 'moss'})
    assert second.status_code == 409
    # A random token from someone else cannot resume a session.
    third = client.post('/api/join', json={'pin': pin, 'name': 'Plum', 'avatar': 'plum', 'token': 'guess'})
    assert third.status_code == 200
    assert first.json()['token'] != third.json()['token']


def test_qr_and_network(client, game):
    r = client.get(f'/api/qr/{game["pin"]}', params={'base_url': 'https://example.trycloudflare.com'})
    assert r.status_code == 200
    assert r.headers['content-type'] == 'image/png'
    assert r.content.startswith(b'\x89PNG')
    for unsafe in ('http://localhost:8765', 'javascript:alert(1)', 'https://example.com/evil'):
        assert client.get(f'/api/qr/{game["pin"]}', params={'base_url': unsafe}).status_code == 400
    assert client.get('/api/network').json()['build'] == 'ORBIT-1.0-OSS'


def test_unauthorised_websocket_rejected(client, game):
    with pytest.raises(WebSocketDisconnect) as exc:
        with client.websocket_connect(f'/ws/{game["pin"]}?role=host&token=wrong'):
            pass
    assert exc.value.code == 1008


def test_cross_origin_websocket_rejected(client, game):
    with pytest.raises(WebSocketDisconnect) as exc:
        with client.websocket_connect(
            f'/ws/{game["pin"]}?role=host&token={game["hostToken"]}',
            headers={'origin': 'https://attacker.invalid'}):
            pass
    assert exc.value.code == 1008


def test_websocket_round_scoring(client, game):
    pin = game['pin']
    join = client.post('/api/join', json={'pin': pin, 'name': 'Moss', 'avatar': 'moss'})
    assert join.status_code == 200
    token = join.json()['token']
    with client.websocket_connect(f'/ws/{pin}?role=host&token={game["hostToken"]}') as host:
        state = host.receive_json()
        assert state['phase'] == 'lobby'
        with client.websocket_connect(f'/ws/{pin}?role=player&token={token}') as player:
            lobby = player.receive_json()
            assert lobby['me']['avatar'] == 'moss'
            assert 'hostToken' not in str(lobby)
            host.send_json({'type':'next'})
            started = player.receive_json()
            assert started['phase'] == 'question'
            assert 'correct' not in started['current']
            player.send_json({'type':'answer', 'option':1})
            # Player receives acknowledgement and reveal (possibly in separate frames).
            results = [player.receive_json(), player.receive_json()]
            revealed = next(s for s in results if s['phase'] == 'reveal')
            assert revealed['current']['correct'] == 1
            assert revealed['me']['score'] >= 500
            assert revealed['me']['rank'] == 1
            host.send_json({'type': 'end'})
            # Drain earlier host updates until finished.
            for _ in range(8):
                msg = host.receive_json()
                if msg['phase'] == 'finished':
                    break
            assert msg['phase'] == 'finished'
