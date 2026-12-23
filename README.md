# Secretary Office Web Dashboard (GitHub Pages)

Public static frontend for the Secretary Office dashboard connecting to the Render Python relay server.

## Security Rules

- Never place shared API keys, tokens, or personal identifying information in this repository.
- Authentication uses Google Sign-In; the browser only stores the backend-issued session token in `sessionStorage`.
- Chat history in the command feed is stored temporarily in the current tab's `sessionStorage` only.

## Configuration

Set `RELAY_BASE_URL` and `GOOGLE_CLIENT_ID` in `config.js` (public values only), or enter them directly on the login screen for the current tab session.

## GitHub Pages Deployment

Enable **Settings → Pages → Deploy from a branch (`main` / `/ (root)`)**.
