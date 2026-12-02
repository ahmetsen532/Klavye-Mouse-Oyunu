/* Şarkı modunun kuralları: yarış yok, süre yok. Satırları kendi hızında yazarsın.
   Tarayıcıdan bağımsızdır; node ile test edilebilir. */
(function (root) {
 const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u', 'é': 'e', 'è': 'e', 'á': 'a', 'à': 'a', 'í': 'i', 'ó': 'o', 'ú': 'u', 'ñ': 'n' };
 const MAX_LINES = 400, MAX_LINE_LENGTH = 120;

 /* Yazılacak metin: küçük harf, noktalama yok, tek boşluk. */
 function normalizeText(text, lang) {
  return String(text).toLocaleLowerCase(lang === 'en' ? 'en' : 'tr')
   .replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();
 }
 /* Uzun satırı kelime sınırlarından en fazla `max` karakterlik parçalara böler. */
 function chunkText(text, max) {
  if (!max || text.length <= max) return [text];
  const out = []; let line = '';
  for (const word of text.split(' ')) {
   if (line && (line + ' ' + word).length > max) { out.push(line); line = word; }
   else line = line ? line + ' ' + word : word;
  }
  if (line) out.push(line);
  return out;
 }
 /* Sözleri satırlara ayırır. [00:12.30] gibi zaman etiketleri ve [Nakarat] gibi köşeli parantezli notlar silinir. */
 function parseLyrics(raw, lang, maxChars) {
  const out = [];
  for (const row of String(raw).split(/\r?\n/)) {
   const clean = normalizeText(row.replace(/\[[^\]]*\]/g, ' '), lang);
   if (clean) out.push(...chunkText(clean, maxChars));
  }
  return out.slice(0, MAX_LINES);
 }
 function videoIdFrom(input) {
  input = String(input || '').trim();
  if (/^[\w-]{11}$/.test(input)) return input;
  try {
   const u = new URL(/^https?:\/\//i.test(input) ? input : 'https://' + input);
   const host = u.hostname.replace(/^(www|m|music)\./, '');
   let id = null;
   if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
   else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = u.searchParams.get('v') || ((u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/) || [])[1]);
   }
   return /^[\w-]{11}$/.test(id || '') ? id : null;
  } catch { return null; }
 }
 /* Kayıtlı veya içe aktarılan şarkıyı doğrular; geçersizse null döner. Satırlar metin ya da {text} olabilir. */
 function validateSong(data) {
  if (!data || typeof data !== 'object') return null;
  const title = typeof data.title === 'string' ? data.title.trim().slice(0, 60) : '';
  const lang = data.lang === 'en' ? 'en' : 'tr';
  if (!title || !/^[\w-]{11}$/.test(String(data.videoId)) || !Array.isArray(data.lines) || !data.lines.length || data.lines.length > MAX_LINES) return null;
  const lines = [];
  for (const l of data.lines) {
   const raw = typeof l === 'string' ? l : (l && typeof l.text === 'string' ? l.text : null);
   if (raw === null) return null;
   const text = normalizeText(raw, lang);
   if (!text || text.length > MAX_LINE_LENGTH) return null;
   lines.push(text);
  }
  return { title, videoId: String(data.videoId), lang, lines };
 }

 class SongRound {
  constructor({ lines, lang = 'tr', fold = false }) {
   this.lang = lang === 'en' ? 'en' : 'tr'; this.fold = !!fold;
   this.lines = lines.slice();
   this.cur = 0; this.errors = 0; this.chars = 0; this.clean = 0; this.skipped = 0; this.status = []; this.lineHadError = false;
   this.finished = !this.lines.length; this.resetLine();
  }
  ch(c) { c = c.toLocaleLowerCase(this.lang); return this.fold ? (FOLD[c] || c) : c; }
  retarget() { const text = this.lines[this.cur]; this.target = text ? Array.from(text).map(c => this.ch(c)) : []; }
  resetLine() { this.prevWrong = false; this.lineHadError = false; this.retarget(); }
  setFold(on) { this.fold = !!on; this.retarget(); }
  get line() { return this.lines[this.cur] || null; }
  /* Yazılan metni değerlendirir; satır doğru bitince otomatik sonrakine geçer. */
  input(value) {
   if (this.finished) return null;
   const v = Array.from(String(value)).slice(0, this.target.length);
   let wrongAt = -1;
   for (let i = 0; i < v.length; i++) if (this.ch(v[i]) !== this.target[i]) { wrongAt = i; break; }
   if (wrongAt >= 0) { if (!this.prevWrong) { this.errors++; this.prevWrong = true; this.lineHadError = true; } }
   else this.prevWrong = false;
   const result = { index: this.cur, length: v.length, wrongAt, complete: false };
   if (wrongAt < 0 && v.length === this.target.length) {
    result.complete = true; this.status[this.cur] = 'ok'; this.chars += this.target.length; if (!this.lineHadError) this.clean++;
    this.cur++; this.resetLine(); if (this.cur >= this.lines.length) this.finished = true;
   }
   return result;
  }
  /* Satırı yazmadan geçer (Enter). */
  skip() {
   if (this.finished) return false;
   this.skipped++; this.status[this.cur] = 'skip'; this.cur++; this.resetLine();
   if (this.cur >= this.lines.length) this.finished = true;
   return true;
  }
  results() { return { done: this.cur - this.skipped, skipped: this.skipped, total: this.lines.length, errors: this.errors, chars: this.chars, clean: this.clean }; }
 }
 const api = { SongRound, normalizeText, chunkText, parseLyrics, videoIdFrom, validateSong, MAX_LINES, MAX_LINE_LENGTH };
 if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SongEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
