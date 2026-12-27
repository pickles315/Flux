import { Capacitor } from '@capacitor/core';

const $ = id => document.getElementById(id);
const state = {
  photo: null, photoUrl: null, reference: null, referenceUrl: null,
  history: [], messages: [], endpoint: localStorage.getItem('flux-endpoint') || '',
  busy: false, sessionId: null
};
const views = ['homeView', 'editorView', 'historyView', 'settingsView'];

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
// Keep the full-resolution preview locally, and send a resized JPEG to the model.
async function prepareModelImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 511 / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob(result => result ? resolve(result) : reject(new Error('Could not prepare this image.')), 'image/jpeg', 0.88)
  );
  return new File([blob], 'flux-input.jpg', { type: 'image/jpeg' });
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
      state.reference = modelFile; state.referenceUrl = previewUrl;
      $('referenceThumb').src = previewUrl;
      $('referenceStrip').classList.remove('hidden');
    } else {
      if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
      state.photo = modelFile; state.photoUrl = previewUrl;
      state.sessionId = crypto.randomUUID();
      state.messages = [];
      $('mainImage').src = previewUrl;
      $('mainImage').classList.remove('hidden');
      $('emptyCanvas').classList.add('hidden');
      $('saveBtn').disabled = false;
      renderMessages(); show('editorView');
    }
    updateSend();
    $('toast').classList.remove('show');
  } catch (error) {
    toast(error.message || 'This image could not be opened. Try a JPEG or PNG.');
  }
}

function updateSend() {
  $('sendBtn').disabled = !state.photo || !$('promptInput').value.trim() || state.busy;
}
function renderMessages() {
  $('conversation').innerHTML = state.messages.map(m =>
    '<div class="message ' + (m.role === 'user' ? 'user' : '') + '"><span class="tag">' +
    (m.role === 'user' ? 'YOU' : 'FLUX') + '</span>' + escapeHtml(m.text) + '</div>'
  ).join('');
}
function renderHistory() {
  $('historyList').innerHTML = state.history.map((x, i) =>
    '<div class="history-item"><img src="' + x.src + '" alt=""><div><b>' +
    escapeHtml(x.label) + '</b><small>' + x.time + '</small></div></div>'
  ).join('');
  $('historyEmpty').classList.toggle('hidden', state.history.length > 0);
}
function saveHistory(label) {
  if (!state.photoUrl) return;
  state.history.unshift({ label, src: state.photoUrl, time: new Date().toLocaleString() });
  state.history = state.history.slice(0, 20);
  renderHistory();
}
async function send() {
  const prompt = $('promptInput').value.trim();
  if (!prompt || !state.photo || state.busy) return;
  if (!state.endpoint) {
    state.messages.push({ role: 'user', text: prompt }, {
      role: 'assistant',
      text: 'Connect your Flux editing service in Settings before sending. Your photo has not been uploaded.'
    });
    renderMessages(); $('promptInput').value = ''; updateSend(); return;
  }

  const previousInstructions = state.messages.filter(m => m.role === 'user').map(m => m.text);
  state.messages.push({ role: 'user', text: prompt });
  state.busy = true; updateSend(); renderMessages();
  $('sendBtn').textContent = 'Working…';

  const form = new FormData();
  form.append('image', state.photo, 'flux-source.jpg');
  if (state.reference) form.append('reference', state.reference, 'flux-reference.jpg');
  form.append('prompt', prompt);
  form.append('sessionId', state.sessionId || (state.sessionId = crypto.randomUUID()));
  form.append('previousInstructions', JSON.stringify(previousInstructions));

  try {
    const response = await fetch(state.endpoint.replace(/\/$/, '') + '/api/edit', { method: 'POST', body: form });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Editing service returned ' + response.status);
    if (!data.imageBase64) throw new Error('The editing service did not return an image.');
    const blob = await fetch('data:' + (data.mimeType || 'image/png') + ';base64,' + data.imageBase64).then(r => r.blob());
    const previewUrl = URL.createObjectURL(blob);
    const modelFile = await prepareModelImage(new File([blob], 'flux-result.png', { type: blob.type || 'image/png' }));
    if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
    state.photo = modelFile; state.photoUrl = previewUrl;
    $('mainImage').src = previewUrl;
    state.messages.push({ role: 'assistant', text: 'Edit complete. Your next instruction will build on this result.' });
    saveHistory(prompt); toast('Edit complete');
  } catch (error) {
    state.messages.push({ role: 'assistant', text: 'Could not complete the edit: ' + error.message });
  } finally {
    state.busy = false; $('sendBtn').textContent = 'Send ↗';
    $('promptInput').value = ''; renderMessages(); updateSend();
  }
}

$('choosePhoto').onclick = () => $('photoPicker').click();
$('cameraBtn').onclick = () => $('cameraPicker').click();
$('referenceBtn').onclick = () => $('referencePicker').click();
$('addReferenceInline').onclick = () => $('referencePicker').click();
$('photoPicker').onchange = e => { pick(e.target.files[0]); e.target.value = ''; };
$('cameraPicker').onchange = e => { pick(e.target.files[0]); e.target.value = ''; };
$('referencePicker').onchange = e => { pick(e.target.files[0], true); e.target.value = ''; };
$('removeReference').onclick = () => {
  state.reference = null;
  if (state.referenceUrl) URL.revokeObjectURL(state.referenceUrl);
  state.referenceUrl = null; $('referenceStrip').classList.add('hidden');
};
$('promptInput').oninput = updateSend;
$('sendBtn').onclick = send;
$('saveBtn').onclick = () => {
  if (!state.photoUrl) return;
  const a = document.createElement('a'); a.href = state.photoUrl; a.download = 'Flux-edit.png';
  a.click(); toast('Saving image…');
};
$('backBtn').onclick = () => show('homeView');
$('historyBtn').onclick = () => { renderHistory(); show('historyView'); };
$('settingsBtn').onclick = () => { $('endpointInput').value = state.endpoint; show('settingsView'); };
$('testEndpoint').onclick = async () => {
  const endpoint = $('endpointInput').value.trim().replace(/\/$/, '');
  const status = $('endpointStatus');
  if (!endpoint) { status.textContent = 'Enter your Worker URL first.'; status.dataset.state = 'error'; return; }
  status.textContent = 'Checking your editing service…'; status.dataset.state = 'loading';
  $('testEndpoint').disabled = true;
  try {
    const response = await fetch(endpoint + '/', { method: 'GET' });
    const data = await response.json();
    if (!response.ok || data.status !== 'online') throw new Error(data.error || 'Unexpected response from service.');
    status.textContent = 'Connected. Model: ' + data.model;
    status.dataset.state = 'success';
  } catch (error) {
    status.textContent = 'Could not connect: ' + error.message + '. Check the URL and Worker deployment.';
    status.dataset.state = 'error';
  } finally {
    $('testEndpoint').disabled = false;
  }
};
$('saveSettings').onclick = () => {
  state.endpoint = $('endpointInput').value.trim().replace(/\/$/, '');
  localStorage.setItem('flux-endpoint', state.endpoint); toast('Settings saved');
};
document.querySelectorAll('[data-home]').forEach(b => b.onclick = () => show('homeView'));
document.querySelectorAll('.nav-item').forEach(b => b.onclick = () => show(b.dataset.nav));
if (Capacitor.isNativePlatform()) document.body.classList.add('native-app');
show('homeView'); renderHistory();
