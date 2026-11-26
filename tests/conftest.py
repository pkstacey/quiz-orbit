import os
import pytest
from fastapi.testclient import TestClient

# Never rely on a real or committed lecturer passcode in automated tests.
os.environ['HOST_PASSCODE'] = 'test-only-secret-at-least-12-characters'

import app as quiz_app  # noqa: E402


@pytest.fixture
def client():
    quiz_app.GAMES.clear()
    with TestClient(quiz_app.app) as test_client:
        yield test_client
    for game in quiz_app.GAMES.values():
        if game.timer_task:
            game.timer_task.cancel()
    quiz_app.GAMES.clear()


@pytest.fixture
def questions():
    return [
        {'question': 'Which is correct?', 'choices': ['A', 'B', 'C', 'D'], 'correct': 1, 'seconds': 20}
    ]


@pytest.fixture
def game(client, questions):
    response = client.post('/api/create', json={'passcode': os.environ['HOST_PASSCODE'], 'questions': questions})
    assert response.status_code == 200, response.text
    return response.json()
