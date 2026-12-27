# Flux image API (Cloudflare Worker)

This backend connects Flux to Cloudflare Workers AI using **FLUX.2 [klein] 4B**. It accepts the selected base image, an optional reference image, and the user's latest instruction. It returns the edited image as base64 PNG data.

## Why this model

- Supports image editing and up to four image inputs.
- The Worker sends the base photo as `input_image_0` and an optional reference as `input_image_1`.
- The app resizes images so each input is no larger than 512 × 512 pixels, as required by the model's multi-reference input path.
- The model uses four fixed inference steps.

## Deploy

You need a Cloudflare account with Workers AI enabled and Node.js/npm available.

1. From this directory's parent, run `npx wrangler login`.
2. Run `npx wrangler whoami` to confirm Wrangler is connected to the Cloudflare account you intend to use.
3. Run `npx wrangler deploy` from the repository root.
4. Open the deployed Worker URL (usually `https://flux-image-api.<your-subdomain>.workers.dev`). A healthy response reports `"status":"online"` and `"aiConfigured":true`.
5. In Flux, open Settings, paste that URL as the Editing service URL, and press **Test connection**. Flux now checks that the AI binding is actually present, not merely that a Worker responds.

The Worker uses the Cloudflare AI binding; no provider key is placed in the Android app. The Worker URL is public, so the included per-IP burst limiter is only basic abuse protection. Do not treat it as authentication or an exact quota.

## Endpoint

`POST /api/edit`, multipart form fields:

- `image`: current source image (latest edit for follow-up turns).
- `reference`: optional reference image.
- `prompt`: latest instruction.
- `previousInstructions`: JSON array of earlier instructions in the session.

Response: `{ "imageBase64": "...", "mimeType": "image/png", "model": "..." }`.

The service does not permanently store uploaded photos. Images are forwarded to Workers AI for inference. Review Cloudflare and model-provider terms before public launch.

## Free allowance

Cloudflare Workers AI currently lists a shared 10,000-Neuron daily free allocation, resetting at 00:00 UTC. It is an account-wide allowance, not 10,000 neurons per Flux user. When it is exhausted, inference can fail until the reset. See https://developers.cloudflare.com/workers-ai/platform/pricing/.
