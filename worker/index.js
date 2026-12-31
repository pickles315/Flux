const MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function json(data, status = 200, origin = "*") {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "POST, GET, OPTIONS",
      "access-control-allow-headers": "content-type",
      "cache-control": "no-store",
      "vary": "Origin",
    },
  });
}

function buildEditGuidance(prompt, isGenerate, hasReference) {
  if (isGenerate) return ' QUALITY GUIDANCE: create a coherent composition with natural lighting, believable materials, consistent perspective, clean anatomy, and fine detail. Avoid accidental text, duplicated objects, warped geometry, and clutter.' + (hasReference ? ' Use the reference for requested visual direction only; do not copy unrelated subjects or layout.' : '');
  const p = prompt.toLowerCase();
  let g = ' QUALITY GUIDANCE: perform a controlled photo edit, not a fresh recreation. Respect source camera angle, perspective, framing, proportions, and lighting. Keep textures and edges natural; avoid blur, plastic skin, oversharpening, halos, duplicated details, warped shapes, and invented text. Preserve all unmentioned objects and background details.';
  if (/background|backdrop|location|environment|scenery|replace the scene|change the scene/.test(p)) g += ' Keep the foreground subject and silhouette intact while changing only the requested background; blend boundaries and lighting naturally.';
  if (/hair|hairstyle|clothes|outfit|shirt|jacket|dress|makeup|glasses|hat/.test(p)) g += ' Apply appearance changes only to the feature or clothing explicitly named. Do not make secondary changes to face, hair, expression, pose, or other clothing.';
  if (/face|facial|eye|eyes|iris|pupil|eyelash|eyelashes|eyebrow|eyebrows|brow|hair|hairstyle|hairline|strand|skin texture/.test(p)) g += " For requested facial, eye, or hair edits, render crisp, natural fine detail such as realistic skin texture, distinct iris and lash detail, and individual hair strands. Preserve the subject's identity, face shape, feature size and spacing, head and body proportions, expression, age appearance, and hairline/silhouette unless the instruction explicitly requests a change. Avoid beautification, proportion shifts, duplicated features, and artificial texture.";
  if (/remove|erase|delete|add|insert|replace|object|person/.test(p)) g += ' Change only the specifically named object(s); preserve nearby objects, hands, faces, and scene geometry.';
  if (/light|lighting|shadow|sunset|sunrise|night|daytime|brighten|darken/.test(p)) g += ' Adjust illumination and shadows consistently without changing identity, facial structure, hairstyle, or object placement.';
  if (hasReference) g += ' Use the reference only for requested attributes; do not transfer its people, face, pose, or unrelated composition.';
  return g;
}

function validImage(file) {
  return file instanceof File &&
    ALLOWED_TYPES.has(file.type) &&
    file.size > 0 &&
    file.size <= MAX_IMAGE_BYTES;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "*";
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "POST, GET, OPTIONS",
          "access-control-allow-headers": "content-type",
          "access-control-max-age": "86400",
        },
      });
    }

    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/") {
      return json({ name: "Flux Image API", status: env.AI ? "online" : "misconfigured", aiConfigured: Boolean(env.AI), rateLimitConfigured: Boolean(env.EDIT_LIMITER), model: MODEL }, env.AI ? 200 : 503, origin);
    }
    if (request.method !== "POST" || !["/api/edit", "/api/generate"].includes(url.pathname)) {
      return json({ error: "Not found" }, 404, origin);
    }
    if (!env.AI) return json({ error: "Image model binding is not configured." }, 503, origin);

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (env.EDIT_LIMITER) {
      const { success } = await env.EDIT_LIMITER.limit({ key: ip });
      if (!success) return json({ code: "RATE_LIMITED", error: "You're editing too quickly. Please wait a moment.", retryable: true }, 429, origin);
    }

    let incoming;
    try {
      incoming = await request.formData();
    } catch {
      return json({ error: "Please upload an image and an edit instruction." }, 400, origin);
    }

    const isGenerate = url.pathname === "/api/generate";
    const allowMatureContent = isGenerate && incoming.get("allowMatureContent") === "true";
    const image = incoming.get("image");
    const reference = incoming.get("reference");
    const originalImage = incoming.get("originalImage");
    const prompt = String(incoming.get("prompt") || "").trim();
    const previous = String(incoming.get("previousInstructions") || "[]");
    if (allowMatureContent && reference) {
      return json({ code: "MATURE_REFERENCE_BLOCKED", error: "Remove the reference image before generating mature content." }, 400, origin);
    }
    if (!isGenerate && !validImage(image)) {
      return json({ code: image instanceof File && image.size > MAX_IMAGE_BYTES ? "IMAGE_TOO_LARGE" : "INVALID_IMAGE", error: image instanceof File && image.size > MAX_IMAGE_BYTES ? "This image is too large to process. Choose a smaller image." : "This image format isn't supported. Use JPEG, PNG, or WebP." }, 400, origin);
    }
    if (originalImage && !validImage(originalImage)) {
      return json({ code: "ORIGINAL_IMAGE_REJECTED", error: "The original photo reference couldn't be used. Please reopen the project or choose the photo again." }, 400, origin);
    }
    if (reference && !validImage(reference)) {
      return json({ code: reference instanceof File && reference.size > MAX_IMAGE_BYTES ? "REFERENCE_IMAGE_TOO_LARGE" : "REFERENCE_IMAGE_REJECTED", error: reference instanceof File && reference.size > MAX_IMAGE_BYTES ? "The reference image is too large. Choose a smaller image." : "The reference image couldn't be used. Try another JPEG, PNG, or WebP image." }, 400, origin);
    }
    if (!prompt || prompt.length > 1200) {
      return json({ code: prompt.length > 1200 ? "PROMPT_TOO_LONG" : "PROMPT_REQUIRED", error: prompt.length > 1200 ? "Your instructions are too long. Shorten your prompt to 1,200 characters or fewer." : "Please enter an instruction." }, 400, origin);
    }

    let prior = [];
    try {
      const parsed = JSON.parse(previous);
      if (Array.isArray(parsed)) prior = parsed.filter(x => typeof x === "string").slice(-5);
    } catch {}
    const continuity = prior.length
      ? "This is a continued edit of the same image. Earlier instructions in order: " +
        prior.map((x, i) => (i + 1) + ". " + x).join(" ") +
        " Apply the newest instruction while preserving earlier requested changes unless the newest instruction explicitly changes them. "
      : "";
    const identityIndex = reference ? "2" : "1";
    const identityProtection = isGenerate ? "" : originalImage
      ? ` STRICT PHOTO-EDITING CONSTRAINT: input image ${identityIndex} is the original identity reference; input image 0 is the current edit and must remain the visual base. Treat this as a precise localized edit, not a re-generation. Keep the person's face recognizably identical to the source: exact face shape, facial proportions, eyes (shape, colour, spacing), brows, nose, lips, skin tone, age appearance, and expression. Preserve the existing hairstyle exactly: hairline, part, length, silhouette, texture, curl pattern, strands, volume, and colour. Never alter hair or facial features unless the user's latest instruction explicitly asks for that specific change. Do not apply beauty retouching, face enhancement, smoothing, symmetry correction, or stylistic reinterpretation. Change only the requested area; keep all pixels/details outside it as close to the current base image as possible. If an edit conflicts with identity preservation, prioritize identity and make the smallest possible change. Maintain all prior user-requested changes.`
      : " STRICTLY preserve the person's same face and hairstyle, including hairline, part, length, texture, colour, facial proportions, eyes, brows, nose, lips, skin tone, and expression. Treat this as a localized edit; change only what the user explicitly asks for and leave all other appearance untouched.";
    const matureGuidance = allowMatureContent
      ? " MATURE GENERATION PREVIEW: when requested, allow adult nudity and sensual themes involving fictional subjects who are unmistakably adults aged 25 or older. Do not depict minors, young-looking or age-ambiguous people, identifiable real people, public figures, coercion, or non-consensual scenarios. This preference does not override the image provider's safety rules."
      : "";
    const fullPrompt = (isGenerate ? "Create a brand-new image from this description. " : continuity + "Newest edit instruction: ") + prompt +
      (isGenerate ? (reference ? " Use the supplied reference image as a guide for visual style, lighting, colour palette, and atmosphere, but create a new subject and composition." : "") :
      (reference ? " Use input image 1 as a visual guide only; edit input image 0 as the base photo. Do not copy the reference person's identity. Preserve the base photo's subject and composition except where the instruction asks for a change." :
      " Edit input image 0. Preserve the subject, identity, and composition except where the instruction asks for a change.")) + buildEditGuidance(prompt, isGenerate, Boolean(reference)) + identityProtection + matureGuidance;

    const modelInput = new FormData();
    modelInput.append("prompt", fullPrompt);
    if (isGenerate) { if (reference) modelInput.append("input_image_0", reference, "template." + reference.type.split("/")[1]); }
    else {
      modelInput.append("input_image_0", image, "source." + image.type.split("/")[1]);
      if (reference) modelInput.append("input_image_1", reference, "reference." + reference.type.split("/")[1]);
      if (originalImage) modelInput.append(reference ? "input_image_2" : "input_image_1", originalImage, "original." + originalImage.type.split("/")[1]);
    }
    const requestedWidth = Number(incoming.get("width"));
    const requestedHeight = Number(incoming.get("height"));
    const outputWidth = Number.isInteger(requestedWidth) && requestedWidth >= 256 && requestedWidth <= 1024 && requestedWidth % 16 === 0 ? requestedWidth : 1024;
    const outputHeight = Number.isInteger(requestedHeight) && requestedHeight >= 256 && requestedHeight <= 1024 && requestedHeight % 16 === 0 ? requestedHeight : 1024;
    modelInput.append("width", String(outputWidth));
    modelInput.append("height", String(outputHeight));

    try {
      const encoded = new Response(modelInput);
      const result = await env.AI.run(MODEL, {
        multipart: {
          body: encoded.body,
          contentType: encoded.headers.get("content-type"),
        },
      });
      // Normalize the documented { image: base64 } response and compatible
      // response wrappers. Never return a successful response without image data.
      const image = typeof result === "string" ? result :
        (result && typeof result.image === "string" ? result.image :
        (result && typeof result.imageBase64 === "string" ? result.imageBase64 : ""));
      if (!image) {
        console.error("Flux model returned no image", {
          resultType: typeof result,
          resultKeys: result && typeof result === "object" ? Object.keys(result) : [],
        });
        return json({ code: "EMPTY_GENERATION", error: "The model finished processing but didn't return an image. Please try again." }, 502, origin);
      }
      return json({ imageBase64: image, mimeType: "image/png", model: MODEL }, 200, origin);
    } catch (error) {
      console.error("Flux image edit failed", error);
      const detail = String(error?.message || error || "").toLowerCase();
      const providerCode = String(error?.code || "").toLowerCase();
      const status = Number(error?.status || error?.statusCode || 0);
      if (/neuron|daily.*(limit|allowance)|quota|exceeded.*(limit|allowance)/i.test(detail + " " + providerCode)) {
        return json({ code: "OUT_OF_NEURONS", error: "Flux has run out of its available AI processing allowance. Please try again when the allowance resets." }, 503, origin);
      }
      if (/safety|moderation|content.policy|disallowed|blocked.prompt|unsafe.prompt/i.test(detail + " " + providerCode)) {
        return json({ code: "GENERATION_DISALLOWED", error: "This request couldn't be generated because it was blocked by the AI provider's safety system. Try changing your prompt." }, 400, origin);
      }
      if (reference && /reference|input_image_1|image.*(invalid|unsupported|reject)/i.test(detail)) {
        return json({ code: "REFERENCE_IMAGE_REJECTED", error: "The reference image couldn't be used. Try another image." }, 400, origin);
      }
      if (status === 429) {
        return json({ code: "RATE_LIMITED", error: "You're editing too quickly. Please wait a moment.", retryable: true }, 429, origin);
      }
      return json({ code: "MODEL_UNAVAILABLE", error: "The image model is temporarily unavailable. Please try again later." }, 503, origin);
    }
  },
};
