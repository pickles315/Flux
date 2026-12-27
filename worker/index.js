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
      if (!success) return json({ error: "Too many edits in a short time. Please wait a minute and try again." }, 429, origin);
    }

    let incoming;
    try {
      incoming = await request.formData();
    } catch {
      return json({ error: "Please upload an image and an edit instruction." }, 400, origin);
    }

    const isGenerate = url.pathname === "/api/generate";
    const image = incoming.get("image");
    const reference = incoming.get("reference");
    const prompt = String(incoming.get("prompt") || "").trim();
    const previous = String(incoming.get("previousInstructions") || "[]");
    if (!isGenerate && !validImage(image)) {
      return json({ error: "The main image must be a JPEG, PNG, or WebP under 4 MB. Flux prepares images to fit the model's input size." }, 400, origin);
    }
    if (reference && !validImage(reference)) {
      return json({ error: "The reference image must be a JPEG, PNG, or WebP under 4 MB." }, 400, origin);
    }
    if (!prompt || prompt.length > 1200) {
      return json({ error: "Please enter an edit instruction (up to 1,200 characters)." }, 400, origin);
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
    const fullPrompt = (isGenerate ? "Create a brand-new image from this description. " : continuity + "Newest edit instruction: ") + prompt +
      (isGenerate ? (reference ? " Use the supplied reference image as a guide for visual style, lighting, colour palette, and atmosphere, but create a new subject and composition." : "") :
      (reference ? " Use input image 1 as the visual reference for the requested changes; edit input image 0 as the base photo. Preserve the base photo's subject and composition except where the instruction asks for a change." :
      " Edit input image 0. Preserve the subject, identity, and composition except where the instruction asks for a change."));

    const modelInput = new FormData();
    modelInput.append("prompt", fullPrompt);
    if (isGenerate) { if (reference) modelInput.append("input_image_0", reference, "template." + reference.type.split("/")[1]); }
    else { modelInput.append("input_image_0", image, "source." + image.type.split("/")[1]); if (reference) modelInput.append("input_image_1", reference, "reference." + reference.type.split("/")[1]); }
    modelInput.append("width", "1024");
    modelInput.append("height", "1024");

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
        return json({ error: "Cloudflare's image model did not return an image. The service may be temporarily unavailable; please try again." }, 502, origin);
      }
      return json({ imageBase64: image, mimeType: "image/png", model: MODEL }, 200, origin);
    } catch (error) {
      console.error("Flux image edit failed", error);
      return json({ error: "The image service is temporarily unavailable or its free daily allowance has been reached. Please try again later." }, 503, origin);
    }
  },
};
