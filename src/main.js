import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Media } from '@capacitor-community/media';

const $ = id => document.getElementById(id);
const DEFAULT_ENDPOINT = 'https://flux-image-api.forma-cloud.workers.dev';
const PC_ENDPOINT_KEY = 'flux-pc-model-endpoint';
const PC_TOKEN_KEY = 'flux-pc-model-token';
const LEGACY_MODEL_CLEANUP_KEY = 'flux-legacy-mnn-model-removed';
const PC_ENDPOINT = localStorage.getItem(PC_ENDPOINT_KEY) || '';
const PC_TOKEN = localStorage.getItem(PC_TOKEN_KEY) || '';

// The selector is a development preference, not age verification. Age-gated
// capabilities stay unavailable until a verifier and server-side enforcement
// are integrated before public release.
const CONTENT_SETTINGS = Object.freeze({
  ageRestrictionsEnabled: true,
  ageVerified: false,
  expandedModeEnabled: false,
  developmentMode: true
});
const CONTENT_MODE_STORAGE_KEY = 'flux-content-mode-preference';
function getContentModePreference() {
  return localStorage.getItem(CONTENT_MODE_STORAGE_KEY) === 'expanded' ? 'expanded' : 'standard';
}
function setContentModePreference(value) {
  const preference = value === 'expanded' ? 'expanded' : 'standard';
  localStorage.setItem(CONTENT_MODE_STORAGE_KEY, preference);
  return preference;
}
function getEffectiveContentMode() {
  if (CONTENT_SETTINGS.ageRestrictionsEnabled &&
      (!CONTENT_SETTINGS.ageVerified || !CONTENT_SETTINGS.expandedModeEnabled)) {
    return CONTENT_SETTINGS.developmentMode && getContentModePreference() === 'expanded'
      ? 'expanded-preview'
      : 'standard';
  }
  return getContentModePreference();
}
const state = {
  photo: null, photoBlob: null, photoUrl: null, originalPhoto: null, originalPhotoBlob: null, reference: null, referenceBlob: null, referenceUrl: null,
  history: [], messages: [], versions: [], endpoint: DEFAULT_ENDPOINT,
  pcEndpoint: PC_ENDPOINT, pcToken: PC_TOKEN,
  busy: false, sessionId: null, referenceForNextPhoto: false, mode: 'edit', templates: []
};
const views = ['homeView', 'editorView', 'historyView', 'settingsView'];

const DB_NAME = 'flux-local-library';
const DB_VERSION = 2;
function openLibrary() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'sessionId' });
      if (!db.objectStoreNames.contains('templates')) db.createObjectStore('templates', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function libraryRequest(mode, action) {
  const db = await openLibrary();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('projects', mode);
    const request = action(tx.objectStore('projects'));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
async function persistProject(label) {
  if (!state.photoBlob || !state.sessionId) return;
  const record = {
    sessionId: state.sessionId, imageBlob: state.photoBlob,
    originalPhotoBlob: state.originalPhotoBlob, referenceBlob: state.referenceBlob, messages: state.messages.slice(-40),
    versions: state.versions.slice(-40),
    label: label.slice(0, 100) || 'Photo edit', time: Date.now()
  };
  await libraryRequest('readwrite', store => store.put(record));
  await loadHistory();
}
async function loadHistory() {
  try {
    const records = await libraryRequest('readonly', store => store.getAll());
    state.history.forEach(item => { if (item.src) URL.revokeObjectURL(item.src); });
    state.history = records.sort((a, b) => b.time - a.time).map(record => ({
      ...record, src: URL.createObjectURL(record.imageBlob)
    }));
    renderHistory();
  } catch (error) {
    console.warn('Flux local library unavailable', error);
    toast('Could not open local edit history on this device.');
  }
}
async function clearLibrary() {
  if (!window.confirm('Delete every saved Flux project from this device? This cannot be undone.')) return;
  await libraryRequest('readwrite', store => store.clear());
  state.history.forEach(item => { if (item.src) URL.revokeObjectURL(item.src); });
  state.history = [];
  state.sessionId = null;
  renderHistory();
  toast('All local projects deleted');
}
async function deleteProject(sessionId) {
  const item = state.history.find(entry => entry.sessionId === sessionId);
  await libraryRequest('readwrite', store => store.delete(sessionId));
  if (item?.src) URL.revokeObjectURL(item.src);
  state.history = state.history.filter(entry => entry.sessionId !== sessionId);
  renderHistory();
  toast('Project deleted from this device');
}
async function reopenProject(sessionId) {
  const item = state.history.find(entry => entry.sessionId === sessionId);
  if (!item) return;
  if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
  state.sessionId = item.sessionId;
  state.photoBlob = item.imageBlob;
  state.photo = await prepareModelImage(item.imageBlob);
  state.originalPhotoBlob = item.originalPhotoBlob || item.imageBlob;
  state.originalPhoto = await prepareModelImage(state.originalPhotoBlob);
  state.photoUrl = URL.createObjectURL(item.imageBlob);
  state.referenceBlob = item.referenceBlob || null;
  state.referenceForNextPhoto = false;
  state.reference = state.referenceBlob ? await prepareModelImage(state.referenceBlob) : null;
  if (state.referenceUrl) URL.revokeObjectURL(state.referenceUrl);
  state.referenceUrl = state.referenceBlob ? URL.createObjectURL(state.referenceBlob) : null;
  state.messages = item.messages || [];
  state.versions = item.versions || state.messages.filter(message => Number.isInteger(message.versionIndex) && message.imageBlob).map(message => ({ blob: message.imageBlob, prompt: message.text, createdAt: item.time }));
  $('promptInput').value = '';
  $('mainImage').src = state.photoUrl;
  $('mainImage').classList.remove('hidden');
  $('emptyCanvas').classList.add('hidden');
  $('saveBtn').disabled = false;
  if (state.referenceUrl) {
    $('referenceThumb').src = state.referenceUrl;
    $('referenceStrip').classList.remove('hidden');
  } else $('referenceStrip').classList.add('hidden');
  renderMessages(); updateSend(); show('editorView');
}


async function templateRequest(mode, action) {
  const db = await openLibrary();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('templates', mode);
    const request = action(tx.objectStore('templates'));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
async function loadTemplates() {
  try {
    state.templates = (await templateRequest('readonly', store => store.getAll())).sort((a,b)=>b.created-a.created);
    renderTemplates();
  } catch (error) { console.warn('Could not load templates', error); }
}
function renderTemplates() {
  const list = $('templatesList'); if (!list) return;
  list.innerHTML = state.templates.map(t => '<article class="template-card"><img src="' + URL.createObjectURL(t.imageBlob) + '" alt=""><div><b>' + escapeHtml(t.name) + '</b><small>' + new Date(t.created).toLocaleDateString() + '</small><div class="template-actions"><button class="secondary-btn" data-use-template="' + t.id + '">Use template</button><button class="danger-btn" data-delete-template="' + t.id + '">Delete</button></div></div></article>').join('');
  $('templatesEmpty').classList.toggle('hidden', state.templates.length > 0);
}
async function saveAsTemplate() {
  if (!state.photoBlob) return toast('Generate or edit an image first.');
  const name = window.prompt('Name this visual template:');
  if (!name || !name.trim()) return;
  await templateRequest('readwrite', store => store.put({id:crypto.randomUUID(),name:name.trim().slice(0,60),imageBlob:state.photoBlob,created:Date.now()}));
  await loadTemplates(); toast('Template saved');
}
async function useTemplate(id) {
  const t=state.templates.find(x=>x.id===id); if(!t) return;
  if(state.referenceUrl) URL.revokeObjectURL(state.referenceUrl);
  state.referenceBlob=t.imageBlob; state.reference=await prepareModelImage(t.imageBlob);
  state.referenceUrl=URL.createObjectURL(t.imageBlob);
  $('referenceThumb').src=state.referenceUrl; $('referenceStrip').classList.remove('hidden');
  state.referenceForNextPhoto=!state.sessionId || $('editorView').classList.contains('hidden');
  if (!state.photo && state.mode !== 'generate') {
    show('homeView'); toast('Template ready — choose a photo or start a new image.');
  } else {
    show('editorView'); updateSend(); toast('Template added as visual reference');
  }
}
async function deleteTemplate(id) {
  const t=state.templates.find(x=>x.id===id); if(!t) return;
  if(!window.confirm('Delete the template "'+t.name+'"?')) return;
  await templateRequest('readwrite', store=>store.delete(id)); await loadTemplates(); toast('Template deleted');
}
function startGeneration() {
  state.mode='generate'; state.photo=null; state.photoBlob=null; state.originalPhoto=null; state.originalPhotoBlob=null; state.sessionId=crypto.randomUUID(); state.messages=[]; state.versions=[];
  if(state.photoUrl) URL.revokeObjectURL(state.photoUrl); state.photoUrl=null;
  $('mainImage').classList.add('hidden'); $('emptyCanvas').classList.remove('hidden');
  $('emptyCanvas').innerHTML='<span>✳</span><b>Describe an image to create</b>';
  $('saveBtn').disabled=true; $('promptInput').value=''; $('editorTitle').textContent='Create an image';
  $('promptHint').textContent=getEffectiveContentMode()!=='standard'
    ? 'Generation runs on this device; the first use asks to download the model.'
    : 'Standard generation mode is on.';
  renderMessages(); updateSend(); show('editorView');
}

function show(id) {
  views.forEach(v => $(v).classList.toggle('hidden', v !== id));
  document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.nav === id));
}
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove('show'), 2800);
}
function escapeHtml(s) {
  return s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// FLUX.2 Klein's reference-image inputs must be smaller than 512 × 512.
// Some Android/Chromium builds intermittently fail createImageBitmap; fall back
// to the browser image decoder, then normalize every upload to a standard JPEG.
async function decodeImageSource(file) {
  try {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, cleanup: () => bitmap.close() };
  } catch (bitmapError) {
    const url = URL.createObjectURL(file);
    const image = new Image();
    try {
      image.src = url;
      await image.decode();
      return {
        source: image,
        width: image.naturalWidth,
        height: image.naturalHeight,
        cleanup: () => URL.revokeObjectURL(url)
      };
    } catch (imageError) {
      URL.revokeObjectURL(url);
      throw new Error('This photo could not be decoded. Try exporting it as a JPEG or PNG and selecting it again.');
    }
  }
}

async function prepareModelImage(file) {
  const decoded = await decodeImageSource(file);
  try {
    const scale = Math.min(1, 511 / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Could not prepare this image on this device.');
    ctx.drawImage(decoded.source, 0, 0, width, height);
    const blob = await new Promise((resolve, reject) =>
      canvas.toBlob(result => result ? resolve(result) : reject(new Error('Could not prepare this image.')), 'image/jpeg', 0.92)
    );
    return new File([blob], 'flux-input.jpg', { type: 'image/jpeg' });
  } finally {
    decoded.cleanup();
  }
}

async function pick(file, isReference = false) {
  if (!file) return;
  if (!file.type.startsWith('image/')) { toast('Please choose an image file.'); return; }
  toast('Preparing image…');
  try {
    const modelFile = await prepareModelImage(file);
    const previewUrl = URL.createObjectURL(file);
    if (isReference) {
      if (state.referenceUrl) URL.revokeObjectURL(state.referenceUrl);
      state.reference = modelFile; state.referenceBlob = file; state.referenceUrl = previewUrl;
      state.referenceForNextPhoto = !state.sessionId || $('editorView').classList.contains('hidden');
      $('referenceThumb').src = previewUrl;
      $('referenceStrip').classList.remove('hidden');
      if (state.sessionId && !state.referenceForNextPhoto) await saveHistory('Reference updated');
    } else {
      if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
      if (state.sessionId && !state.referenceForNextPhoto) {
        state.reference = null; state.referenceBlob = null;
        if (state.referenceUrl) URL.revokeObjectURL(state.referenceUrl);
        state.referenceUrl = null; $('referenceStrip').classList.add('hidden');
      }
      state.referenceForNextPhoto = false;
      state.photo = modelFile; state.photoBlob = file; state.originalPhoto = modelFile; state.originalPhotoBlob = file; state.photoUrl = previewUrl; state.mode = 'edit';
      state.sessionId = crypto.randomUUID();
      state.messages = []; state.versions = [];
      $('promptInput').value = '';
      $('mainImage').src = previewUrl;
      $('mainImage').classList.remove('hidden');
      $('emptyCanvas').classList.add('hidden');
      $('saveBtn').disabled = false;
      renderMessages(); show('editorView');
      await saveHistory('New project');
    }
    updateSend();
    $('toast').classList.remove('show');
  } catch (error) {
    toast(error.message || 'This image could not be opened. Try a JPEG or PNG.');
  }
}

async function getOutputDimensions(file) {
  if (!file) return { width: 1024, height: 1024 };
  const decoded = await decodeImageSource(file);
  try {
    const scale = Math.min(1, 1024 / Math.max(decoded.width, decoded.height));
    const round16 = value => Math.max(256, Math.round(value / 16) * 16);
    return { width: round16(decoded.width * scale), height: round16(decoded.height * scale) };
  } finally {
    decoded.cleanup();
  }
}

function updateSend() {
  $('sendBtn').disabled = (!state.photo && state.mode !== 'generate') || !$('promptInput').value.trim() || state.busy;
}
function renderMessages() {
  $('conversation').innerHTML = state.messages.map(m => {
    const isUser = m.role === 'user';
    const version = Number.isInteger(m.versionIndex) ? state.versions[m.versionIndex] : null;
    const image = version?.blob ? '<div class="result-version"><img class="result-image" src="' + URL.createObjectURL(version.blob) + '" alt="Flux edit result"><button class="result-download" data-download-version="' + m.versionIndex + '">↓ Download image</button></div>' : '';
    return '<div class="message ' + (isUser ? 'user' : '') + '"><span class="tag">' + (isUser ? 'YOU' : 'FLUX') + '</span>' + image + escapeHtml(m.text) + '</div>';
  }).join('');
}
function renderHistory() {
  $('historyList').innerHTML = state.history.map(x =>
    '<div class="history-item"><button class="history-open" data-open="' + x.sessionId + '" aria-label="Reopen ' + escapeHtml(x.label) + '"><img src="' + x.src + '" alt=""><span><b>' +
    escapeHtml(x.label) + '</b><small>' + new Date(x.time).toLocaleString() + '</small></span></button><button class="history-delete" data-delete="' + x.sessionId + '" aria-label="Delete project">×</button></div>'
  ).join('');
  $('historyEmpty').classList.toggle('hidden', state.history.length > 0);
}
async function saveHistory(label) {
  try { await persistProject(label); }
  catch (error) { console.warn('Could not save Flux project', error); toast('Edit complete, but local history could not be saved.'); }
}
async function applyGeneratedImage(blob, prompt, { localOnly = false } = {}) {
  const fromText = state.mode === 'generate';
  const previewUrl = URL.createObjectURL(blob);
  const modelFile = await prepareModelImage(new File([blob], 'flux-result.png', { type: blob.type || 'image/png' }));
  if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
  state.photo = modelFile; state.photoBlob = blob; state.photoUrl = previewUrl; state.mode = 'edit';
  const versionIndex = state.versions.length;
  state.versions.push({ blob, prompt, createdAt: Date.now(), localOnly });
  $('emptyCanvas').classList.add('hidden'); $('mainImage').classList.remove('hidden'); $('editorTitle').textContent = 'Your canvas'; $('promptHint').textContent = 'Your next instruction builds on this result.'; $('saveBtn').disabled = false;
  $('mainImage').src = previewUrl;
  state.messages.push({ role: 'assistant', text: (fromText ? 'Image complete.' : 'Edit complete.') + ' Your next instruction will build on this result.', versionIndex });
  await saveHistory(prompt);
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not prepare an image for the PC model.'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.readAsDataURL(file);
  });
}

function pcModelSettings() {
  const endpoint = $('pcModelEndpoint')?.value.trim().replace(/\/+$/, '') || '';
  const token = $('pcModelToken')?.value.trim() || '';
  if (!endpoint || !token) throw new Error('Enter the PC server HTTPS address and token in Settings.');
  let parsed;
  try { parsed = new URL(endpoint); }
  catch { throw new Error('Enter a valid PC server HTTPS address.'); }
  if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(parsed.hostname)) {
    throw new Error('The PC server address must use HTTPS.');
  }
  if (!['localhost', '127.0.0.1'].includes(parsed.hostname) &&
      !parsed.hostname.endsWith('.trycloudflare.com') &&
      !parsed.hostname.endsWith('.ts.net')) {
    throw new Error('Use the HTTPS address printed by Cloudflare Tunnel.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error('Enter only the PC server address, without a path or extra URL parameters.');
  }
  state.pcEndpoint = endpoint;
  state.pcToken = token;
  localStorage.setItem(PC_ENDPOINT_KEY, endpoint);
  localStorage.setItem(PC_TOKEN_KEY, token);
  return { endpoint, token };
}

async function checkPcModel() {
  const { endpoint, token } = pcModelSettings();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(endpoint + '/health', {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
      signal: controller.signal
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(result.error || 'PC model server is offline or not ready. Nothing was sent to Cloudflare AI.');
    }
    if (result.status !== 'online') {
      throw new Error('PC model server is not ready. Nothing was sent to Cloudflare AI.');
    }
    return result;
  } catch (error) {
    if (error instanceof TypeError || error.name === 'AbortError') {
      throw new Error('PC model server is offline or unreachable. Nothing was sent to Cloudflare AI.');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function generateOnPc(prompt, isEdit) {
  const server = await checkPcModel();
  const { endpoint, token } = pcModelSettings();
  const images = [];
  if (isEdit && state.photo) images.push(await readFileAsBase64(state.photo));
  if (state.reference) images.push(await readFileAsBase64(state.reference));
  const dimensions = isEdit
    ? await getOutputDimensions(state.originalPhotoBlob || state.photoBlob)
    : { width: 512, height: 512 };
  const response = await fetch(endpoint + (isEdit ? '/api/edit' : '/api/generate'), {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ prompt, images, ...dimensions })
  }).catch(() => {
    throw new Error('The PC server disconnected. The request was not sent to Cloudflare AI.');
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((result.error || 'The PC model could not complete the request.') + ' Nothing was sent to Cloudflare AI.');
  if (!result.imageBase64) throw new Error('The PC model finished without returning an image.');
  const blob = await fetch('data:' + (result.mimeType || 'image/png') + ';base64,' + result.imageBase64)
    .then(imageResponse => imageResponse.blob());
  return { blob, model: server.model || 'PC model' };
}

async function send() {
  const prompt = $('promptInput').value.trim();
  if (!prompt || (!state.photo && state.mode !== 'generate') || state.busy) return;
  const selectedLocalMode = getContentModePreference() === 'expanded';
  const localPcMode = selectedLocalMode &&
    getEffectiveContentMode() !== 'standard';
  if (selectedLocalMode && !localPcMode) {
    state.messages.push({ role: 'user', text: prompt, localOnly: true }, {
      role: 'assistant',
      text: 'PC model mode is unavailable under the current access settings. Nothing was sent to Cloudflare AI.'
    });
    renderMessages(); $('promptInput').value = ''; updateSend(); await saveHistory(prompt); return;
  }
  const editingLocalOnlyResult = state.mode !== 'generate' && state.versions.at(-1)?.localOnly;
  if (editingLocalOnlyResult && !localPcMode && !window.confirm('Standard photo editing sends this locally generated image and your instruction to Cloudflare. Continue?')) return;
  if (!localPcMode && !state.endpoint) {
    state.messages.push({ role: 'user', text: prompt }, {
      role: 'assistant',
      text: 'Connect your Flux editing service in Settings before sending. Your photo has not been uploaded.'
    });
    renderMessages(); $('promptInput').value = ''; updateSend(); await saveHistory(prompt); return;
  }

  const previousInstructions = state.messages.filter(m => m.role === 'user' && !m.localOnly).map(m => m.text);
  state.messages.push({ role: 'user', text: prompt, localOnly: localPcMode });
  state.busy = true; updateSend(); renderMessages();
  $('sendBtn').textContent = 'Working…';
  await saveHistory(prompt);

  try {
  if (localPcMode) {
    const isGenerate = state.mode === 'generate';
    const { blob, model } = await generateOnPc(prompt, state.mode !== 'generate');
    await applyGeneratedImage(blob, prompt, { localOnly: true });
    toast((isGenerate ? 'Generated' : 'Edited') + ' on your PC · ' + model);
    return;
  }
  const form = new FormData();
  if (state.mode !== 'generate') form.append('image', state.photo, 'flux-source.png');
  if (state.reference) form.append('reference', state.reference, 'flux-reference.png');
  if (state.mode !== 'generate' && state.originalPhoto) {
    form.append('originalImage', state.originalPhoto, 'flux-original.png');
  }
  const dimensions = state.mode === 'generate' ? { width: 1024, height: 1024 } : await getOutputDimensions(state.originalPhotoBlob || state.photoBlob);
  form.append('width', String(dimensions.width));
  form.append('height', String(dimensions.height));
  form.append('prompt', prompt);
  form.append('sessionId', state.sessionId || (state.sessionId = crypto.randomUUID()));
  form.append('previousInstructions', JSON.stringify(previousInstructions));

    const route = state.mode === 'generate' ? '/api/generate' : '/api/edit';
    const response = await fetch(state.endpoint.replace(/\/$/, '') + route, { method: 'POST', body: form });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const messages = {
        OUT_OF_NEURONS: 'Flux has run out of its available AI processing allowance. Please try again when the allowance resets.',
        GENERATION_DISALLOWED: "This request couldn't be generated because it was blocked by the AI provider's safety system. Try changing your prompt.",
        REFERENCE_IMAGE_REJECTED: "The reference image couldn't be used. Try another image.",
        REFERENCE_IMAGE_TOO_LARGE: 'The reference image is too large. Choose a smaller image.',
        INVALID_IMAGE: 'This image format isn’t supported. Use JPEG, PNG, or WebP.',
        IMAGE_TOO_LARGE: 'This image is too large to process. Choose a smaller image.',
        RATE_LIMITED: "You're editing too quickly. Please wait a moment.",
        MODEL_UNAVAILABLE: 'The image model is temporarily unavailable. Please try again later.',
        EMPTY_GENERATION: "The model finished processing but didn't return an image. Please try again.",
        PROMPT_TOO_LONG: 'Your instructions are too long. Shorten your prompt to 1,200 characters or fewer.',
        PROMPT_REQUIRED: 'Please enter an instruction.'
      };
      throw new Error(messages[data.code] || data.error || 'Flux could not complete the request. Please try again.');
    }
    if (!data.imageBase64) throw new Error("The model finished processing but didn't return an image.");
    const blob = await fetch('data:' + (data.mimeType || 'image/png') + ';base64,' + data.imageBase64).then(r => r.blob());
    await applyGeneratedImage(blob, prompt);
    toast('Edit complete');
  } catch (error) {
    const message = error instanceof TypeError
      ? (localPcMode ? "The PC model server could not be reached. Nothing was sent to Cloudflare AI." : "Flux couldn't connect to its image service. Check your internet connection.")
      : error.message;
    state.messages.push({ role: 'assistant', text: 'Could not complete the ' + (state.mode === 'generate' ? 'generation: ' : 'edit: ') + message });
    await saveHistory(prompt);
  } finally {
    state.busy = false; $('sendBtn').textContent = 'Send ↗';
    $('promptInput').value = ''; renderMessages(); updateSend();
  }
}

// Android's native picker decodes gallery formats such as HEIC and returns
// a normalized JPEG. This avoids relying on the Android WebView image decoder.
async function pickWithNativeCamera(source, isReference = false) {
  try {
    const photo = await Camera.getPhoto({
      quality: 96,
      allowEditing: false,
      correctOrientation: true,
      resultType: CameraResultType.Base64,
      source,
      format: 'jpeg',
      width: 4096,
      height: 4096,
      webUseInput: false
    });
    if (!photo.base64String) throw new Error('Android did not return photo data.');
    const binary = atob(photo.base64String);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const jpeg = new File([new Blob([bytes], { type: 'image/jpeg' })],
      'flux-native-photo.jpg', { type: 'image/jpeg', lastModified: Date.now() });
    await pick(jpeg, isReference);
  } catch (error) {
    if (error?.message && /cancel/i.test(error.message)) return;
    toast('Could not import photo: ' + (error?.message || 'Please try another image.'));
  }
}

$('choosePhoto').onclick = () => Capacitor.isNativePlatform()
  ? pickWithNativeCamera(CameraSource.Photos)
  : $('photoPicker').click();
$('cameraBtn').onclick = () => Capacitor.isNativePlatform()
  ? pickWithNativeCamera(CameraSource.Camera)
  : $('cameraPicker').click();
$('referenceBtn').onclick = () => Capacitor.isNativePlatform()
  ? pickWithNativeCamera(CameraSource.Photos, true)
  : $('referencePicker').click();
$('addReferenceInline').onclick = () => Capacitor.isNativePlatform()
  ? pickWithNativeCamera(CameraSource.Photos, true)
  : $('referencePicker').click();
$('photoPicker').onchange = e => { pick(e.target.files[0]); e.target.value = ''; };
$('cameraPicker').onchange = e => { pick(e.target.files[0]); e.target.value = ''; };
$('referencePicker').onchange = e => { pick(e.target.files[0], true); e.target.value = ''; };
$('removeReference').onclick = () => {
  state.reference = null; state.referenceBlob = null; state.referenceForNextPhoto = false;
  if (state.referenceUrl) URL.revokeObjectURL(state.referenceUrl);
  state.referenceUrl = null; $('referenceStrip').classList.add('hidden');
  if (state.sessionId) saveHistory('Reference removed');
};
$('promptInput').oninput = updateSend;
$('sendBtn').onclick = send;
$('saveTemplateBtn').onclick = saveAsTemplate;
$('generateBtn').onclick = startGeneration;
$('templatesBtn').onclick = async () => { await loadTemplates(); show('templatesView'); };
$('templatesList').onclick = async e => { const u=e.target.closest('[data-use-template]'); const d=e.target.closest('[data-delete-template]'); if(u) await useTemplate(u.dataset.useTemplate); if(d) await deleteTemplate(d.dataset.deleteTemplate); };
async function saveImageToGallery(blob, preferredName = 'Flux-edit') {
  const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/webp' ? 'webp' : 'png';
  const filename = preferredName.replace(/[^a-zA-Z0-9-_]/g, '-') + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.' + extension;
  if (Capacitor.isNativePlatform()) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = ''; for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const dataUrl = 'data:' + (blob.type || 'image/png') + ';base64,' + btoa(binary);
    let albums = (await Media.getAlbums()).albums || [];
    let album = albums.find(item => item.name === 'Flux');
    if (!album) {
      await Media.createAlbum({ name: 'Flux' });
      albums = (await Media.getAlbums()).albums || [];
      album = albums.find(item => item.name === 'Flux');
    }
    if (!album?.identifier) throw new Error('Could not access the Flux gallery album.');
    await Media.savePhoto({ path: dataUrl, albumIdentifier: album.identifier, fileName: filename.replace(/\\.[^.]+$/, '') });
    toast('Saved to your gallery · Flux album');
    return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  toast('Saving image…');
}
$('saveBtn').onclick = async () => {
  if (!state.photoBlob) return;
  $('saveBtn').disabled = true;
  try { await saveImageToGallery(state.photoBlob); }
  catch (error) { toast('Could not save to gallery: ' + (error.message || 'Please try again.')); }
  finally { $('saveBtn').disabled = false; }
};
$('conversation').onclick = async event => {
  const button = event.target.closest('[data-download-version]');
  if (!button) return;
  const version = state.versions[Number(button.dataset.downloadVersion)];
  if (!version?.blob) return;
  button.disabled = true;
  try { await saveImageToGallery(version.blob, 'Flux-version-' + (Number(button.dataset.downloadVersion) + 1)); }
  catch (error) { toast('Could not save image: ' + (error.message || 'Please try again.')); }
  finally { button.disabled = false; }
};
$('backBtn').onclick = () => show('homeView');
$('historyBtn').onclick = async () => { await loadHistory(); show('historyView'); };
$('historyList').onclick = async event => {
  const openButton = event.target.closest('[data-open]');
  const deleteButton = event.target.closest('[data-delete]');
  try {
    if (openButton) await reopenProject(openButton.dataset.open);
    if (deleteButton) await deleteProject(deleteButton.dataset.delete);
  } catch (error) { toast('Could not open that project: ' + error.message); }
};
$('settingsBtn').onclick = () => { show('settingsView'); };
const contentModeSlider = $('contentModeSlider');
const contentModeValue = $('contentModeValue');
const contentModeStatus = $('contentModeStatus');
function mountPcModelSettings() {
  const modeCard = contentModeStatus?.closest('.content-mode-card');
  if (!modeCard || $('pcModelSettings')) return;
  const heading = modeCard.querySelector('b');
  const description = modeCard.querySelector('p');
  const modeLabel = modeCard.querySelector('.content-mode-label span');
  if (heading) heading.textContent = 'PC model';
  if (description) description.textContent =
    'Expanded requests use OmniGen2 on your PC through a temporary Cloudflare Tunnel. Cloudflare relays the connection but does not run the AI model. If the PC server is offline, Flux will not send the prompt or image to Cloudflare AI. Use only images of consenting adults; never sexualize minors or real people without their explicit consent.';
  if (modeLabel) modeLabel.textContent = 'Use PC model for expanded requests';
  contentModeSlider?.setAttribute('aria-label', 'Use PC model for expanded requests');
  modeCard.querySelector('.model-actions')?.remove();

  const card = document.createElement('div');
  card.id = 'pcModelSettings';
  card.className = 'info-card pc-model-settings';
  card.innerHTML = '<b>PC connection</b>' +
    '<label for="pcModelEndpoint">Temporary HTTPS tunnel address</label>' +
    '<input id="pcModelEndpoint" type="url" inputmode="url" autocomplete="url" placeholder="https://random-words.trycloudflare.com"/>' +
    '<label for="pcModelToken">Server token</label>' +
    '<input id="pcModelToken" type="password" autocomplete="current-password" placeholder="Paste the token from server.token"/>' +
    '<div class="model-actions"><button id="savePcModelSettings" class="secondary-btn">Save PC settings</button>' +
    '<button id="testPcModel" class="secondary-btn">Test PC connection</button></div>' +
    '<p id="pcModelStatus" class="endpoint-status" aria-live="polite">Start launch.bat, then enter the trycloudflare.com URL and server token.</p>';
  modeCard.after(card);
  $('pcModelEndpoint').value = state.pcEndpoint;
  $('pcModelToken').value = state.pcToken;
  $('savePcModelSettings').onclick = () => {
    try {
      pcModelSettings();
      $('pcModelStatus').textContent = 'PC settings saved on this device.';
      $('pcModelStatus').dataset.state = 'success';
    } catch (error) {
      $('pcModelStatus').textContent = error.message;
      $('pcModelStatus').dataset.state = 'error';
    }
  };
  $('testPcModel').onclick = async () => {
    const status = $('pcModelStatus');
    status.textContent = 'Checking your PC model server…';
    status.dataset.state = 'loading';
    $('testPcModel').disabled = true;
    try {
      const result = await checkPcModel();
      status.textContent = 'PC connected · ' + result.model + (result.busy ? ' · currently processing' : ' · ready');
      status.dataset.state = 'success';
    } catch (error) {
      status.textContent = error.message;
      status.dataset.state = 'error';
    } finally {
      $('testPcModel').disabled = false;
    }
  };
}
function renderContentModeSettings() {
  if (!contentModeSlider || !contentModeValue || !contentModeStatus) return;
  const preference = getContentModePreference();
  contentModeSlider.value = preference === 'expanded' ? '1' : '0';
  contentModeValue.textContent = preference === 'expanded' ? 'PC model' : 'Standard';
  const effectiveMode = getEffectiveContentMode();
  contentModeStatus.textContent = effectiveMode !== 'standard'
    ? 'Expanded edits and generations use the PC model through the temporary Cloudflare Tunnel. Configure its HTTPS address and token below.'
    : 'Standard edits and generations use the hosted Cloudflare service.';
}
if (contentModeSlider) {
  contentModeSlider.addEventListener('input', () => {
    const preference = setContentModePreference(contentModeSlider.value === '1' ? 'expanded' : 'standard');
    contentModeValue.textContent = preference === 'expanded' ? 'PC model' : 'Standard';
    if (state.mode === 'generate') {
      $('promptHint').textContent=preference === 'expanded'
        ? 'Expanded generation uses your PC model server.'
        : 'Standard generation mode is on.';
    }
    renderContentModeSettings();
  });
  renderContentModeSettings();
}
mountPcModelSettings();
$('testEndpoint').onclick = async () => {
  const endpoint = DEFAULT_ENDPOINT;
  const status = $('endpointStatus');
  if (!endpoint) { status.textContent = 'Enter your Worker URL first.'; status.dataset.state = 'error'; return; }
  status.textContent = 'Checking your editing service…'; status.dataset.state = 'loading';
  $('testEndpoint').disabled = true;
  try {
    const response = await fetch(endpoint + '/', { method: 'GET' });
    const data = await response.json();
    if (!response.ok || data.status !== 'online' || data.aiConfigured !== true) throw new Error(data.error || (data.aiConfigured === false ? 'Flux’s hosted image service is missing its AI connection.' : 'Unexpected response from service.'));
    status.textContent = 'Flux service connected · AI ready · Model: ' + data.model;
    status.dataset.state = 'success';
  } catch (error) {
    status.textContent = 'Flux could not reach its hosted editing service: ' + error.message;
    status.dataset.state = 'error';
  } finally {
    $('testEndpoint').disabled = false;
  }
};
$('clearLibrary').onclick = async () => { try { await clearLibrary(); } catch (error) { toast('Could not clear local projects: ' + error.message); } };

document.querySelectorAll('[data-home]').forEach(b => b.onclick = () => show('homeView'));
document.querySelectorAll('.nav-item').forEach(b => b.onclick = () => show(b.dataset.nav));
if (Capacitor.isNativePlatform()) document.body.classList.add('native-app');
show('homeView'); loadHistory(); loadTemplates();

async function removeLegacyPhoneModel() {
  if (!Capacitor.isNativePlatform() || localStorage.getItem(LEGACY_MODEL_CLEANUP_KEY)) return;
  try {
    await Filesystem.rmdir({
      path: 'models/sd15-512-general-int8-v1',
      directory: Directory.Data,
      recursive: true
    });
  } catch (error) {
    if (!/does not exist|no such file|not found/i.test(error?.message || '')) {
      throw new Error('Could not remove the old on-device model: ' + (error?.message || 'unknown file error'));
    }
  }
  localStorage.setItem(LEGACY_MODEL_CLEANUP_KEY, 'true');
}

removeLegacyPhoneModel().catch(error => {
  console.error('Could not remove the retired on-device model', error);
  if (contentModeStatus) contentModeStatus.textContent = error.message;
});
