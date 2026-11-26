# Security Policy

## Intended use and limitations

Quiz Orbit is a classroom game for **low-stakes formative teaching**, not a proctored examination system. It does not provide robust anti-cheating guarantees, a managed identity provider, rate limiting, durable audit logs or persistent player records. Do not use it for graded assessments or sensitive personal data without additional engineering and review.

## Safe deployment checklist

- Set `HOST_PASSCODE` to a **unique 12+ character** secret; startup fails closed if it is missing.
- Do **not** check `.env` files, passcodes or real `questions.local.json` into Git.
- Use HTTPS/WSS for internet access; use a tunnel only where permitted by your institution.
- Keep one Uvicorn worker; restart only between games.
- Protect the lecturer's browser and do not share the host WebSocket token or session URL.
- Advise students to use pseudonyms. Server memory contains their nicknames until sessions expire or the process restarts.
- Use OS updates and current compatible dependencies; review GitHub Actions test results.

The answer bank is readable only through an authenticated endpoint. Host and player WebSockets require random session tokens; browsers are additionally restricted to same-origin WebSocket requests. These controls are appropriate for a classroom demo, not a substitute for a full professional security audit or a web application firewall.

## Report a vulnerability

Please do **not** file a public issue containing proof-of-concept exploits, private tokens, personal data or working attack URLs. Use GitHub's **Report a vulnerability** / private vulnerability reporting option if enabled for the repository. If that feature is unavailable, contact the maintainer privately via the contact method listed on their GitHub profile.

There is no guaranteed response SLA. Security fixes may be released without a fixed schedule.
