import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Media } from '@capacitor-community/media';

const $ = id => document.getElementById(id);
const DEFAULT_ENDPOINT = 'https://flux-image-api.forma-cloud.workers.dev';

// Centralized content-mode settings. The selector is a development preference
// only: age-gated capabilities stay unavailable until a real verifier and
// server-side enforcement are integrated before public release.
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
  // This is a generation-only development preview, not age verification.
  if (CONTENT_SETTINGS.ageRestrictionsEnabled &&
      (!CONTENT_SETTINGS.ageVerified || !CONTENT_SETTINGS.expandedModeEnabled)) {
    return CONTENT_SETTINGS.developmentMode && getContentModePreference() === 'expanded'
      ? 'generation-preview'
      : 'standard';
  }
  return getContentModePreference();
}
const state = {
  photo: null, photoBlob: null, photoUrl: null, originalPhoto: null, originalPhotoBlob: null, reference: null, referenceBlob: null, referenceUrl: null,
  history: [], messages: [], versions: [], endpoint: DEFAULT_ENDPOINT,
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
  $('promptHint').textContent=getEffectiveContentMode()==='generation-preview'
    ? 'Mature preview is local-only and unavailable until an on-device model is installed.'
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
async function send() {
  const prompt = $('promptInput').value.trim();
  if (!prompt || (!state.photo && state.mode !== 'generate') || state.busy) return;
  const localMatureGeneration = state.mode === 'generate' &&
    getEffectiveContentMode() === 'generation-preview';
  if (localMatureGeneration) {
    state.messages.push({ role: 'user', text: prompt }, {
      role: 'assistant',
      text: 'Mature preview is local-only, but this build does not have a local image model installed yet. Nothing was sent to Cloudflare. Switch to Standard mode to generate with the cloud service.'
    });
    renderMessages();
    $('promptInput').value = '';
    updateSend();
    await saveHistory(prompt);
    return;
  }
  if (!state.endpoint) {
    state.messages.push({ role: 'user', text: prompt }, {
      role: 'assistant',
      text: 'Connect your Flux editing service in Settings before sending. Your photo has not been uploaded.'
    });
    renderMessages(); $('promptInput').value = ''; updateSend(); await saveHistory(prompt); return;
  }

  const previousInstructions = state.messages.filter(m => m.role === 'user').map(m => m.text);
  state.messages.push({ role: 'user', text: prompt });
  state.busy = true; updateSend(); renderMessages();
  $('sendBtn').textContent = 'Working…';
  await saveHistory(prompt);

  try {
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
    const previewUrl = URL.createObjectURL(blob);
    const modelFile = await prepareModelImage(new File([blob], 'flux-result.png', { type: blob.type || 'image/png' }));
    if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
    state.photo = modelFile; state.photoBlob = blob; state.photoUrl = previewUrl; state.mode='edit';
    const versionIndex = state.versions.length;
    state.versions.push({ blob, prompt, createdAt: Date.now() });
    $('emptyCanvas').classList.add('hidden'); $('mainImage').classList.remove('hidden'); $('editorTitle').textContent='Your canvas'; $('promptHint').textContent='Your next instruction builds on the latest edit.'; $('saveBtn').disabled=false;
    $('mainImage').src = previewUrl;
    state.messages.push({ role: 'assistant', text: 'Edit complete. Your next instruction will build on this result.', versionIndex });
    await saveHistory(prompt); toast('Edit complete');
  } catch (error) {
    const message = error instanceof TypeError
      ? "Flux couldn't connect to its image service. Check your internet connection."
      : error.message;
    state.messages.push({ role: 'assistant', text: 'Could not complete the edit: ' + message });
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
function renderContentModeSettings() {
  if (!contentModeSlider || !contentModeValue || !contentModeStatus) return;
  const preference = getContentModePreference();
  contentModeSlider.value = preference === 'expanded' ? '1' : '0';
  contentModeValue.textContent = preference === 'expanded' ? 'Mature preview' : 'Standard';
  const effectiveMode = getEffectiveContentMode();
  contentModeStatus.textContent = effectiveMode === 'generation-preview'
    ? 'Local-only mode selected, but on-device model support is not installed yet. No cloud request will be made.'
    : 'Mature generation is off. Photo edits always remain in standard mode.';
}
if (contentModeSlider) {
  contentModeSlider.addEventListener('input', () => {
    const preference = setContentModePreference(contentModeSlider.value === '1' ? 'expanded' : 'standard');
    contentModeValue.textContent = preference === 'expanded' ? 'Mature preview' : 'Standard';
    if (state.mode === 'generate') {
      $('promptHint').textContent=preference === 'expanded'
        ? 'Mature preview is local-only and unavailable until an on-device model is installed.'
        : 'Standard generation mode is on.';
    }
    renderContentModeSettings();
  });
  renderContentModeSettings();
}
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
