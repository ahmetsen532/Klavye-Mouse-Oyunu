/* Şarkı modu: YouTube klibi çalarken sözleri kendi hızında yaz. Yarış, süre ve puan yok.
   Şarkılar (video bağlantısı ve sözler) yalnızca bu tarayıcının localStorage alanında saklanır. */
(() => {
 'use strict';
 const E = window.SongEngine;
 const en = typeof language !== 'undefined' && language === 'en';
 const t = (tr, english) => en ? english : tr;
 const $ = id => document.getElementById(id);
 const STORE = 'son-hat-songs-v2', FOLD_KEY = 'son-hat-song-fold';

 if (en) {
  $('pLyrics').setAttribute('aria-label', 'Lyrics');
  for (const n of document.querySelectorAll('[data-en]')) n.textContent = n.dataset.en;
  for (const n of document.querySelectorAll('[data-en-placeholder]')) n.placeholder = n.dataset.enPlaceholder;
  $('pInput').setAttribute('aria-label', 'Type the lyrics');
 }
 function say(id, text) { const n = $(id); n.textContent = text || ''; n.classList.toggle('hidden', !text); }
 const fmtNum = (n, d = 0) => Number(n).toLocaleString(en ? 'en-US' : 'tr-TR', { maximumFractionDigits: d, minimumFractionDigits: d });
 const fmtDuration = ms => { const s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

 /* ---------- kayıt ---------- */
 let memory = { songs: [] };
 const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
 function cleanSong(s) {
  const v = E.validateSong(s); if (!v) return null;
  v.id = typeof s.id === 'string' && /^[\w-]{4,40}$/.test(s.id) ? s.id : newId();
  v.created = Number.isFinite(s.created) ? s.created : Date.now();
  return v;
 }
 function load() {
  try { const d = JSON.parse(localStorage.getItem(STORE)); if (d && Array.isArray(d.songs)) memory = { songs: d.songs.map(cleanSong).filter(Boolean) }; } catch {}
 }
 function save() { try { localStorage.setItem(STORE, JSON.stringify(memory)); return true; } catch { return false; } }
 let foldPref = false;
 try { foldPref = localStorage.getItem(FOLD_KEY) === 'on'; } catch {}
 $('pFold').checked = foldPref;

 /* ---------- ekranlar ---------- */
 const views = { lib: $('lib'), newSong: $('newSong'), play: $('play'), summary: $('summary') };
 let view = 'lib';
 function show(v) {
  view = v;
  for (const [name, node] of Object.entries(views)) node.classList.toggle('hidden', name !== v);
  $('stage').classList.toggle('hidden', v !== 'play');
  document.body.classList.toggle('songPlaying', v === 'play');
  if (v !== 'play') pauseVideo();
  say('stageError', '');
  if (typeof lockLanguage === 'function') lockLanguage(v !== 'lib');
  window.scrollTo({ top: 0 });
 }

 /* ---------- YouTube oynatıcı ---------- */
 let player = null, ytPromise = null;
 const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
 function loadYT() {
  if (ytPromise) return ytPromise;
  ytPromise = new Promise((resolve, reject) => {
   if (window.YT && window.YT.Player) return resolve();
   const prev = window.onYouTubeIframeAPIReady;
   window.onYouTubeIframeAPIReady = () => { if (prev) prev(); resolve(); };
   const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api';
   s.onerror = () => { ytPromise = null; reject(new Error('load')); };
   document.head.append(s);
  });
  return ytPromise;
 }
 function resetHolder() {
  const box = document.querySelector('.videoBox'); box.replaceChildren();
  const d = document.createElement('div'); d.id = 'yt'; box.append(d);
 }
 async function ensurePlayer(videoId) {
  try {
   await withTimeout(loadYT(), 12000);
   if (!player) {
    await withTimeout(new Promise(resolve => {
     const vars = { playsinline: 1, rel: 0, disablekb: 1, modestbranding: 1 };
     if (location.protocol.startsWith('http')) vars.origin = location.origin;
     player = new YT.Player('yt', { host: 'https://www.youtube-nocookie.com', videoId, width: '100%', height: '100%', playerVars: vars, events: { onReady: resolve, onStateChange: onState, onError: onPlayerError } });
    }), 15000);
   }
   return true;
  } catch {
   try { player && player.destroy(); } catch {}
   player = null; resetHolder();
   say('stageError', t('YouTube oynatıcısı yüklenemedi. İnternet bağlantını kontrol edip tekrar dene.', 'The YouTube player failed to load. Check your connection and try again.'));
   return false;
  }
 }
 function onPlayerError(e) {
  const code = e && e.data;
  say('stageError', code === 101 || code === 150 ? t('Bu videonun sahibi gömülü oynatmaya izin vermiyor. Başka bir yükleme dene; yazmaya klipsiz de devam edebilirsin.', 'The owner of this video does not allow embedded playback. Try another upload; you can also keep typing without the clip.')
   : code === 100 ? t('Video bulunamadı veya gizli.', 'Video not found or private.') : t('Video oynatılamadı.', 'The video could not be played.'));
 }
 // Şarkı bitince: sözler sürüyorsa müzik baştan çalar; sözler bitmişse özet açılır.
 function onState(e) {
  if (e.data !== 0 || view !== 'play' || !round) return;
  if (round.finished) showSummary(); else { try { player.seekTo(0, true); player.playVideo(); } catch {} }
 }
 const state = () => { try { return player.getPlayerState(); } catch { return -1; } };
 function pauseVideo() { try { if (player && state() === 1) player.pauseVideo(); } catch {} }
 // Klibe tıklayınca odak iframe'e geçer; klavyeyi yazma kutusuna geri ver.
 addEventListener('blur', () => setTimeout(() => {
  const a = document.activeElement;
  if (a && a.tagName === 'IFRAME') { a.blur(); window.focus(); if (view === 'play') $('pInput').focus(); }
 }, 0));
 document.addEventListener('visibilitychange', () => { if (document.hidden && view === 'play') pauseVideo(); });

 /* ---------- kütüphane ---------- */
 const slug = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'song';
 function renderLib() {
  const list = $('songList');
  if (!memory.songs.length) { list.replaceChildren(Object.assign(document.createElement('li'), { textContent: t('Henüz şarkı yok. İlk şarkını ekle!', 'No songs yet. Add your first song!') })); return; }
  list.replaceChildren(...memory.songs.map(song => {
   const li = document.createElement('li'), info = document.createElement('div'), name = document.createElement('div'), meta = document.createElement('div'), actions = document.createElement('div');
   info.className = 'info'; name.className = 'name'; meta.className = 'meta'; actions.className = 'actions';
   name.textContent = song.title; meta.textContent = `${song.lines.length} ${t('satır', 'lines')}`;
   info.append(name, meta);
   const mk = (label, fn, cls) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; if (cls) b.className = cls; b.onclick = fn; actions.append(b); };
   mk(t('OYNA', 'PLAY'), () => startPlay(song), 'play');
   mk(t('DÜZENLE', 'EDIT'), () => openForm(song));
   mk(t('DIŞA AKTAR', 'EXPORT'), () => exportSong(song));
   mk(t('SİL', 'DELETE'), () => { if (!confirm(t(`"${song.title}" silinsin mi?`, `Delete "${song.title}"?`))) return; memory.songs = memory.songs.filter(s => s !== song); save(); renderLib(); });
   li.append(info, actions); return li;
  }));
 }
 function exportSong(song) {
  const data = JSON.stringify({ v: 2, title: song.title, videoId: song.videoId, lang: song.lang, lines: song.lines }, null, 1);
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = slug(song.title) + '.json';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
 }
 $('importFile').addEventListener('change', e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  if (file.size > 500000) return say('libMessage', t('Dosya çok büyük.', 'The file is too large.'));
  const reader = new FileReader();
  reader.onload = () => {
   let song = null; try { song = cleanSong({ ...JSON.parse(reader.result), id: undefined, created: Date.now() }); } catch {}
   if (!song) return say('libMessage', t('Geçerli bir şarkı dosyası değil.', 'This is not a valid song file.'));
   memory.songs.unshift(song); save(); renderLib(); say('libMessage', t(`"${song.title}" eklendi.`, `"${song.title}" added.`));
  };
  reader.onerror = () => say('libMessage', t('Dosya okunamadı.', 'The file could not be read.'));
  reader.readAsText(file);
 });

 /* ---------- şarkı ekle / düzenle ---------- */
 let editing = null;
 function openForm(song) {
  editing = song || null; say('newError', ''); say('libMessage', '');
  $('formTitle').textContent = song ? t('Şarkıyı düzenle', 'Edit song') : t('Şarkı ekle', 'Add a song');
  $('songTitle').value = song ? song.title : ''; $('songUrl').value = song ? 'https://youtu.be/' + song.videoId : '';
  $('songLang').value = song ? song.lang : (en ? 'en' : 'tr'); $('songLyrics').value = song ? song.lines.join('\n') : '';
  show('newSong'); $('songTitle').focus();
 }
 $('addSong').onclick = () => openForm(null);
 $('cancelNew').onclick = () => show('lib');
 function saveForm() {
  const title = $('songTitle').value.trim().slice(0, 60), videoId = E.videoIdFrom($('songUrl').value), lang = $('songLang').value;
  const lines = E.parseLyrics($('songLyrics').value, lang, Number($('songMax').value));
  if (!title) return say('newError', t('Şarkıya bir ad ver.', 'Give the song a title.')), null;
  if (!videoId) return say('newError', t('Geçerli bir YouTube bağlantısı gir.', 'Enter a valid YouTube link.')), null;
  if (!lines.length) return say('newError', t('Sözleri yapıştır.', 'Paste the lyrics.')), null;
  if (lines.some(x => x.length > E.MAX_LINE_LENGTH)) return say('newError', t(`Bir satır ${E.MAX_LINE_LENGTH} karakteri aşıyor. Satır başına karakter sınırı seç.`, `A line is longer than ${E.MAX_LINE_LENGTH} characters. Choose a character limit per line.`)), null;
  const song = cleanSong({ id: editing && editing.id, created: editing && editing.created, title, videoId, lang, lines });
  if (!song) return say('newError', t('Şarkı kaydedilemedi.', 'Could not save the song.')), null;
  if (editing) memory.songs = memory.songs.map(s => s === editing ? song : s); else memory.songs.unshift(song);
  say('newError', ''); renderLib();
  if (!save()) say('libMessage', t('Tarayıcı kayıt yapamadı; şarkı bu oturum kapanınca kaybolabilir. Dışa aktarmanı öneririz.', 'The browser could not save. The song may be lost when you close this session; consider exporting it.'));
  return song;
 }
 $('saveSong').onclick = () => { if (saveForm()) show('lib'); };
 $('saveSongPlay').onclick = () => { const s = saveForm(); if (s) startPlay(s); };

 /* ---------- yazma ekranı ---------- */
 let round = null, current = null, startedAt = 0, finishedAt = 0, snapshot = null, spans = [], rows = [];
 const input = $('pInput'), box = $('pLyrics');
 async function startPlay(song) {
  current = song; startedAt = performance.now(); finishedAt = 0; snapshot = null;
  round = new E.SongRound({ lines: song.lines, lang: song.lang, fold: $('pFold').checked });
  show('play'); $('pDone').classList.add('hidden'); input.disabled = false; input.value = '';
  // Tüm sözler baştan sona listede durur; yazılanlar silinmez.
  rows = song.lines.map(text => { const d = document.createElement('div'); d.className = 'ln'; d.textContent = text; return d; });
  box.replaceChildren(...rows); box.scrollTop = 0; setCurrent(); input.focus();
  const ok = await ensurePlayer(song.videoId);
  if (!ok || view !== 'play' || current !== song) return;
  try { player.loadVideoById({ videoId: song.videoId }); } catch {}
  setTimeout(() => { if (view === 'play' && round && ![1, 3].includes(state())) say('stageError', t('Müzik başlamadıysa klipteki ▶ düğmesine bas.', 'If the music has not started, press the ▶ button on the clip.')); }, 4000);
 }
 // Biten satırı kalıcı olarak işaretler (yazıldı / atlandı).
 function settle(index) {
  const row = rows[index]; if (!row) return;
  row.className = 'ln ' + (round.status[index] || ''); row.textContent = round.lines[index];
 }
 function setCurrent() {
  const total = round.lines.length;
  $('pProgress').textContent = `${Math.min(round.cur + 1, total)} / ${total}`;
  $('pBar').style.width = (round.cur / total * 100) + '%';
  spans = [];
  if (round.finished) return;
  const row = rows[round.cur];
  spans = Array.from(round.line).map(c => { const s = document.createElement('span'); s.textContent = c; return s; });
  row.className = 'ln cur'; row.replaceChildren(...spans); spans[0].className = 'cur';
  input.maxLength = spans.length; input.value = '';
  box.scrollTop = Math.max(0, row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2);
 }
 function paint(r) {
  const ok = r.wrongAt < 0 ? r.length : r.wrongAt;
  spans.forEach((s, i) => { s.className = i < ok ? 'ok' : (r.wrongAt >= 0 && i < r.length) ? 'bad' : i === r.length ? 'cur' : ''; });
 }
 function advanced(index) {
  settle(index); setCurrent();
  if (round.finished) lyricsDone();
 }
 input.addEventListener('input', () => {
  if (!round || round.finished) return;
  const r = round.input(input.value); if (!r) return;
  if (!r.complete) return paint(r);
  advanced(r.index);
 });
 // Enter: yanlış da yazmış olsan satırı atla.
 input.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !round || round.finished) return;
  e.preventDefault(); const index = round.cur; if (round.skip()) advanced(index);
 });
 for (const type of ['paste', 'drop']) input.addEventListener(type, e => e.preventDefault());
 box.addEventListener('mousedown', e => { e.preventDefault(); if (!input.disabled) input.focus(); });
 $('pFold').addEventListener('change', e => {
  foldPref = e.target.checked; try { localStorage.setItem(FOLD_KEY, foldPref ? 'on' : 'off'); } catch {}
  if (round && !round.finished) { round.setFold(foldPref); input.dispatchEvent(new Event('input')); }
  if (!input.disabled) input.focus();
 });
 addEventListener('keydown', e => {
  if (view !== 'play' || e.key !== 'Escape' || !player) return;
  e.preventDefault(); const st = state(); if (st === 1) player.pauseVideo(); else if (st === 2) player.playVideo();
 });

 // Sözler bitti ama şarkı çalmaya devam eder; özet şarkı bitince (veya düğmeyle) açılır.
 function lyricsDone() {
  finishedAt = performance.now(); snapshot = round.results();
  input.value = ''; input.disabled = true; $('pDone').classList.remove('hidden');
 }
 function showSummary() {
  if (!round || !round.finished) return;
  const r = snapshot, took = finishedAt - startedAt, song = current; round = null;
  pauseVideo(); show('summary');
  $('sumTitle').textContent = r.skipped ? t('Şarkıyı bitirdin!', 'You finished the song!') : t('Hepsini yazdın!', 'You typed it all!');
  $('sumText').textContent = t(`"${song.title}" şarkısının sözlerini bitirdin.`, `You reached the end of "${song.title}".`);
  const stats = [[`${r.done} / ${r.total}`, t('YAZILAN SATIR', 'LINES TYPED')], [fmtNum(r.chars), t('KARAKTER', 'CHARACTERS')], [fmtDuration(took), t('SÜRE', 'TIME')], [r.clean, t('HATASIZ SATIR', 'CLEAN LINES')], [r.skipped, t('ATLANAN SATIR', 'SKIPPED LINES')], [r.errors, t('HATALI DENEME', 'INCORRECT ATTEMPTS')]];
  $('sumStats').replaceChildren(...stats.map(([v, label]) => { const d = document.createElement('div'), s = document.createElement('strong'), sm = document.createElement('small'); s.textContent = v; sm.textContent = label; d.append(s, sm); return d; }));
 }
 $('pSummary').onclick = showSummary;
 $('sumAgain').onclick = () => current && startPlay(current);
 $('sumLib').onclick = () => show('lib');

 load(); renderLib(); show('lib');
})();
