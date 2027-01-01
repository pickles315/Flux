# Flux image API (Cloudflare Worker)

This backend connects Flux to Cloudflare Workers AI using **FLUX.2 [klein] 4B**. It accepts the selected base image, an optional reference image, and the user's latest instruction. It returns the edited image as base64 PNG data.

## Why this model

- Supports image editing and up to four image inputs.
- The Worker sends the latest edited photo as `input_image_0` and an optional user reference as `input_image_1`.
- On follow-up edits, the app also sends the immutable first photo as an identity/detail anchor (`input_image_1` when there is no user reference, otherwise `input_image_2`). This gives the model a stable reference for the person's face and hair instead of relying only on its previous generated output.
- The model input path requires each image to be smaller than 512 × 512 pixels, so inputs are still downscaled. The app keeps the original photo locally and uses it as the anchor on later turns; generated output dimensions now follow the original photo's aspect ratio instead of always forcing a square.
- The model uses four fixed inference steps.

## Deploy

You need a Cloudflare account with Workers AI enabled and Node.js/npm available.

1. From this directory's parent, run `npx wrangler login`.
2. Run `npx wrangler whoami` to confirm Wrangler is connected to the Cloudflare account you intend to use.
3. Run `npx wrangler deploy` from the repository root.
4. Open the deployed Worker URL (usually `https://flux-image-api.<your-subdomain>.workers.dev`). A healthy response reports `"status":"online"` and `"aiConfigured":true`.
5. The app's URL is set by `DEFAULT_ENDPOINT` in `src/main.js`; update it to the deployed URL and rebuild the APK if it differs. The Settings screen can test the configured URL but does not currently let you change it.

The Worker uses the Cloudflare AI binding; no provider key is placed in the Android app. The Worker URL is public, so the included per-IP burst limiter is only basic abuse protection. Do not treat it as authentication or an exact quota.

## Endpoint

`POST /api/edit`, multipart form fields:

- `image`: current source image (latest edit for follow-up turns).
- `reference`: optional style/content reference image.
- `originalImage`: optional original-photo identity/detail anchor for follow-up edits.
- `width` / `height`: output dimensions, preserving the original photo's aspect ratio (bounded to 256–1024 and multiples of 16).
- `prompt`: latest instruction.
- `previousInstructions`: JSON array of earlier instructions in the session.

Response: `{ "imageBase64": "...", "mimeType": "image/png", "model": "..." }`.

The service does not permanently store uploaded photos. Images are forwarded to Workers AI for inference. Review Cloudflare and model-provider terms before public launch.

Mature generation is local-only and is not implemented in this Worker. Requests that send `allowMatureContent=true` are rejected; only the standard generation path uses Cloudflare Workers AI.

## Free allowance

Cloudflare Workers AI currently lists a shared 10,000-Neuron daily free allocation, resetting at 00:00 UTC. It is an account-wide allowance, not 10,000 neurons per Flux user. When it is exhausted, inference can fail until the reset. See https://developers.cloudflare.com/workers-ai/platform/pricing/.
