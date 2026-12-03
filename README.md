# Flux — Operating System Development Studio

**Fluxwave '84 Edition** is a desktop environment being built specifically for creating, testing, and exporting operating systems.

## Phase 1: Foundation

- Electron desktop application shell and Fluxwave '84 welcome screen.
- Create Project flow with a native folder picker.
- Open Project flow for existing folders.
- Recent projects list (up to eight projects).
- Persistent recent-project and last-workspace state.
- Secure Electron preload bridge with context isolation enabled.
- Starter project metadata (flux.project.json) and README for new projects.

The code editor, file explorer, build tools, emulator, and export system are planned for later phases.

## Run locally

1. Install Node.js 22 or newer.
2. Run npm install.
3. Run npm start.

The existing GitHub Actions workflow remains responsible for automatic versioning, Windows builds, installer creation, and GitHub Releases.
