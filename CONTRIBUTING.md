# Contributing to Quiz Orbit

Thanks for helping keep classroom games free for educators.

1. Open an issue describing the bug, accessibility improvement or proposed feature before substantial work.
2. Fork the project and work on a feature branch. Keep changes focused and preserve the no-account student join flow.
3. Run `python -m pytest -q` and test on a phone as well as a desktop browser when changing gameplay.
4. Send a pull request explaining behaviour, tests and any screenshots; do not include student names, real quiz answer keys, institutional credentials or tunnel addresses.
5. By contributing, you agree your contributions may be distributed under the project's MIT License. Only contribute code and assets that you are permitted to license.

## Standards

- Python 3.11+, no unnecessary external services.
- Keep question validation and scoring on the server. Do not put private answers into unauthenticated endpoints.
- Protect lecturer actions behind the passcode and per-game host token.
- Prefer accessibility, reliable reconnects and low resource consumption.
- Treat new dependencies carefully; pin sensible compatibility ranges and add a test when possible.

This is a small educator-led project, so contribution review may be intermittent.
