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

## PC image model and age verification

Standard generation and edits continue to use the Cloudflare Worker. When expanded mode is selected, both edits and text-to-image requests go only to the configured PC server. Flux first checks that the server is reachable and authenticated; it never falls back to Cloudflare AI for an expanded request. The PC API listens only on loopback and requires a randomly generated bearer token. A temporary Cloudflare Tunnel gives the phone an HTTPS route to the PC; Cloudflare relays this traffic, but does not run the image model. The tunnel URL changes each time `launch.bat` starts, so update the address in Flux Settings after each launch. The server token is saved in the app's local storage. On first launch after updating, Flux removes the retired MNN model files from Android app storage.

To install on Windows, copy the **contents** of `pc-model` into `E:\projects\vero\model`, install Git for Windows, Python 3.11, and an NVIDIA driver. Run `install.bat` to create the virtual environment, download the Cloudflare Tunnel client, the pinned [OmniGen2 source](https://github.com/VectorSpaceLab/OmniGen2/tree/18e6f9d5271b517fcb32e999f10df943ae9b8f20) and model files into that folder, and generate a random server token. Run `launch.bat` and keep its window open. After the model loads, copy the `https://...trycloudflare.com` URL printed by cloudflared into Flux Settings along with the value from `server.token`, then test the connection. The URL changes on each launch. Closing the launcher stops both the tunnel and model server; expanded requests are not sent to Cloudflare AI. The tunnel does relay request traffic through Cloudflare, so prompts and images pass through Cloudflare's network. Check the upstream model card for the downloaded weights' license and usage terms.

The configured model is the official [OmniGen2 image-editing model](https://github.com/VectorSpaceLab/OmniGen2), not a verified uncensored fine-tune. Its project documents about 17 GB of VRAM as the native requirement; sequential CPU offload lowers VRAM use below 3 GB but is significantly slower. This PC's RTX 2060 has 6 GB, so generation can be slow and is not expected to meet a one-minute target. The launcher uses 20 inference steps and a maximum 768-pixel side to limit resource use. Model weights are stored under `E:\projects\vero\model\OmniGen2-model`; allow ample disk space and keep the downloaded model's license and terms.

The centralized `CONTENT_SETTINGS` flags in `src/main.js` are:
- `ageRestrictionsEnabled: true` — keep age-gated capabilities restricted.
- `ageVerified: false` — no verification provider is connected yet.
- `expandedModeEnabled: false` — age-verified expanded capabilities remain disabled.
- `developmentMode: true` — show the temporary preference control.

Before public release, integrate an age-assurance provider and appropriate consent safeguards. The app-side preference must never be treated as proof of age or authorization.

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
- `allowMatureContent`: rejected by the Worker. Mature text-to-image requests are handled by the Android local runtime and are never sent to this API.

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
