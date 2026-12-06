# Sing-along frontend

Use Node 24 LTS (minimum 22.12) and the Yarn version pinned in `package.json`.
Run `npm install --global corepack && corepack enable` once, then `yarn install --immutable`.

- `yarn start`: Vite development server at http://localhost:3000. API, authentication, admin, and WebSocket requests proxy to Django on port 8080.
- `yarn build`: TypeScript checking and a production build in `build/`. Assets are emitted under `build/static/` for Django and WhiteNoise.
- `yarn test`: run the Vitest suite once; `yarn test:watch` watches for changes.
- `yarn npm audit --all --recursive`: audit runtime and development dependencies.

The `tar` resolution keeps the optional macOS file watcher's `node-gyp` dependency on a patched archive reader. Remove it once node-gyp requires tar 8.1.4 or newer.
