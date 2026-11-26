# Publishing Quiz Orbit on GitHub

This ZIP is prepared for a **new public GitHub repository**. It has not been uploaded or published for you.

1. **Review** `README.md`, `LICENSE` (MIT), `SECURITY.md`, the demonstration questions in `questions.json`, and the supplied avatar artwork. Confirm you own or have the right to release all included assets under MIT. The vector avatar `pira.svg` was removed because its embedded image rights were unclear.
2. **Keep private questions private.** Do not replace the public sample `questions.json` with your 59 university MCQs. For classroom use, place your private bank in `questions.local.json` (ignored by Git).
3. Open <https://github.com/new> and create a repository named `quiz-orbit`. Make it **Public** and leave the GitHub-generated README/.gitignore/licence boxes unticked (they are already provided).
4. Open Terminal in the extracted `quiz-orbit-public-release` folder and run:

   ```bash
   git init
   git branch -M main
   git add .
   git status --short
   git diff --cached --name-only
   git commit -m "Initial public release of Quiz Orbit"
   git remote add origin https://github.com/YOUR-USERNAME/quiz-orbit.git
   git push -u origin main
   ```

   Replace `YOUR-USERNAME` with your GitHub username. Git may ask you to authenticate in the browser or using GitHub CLI. Never type a GitHub account password into a shell prompt expecting an access token.

5. In GitHub, check **Actions → Tests**. All matrix jobs should pass on Python 3.11, 3.12 and 3.13. If they do not, investigate before announcing the release.
6. In **Settings → Security → Code security**, enable available private vulnerability reporting and dependency alerts, if offered for your repository.
7. Optionally add a release tag after review:

   ```bash
   git tag v1.0.0
   git push origin v1.0.0
   ```

## Before your first live class from this release

Set a unique `HOST_PASSCODE` (12+ characters) in your shell, start a permitted HTTPS tunnel, enter the passcode on the lecturer dashboard, and **LOAD QUESTION BANK**. For the correct public QR, set `PUBLIC_BASE_URL` to the HTTPS tunnel address before starting the server.

Your original project is unchanged; this is a separate public-release package. No question keys, passcodes or student data from your previous lecture are included here.
