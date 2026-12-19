# Terra

Terra is an early-stage Windows desktop AI workspace built with Tauri 2, Rust, React, and TypeScript. It brings AI chat, project workspaces, local model connections, research, and a development preview into one desktop app.

> **Project status:** This repository is being prepared for a public release. Verify the license, repository URL, and feature status before publishing. Some integrations need end-to-end validation; this README distinguishes implemented code from verified behavior.

## Current scope

Project documentation describes these implemented areas:

- Tauri desktop shell and React/TypeScript interface.
- Ollama and FreeLLMAPI chat endpoints and model listing.
- Chat and project state persistence.
- Workspace file listing and bounded text file operations.
- An iframe-based web preview panel.
- Open Interpreter task integration and Agent S3 bridge.
- DuckDuckGo-based web research and Playwright page reading / bounded actions.

These features have different levels of verification. In particular, project notes say the Agent S3 live desktop task has not completed an end-to-end test. Check `docs/FEATURE_STATUS_TR.md` and update this section as each feature is verified. Do not treat a UI or integration stub as a working feature.

## Development requirements

- Windows 10/11
- Node.js 20.19 or newer and npm
- Rust and Cargo
- Visual Studio C++ Build Tools and WebView2 Runtime for Tauri on Windows
- Optional local model service: Ollama or FreeLLMAPI Desktop
- Optional agent/browser dependencies are documented in `README_TR.md`

## Run locally

```powershell
npm install
npm run tauri:dev
```

Build the frontend:

```powershell
npm run build
```

Build the Windows desktop bundle:

```powershell
npm run tauri:build
```

## Security and privacy

Terra can interact with local files, model services, browsers, and desktop automation integrations. Review the current permission behavior and setup documentation before using integrations with sensitive data. Never publish API keys, credentials, personal workspace data, or machine-specific paths.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Contributions and bug reports should identify the tested platform and steps to reproduce.

## License

This project is intended to use the MIT License. See [`LICENSE`](LICENSE). Confirm the copyright holder/year and review third-party assets and dependencies before publication.
