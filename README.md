# Flux

**Flux** is an Android-first, conversational AI photo editor. Pick a photo, describe the change, optionally add a reference image, and refine the result through follow-up instructions.

The previous desktop operating-system development studio direction is retired. This repository now develops the Flux photo-editing app.

## Product principles

- Free for people to use: no paid editing tiers or paywalled creative tools.
- Conversational editing: follow-up instructions continue from the latest generated image.
- Reference-guided edits: optionally provide a second image as visual inspiration for an outfit, scene, lighting, or style.
- Privacy-conscious: images are only sent to an editing service after the user submits an edit.
- Provider-independent: the app talks to a backend contract so the image model can be replaced without rewriting Android.
- Android first; iOS is not in the initial scope.

## Current implementation status

### Phase 1 — Android foundation
- [x] Replace old desktop OS-studio entry screen with Flux photo-editor experience.
- [x] Responsive mobile-first interface and Flux identity.
- [x] Photo picker and camera capture input.
- [x] Reference-image picker and removable reference preview.
- [x] Prompt composer and conversational edit UI.
- [x] Save/export selected image.
- [x] Configurable backend URL; no provider secret embedded in app.
- [x] Capacitor Android project configuration.
- [x] GitHub Actions debug APK build and artifact upload.
- [ ] Verify APK build on GitHub Actions and install on physical Android device.

### Phase 2 — Image editing service
- [ ] Choose and validate model that accepts an existing image and optional reference.
- [ ] Implement secure backend POST /api/edit endpoint.
- [ ] Preserve conversation/session context and pass latest result into follow-up edits.
- [ ] Add request validation, upload size limits, timeouts, and safe errors.
- [ ] Add transparent fair-use limits to protect shared free allowance.
- [ ] Test outfit, scene, background, object, and lighting edits.
- [ ] Add before/after comparison and undo.

### Phase 3 — Library and templates
- [ ] Persistent local session history and reopening.
- [ ] Reference collections and reusable templates.
- [ ] Delete individual sessions and clear local history.

### Phase 4 — Quality and release
- [ ] Android permissions and storage behavior review.
- [ ] Accessibility, low-memory, and large-image testing.
- [ ] App icon, splash screen, and onboarding.
- [ ] Signed release APK and versioned GitHub Releases.
- [ ] Privacy policy and third-party processing disclosure.

## Editing API contract

The Android client sends multipart/form-data to POST {BACKEND_URL}/api/edit:
- image: current source image (latest result on follow-up edits).
- reference: optional reference image.
- prompt: latest natural-language instruction.
- sessionId: stable edit conversation identifier.
- previousInstructions: earlier user instructions in this session.

Expected JSON response: imageUrl, or imageBase64 with optional mimeType.

The backend must own provider credentials. Never put model-provider API keys in the APK or browser bundle. The current UI does not pretend to generate an image when no backend is configured.

## Build locally

Requirements: Node.js 22+, Java 17, Android SDK.

    npm install
    npm run build
    npx cap add android
    npx cap sync android
    npx cap open android

For a debug APK: cd android && ./gradlew assembleDebug

GitHub Actions builds a debug APK on pushes and pull requests and uploads it as the Flux-Android-debug workflow artifact. Debug artifacts are for testing, not public distribution.

## License

No license has been selected yet. Do not assume this repository or model integrations are open for unrestricted redistribution.
