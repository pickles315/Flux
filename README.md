# Flux

Flux is currently a clean project shell. The previous video-editor interface and implementation have been removed so the repository is ready for a fresh direction.

## Automated Windows releases

Every push to `main` runs `.github/workflows/release.yml`. GitHub Actions automatically:

- Calculates the next semantic release tag (`v1.0`, `v1.1` … `v1.9`, `v2.0`).
- Updates the app package version for the build.
- Builds a Windows app folder and portable executable.
- Creates an Inno Setup installer.
- Publishes the installer and portable EXE to a GitHub Release.

The current app is only a placeholder shell; the release pipeline is retained for future development. Builds are automated, but the placeholder is not a video editor yet.

## Build locally

Install Node.js 22 or newer, then run:

```sh
npm install
npm start
```
