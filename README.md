# Flux

**Flux** is an Android-first, conversational AI photo editor. Pick a photo, describe the change, optionally add a reference image, and refine the result through follow-up instructions.

The previous desktop operating-system development studio direction is retired. This repository now develops the Flux photo-editing app.

## Product principles

- Free for people to use: no paid editing tiers or paywalled creative tools.
- Conversational editing: follow-up instructions continue from the latest edited image.
- Reference-guided edits: provide a second image as inspiration for an outfit, scene, lighting, or style.
- Privacy-conscious: images are sent to the editing service only after the user submits an edit.
- Provider credentials stay on the backend, never in the APK.
- Android first; iOS is not in the initial scope.

## Current implementation status

### Phase 1 — Android foundation
- [x] Mobile-first Flux identity and editor interface.
- [x] Photo picker and camera capture.
- [x] Reference-image picker and removable reference preview.
- [x] Prompt composer and follow-up editing conversation.
- [x] Local image preview and export.
- [x] Configurable backend URL; no provider secret embedded in app.
- [x] Capacitor Android project configuration.
- [x] GitHub Actions debug APK build and artifact upload.
- [ ] Verify APK build and install on a physical Android device.

### Phase 2 — Image editing service
- [x] Select an image-editing model with multi-reference support: FLUX.2 Klein 4B.
- [x] Implement Cloudflare Worker POST /api/edit endpoint.
- [x] Send base image and optional reference image to model.
- [x] Continue edits from the latest result and include prior instructions.
- [x] Keep the first uploaded photo as a stable identity/detail reference on follow-up edits.
- [x] Preserve the original photo's aspect ratio in generated output dimensions.
- [x] Validate image MIME types, file sizes, prompt length, and basic request rate.
- [ ] Run multi-turn portrait tests to measure face, hair, eye-colour, and detail consistency.
- [x] Send the immutable original photo as an identity/detail anchor on the first edit and follow-ups.
- [x] Add task-aware guidance for backgrounds, appearance, object changes, and lighting.
- [x] Strengthen generation guidance for composition, anatomy, materials, and artifact avoidance.
- [ ] Deploy Worker to a Cloudflare account and configure the app endpoint.
- [ ] Test real outfit, scene, background, object, and lighting edits.
- [ ] Add stronger per-user fair-use accounting and abuse controls.
- [ ] Add before/after comparison and undo.

### Phase 3 — Library and templates
- [ ] Persistent local project/session history and reopening.
- [ ] Reference collections.
- [x] Reusable visual templates saved from generated results, with use and delete controls.
- [x] Text-to-image creation without a starting photo.
- [x] Templates can guide edits and new generations.
- [ ] Delete individual sessions and clear local history.

### Phase 4 — Quality and release
- [ ] Android-native save/share behavior and permissions review.
- [ ] Accessibility, low-memory, and large-image testing.
- [ ] App icon, splash screen, and onboarding.
- [ ] Signed release APK and versioned GitHub Releases.
- [ ] Privacy policy and third-party processing disclosure.

## Mature generation preview and future age verification

Settings includes an opt-in development preview for mature text-to-image generations. It does not apply to photo edits, rejects reference images when enabled, and does not override the image provider's safety rules. This preview is not age verification or access control: the Worker is public and a caller can send the generation flag directly. Do not treat it as production-ready; keep mature generation disabled in production until account-bound age verification and server-side authorization are integrated.

The centralized `CONTENT_SETTINGS` flags in `src/main.js` are:
- `ageRestrictionsEnabled: true` — keep age-gated capabilities restricted.
- `ageVerified: false` — no verification provider is connected yet.
- `expandedModeEnabled: false` — age-verified expanded capabilities remain disabled.
- `developmentMode: true` — show the temporary preference control.

Before public release, replace the preview toggle with a verified-account setting, integrate an age-assurance provider, and enforce eligibility in the Cloudflare Worker. The app-side preference must never be treated as proof of age or authorization.

## AI model and free allowance

The Worker uses Cloudflare Workers AI with `@cf/black-forest-labs/flux-2-klein-4b`. It supports image editing and up to four input images. Flux resizes uploaded images so the model's reference inputs remain below 512 × 512 pixels.

Cloudflare currently lists a shared 10,000-Neuron daily free allocation for Workers AI. This is an account-wide allowance, not a per-Flux-user allowance; when exhausted, edits can fail until reset. See the [Cloudflare Workers AI pricing page](https://developers.cloudflare.com/workers-ai/platform/pricing/).

## Deploy the editing backend

Requirements: a Cloudflare account with Workers AI enabled, Node.js, and npm.

From the repository root:

```bash
npx wrangler login
npx wrangler deploy
```

The app uses a default Worker URL set by `DEFAULT_ENDPOINT` in `src/main.js`. If you deploy to a different URL, update that constant and the displayed service address in `index.html`, then rebuild the APK. The Settings screen can test the configured URL but does not currently let you change it.

The Worker source and details are in [worker/README.md](worker/README.md). The Worker has a basic per-IP burst limiter, but it is not authentication or a strict per-user daily quota. A public launch needs stronger abuse protection and transparent usage limits.

## Editing API contract

`POST {BACKEND_URL}/api/edit`, multipart form fields:
- `image`: current source image (latest result on follow-up edits).
- `reference`: optional style/content reference image.
- `originalImage`: optional original-photo identity/detail anchor on follow-up edits.
- `width` / `height`: aspect-ratio-preserving output dimensions.
- `prompt`: latest natural-language instruction.
- `sessionId`: edit conversation identifier.
- `previousInstructions`: earlier user instructions.
- `allowMatureContent`: optional `true` for the unverified generation preview; honored only by `/api/generate`, and rejected with a reference image.

`POST {BACKEND_URL}/api/generate` accepts a prompt and optional `reference` image (used as a visual style guide). Both endpoints return `imageBase64` and `mimeType`. The Worker does not permanently store uploaded photos; it forwards them to Workers AI for inference.

## Build Android

Requirements: Node.js 22+, Java 21, Android SDK.

```bash
npm install
npm run build
npx cap add android
npx cap sync android
npx cap open android
```

For a debug APK: `cd android && ./gradlew assembleDebug`.

GitHub Actions uploads a `Flux-Android-debug` artifact for testing. Debug artifacts are not signed public releases.

## License

No license has been selected yet. Do not assume this repository or model integrations are open for unrestricted redistribution.
