<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/82ada871-bbd4-4e7e-80bf-048d33abcbe2

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## CI/CD

GitHub Actions runs on every push and on pull requests targeting `main`. The `CI and deploy` workflow installs the pinned dependencies with npm, runs the deterministic core unit tests (`npm test`), and builds the production app. A push to `main` deploys to Render after those checks pass.

To enable deployment, create a Render web service from `render.yaml`, then add its Deploy Hook URL as the `RENDER_DEPLOY_HOOK` repository secret in GitHub (`Settings` → `Secrets and variables` → `Actions`). The service exposes `/api/health` for its health check. Keep runtime API keys in Render environment settings, not in the repository.

Run the tests locally with `npm test`. The test files are in `src/core/` and use Node's test/assert APIs through `tsx`.

