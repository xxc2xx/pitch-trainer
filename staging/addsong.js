/* addsong.js — "➕ Add a song": her real songs into the library.
   Classic script → window.AddSong. Depends on music-core.js, hear.js,
   songfile.js.

   AddSong.open({ detectPitch, onSaved(song), sheet })
     sheet = { url() → the OMR server address or '', setUrl(address),
               read(file) → Promise<{tokens, xml}> }   (index.html's OMR client)

   Ways in:
   📁 Video / audio file  → on-device transcription (basic-pitch), original kept;
                            picked with a song.json (nueava-listen) → its notes instead
   🎬 Capture a Chrome tab → record the audio of a video playing in another tab
                             (Chrome desktop: share a TAB and tick "share tab audio")
   📄 MIDI / MusicXML      → exact notes, no guessing
   📷 Sheet photo          → the OMR server reads the page (one page of printed music)
   🎤 Sing it              → live voice → notes
   The original recording is saved with the song (IndexedDB) so the player
   can show the notes in sync with it.
*/
(function(){
  'use strict';
  const MC = window.MusicCore;
  const CSS = `
  #asSheet{position:fixed;inset:0;z-index:60;background:rgba(6,6,16,.9);display:flex;align-items:center;justify-content:center;padding:14px;}
  #asSheet .as-box{background:#14142a;border:1px solid #2a2a55;border-radius:16px;padding:16px;width:100%;max-width:520px;
    display:flex;flex-direction:column;gap:12px;color:#e6e6f5;max-height:92vh;overflow:auto;}
  #asSheet h2{font-size:1.05rem;margin:0;}
  #asSheet .as-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;}
  #asSheet .as-opt{background:#1c1c3a;border:2px solid #2c2c5a;border-radius:12px;padding:12px 8px;color:#e6e6f5;
    font-weight:700;font-size:.82rem;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center;position:relative;}
  #asSheet .as-opt small{font-weight:500;color:#8a8ab8;font-size:.68rem;}
  #asSheet .as-opt .ic{font-size:1.6rem;}
  #asSheet .as-opt.off{opacity:.4;cursor:not-allowed;}
  #asSheet .as-opt input{position:absolute;inset:0;opacity:0;cursor:pointer;}
  #asSheet .as-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:.8rem;}
  #asSheet input[type=text]{flex:1;min-width:160px;background:#0c0c1e;border:1px solid #2c2c5a;border-radius:8px;color:#fff;padding:7px 9px;font-size:.85rem;}
  #asSheet .as-bar{height:8px;border-radius:4px;background:#0c0c1e;overflow:hidden;}
  #asSheet .as-bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#e53935,#fdd835,#43a047,#8e24aa);transition:width .3s;}
  #asSheet .as-msg{font-size:.82rem;color:#c8c8f0;min-height:1.2em;}
  #asSheet .as-err{color:#ff8a8a;}
  #asSheet .as-tip{font-size:.72rem;color:#8a8ab8;line-height:1.4;}
  #asSheet .as-btn{background:#2c2c5a;border:none;border-radius:10px;color:#fff;font-weight:700;padding:9px 14px;cursor:pointer;}
  #asSheet .as-btn.go{background:#e94560;}
  #asSheet .as-rec{display:flex;align-items:center;gap:10px;font-size:1rem;font-weight:800;}
  #asSheet .as-dot{width:12px;height:12px;border-radius:50%;background:#e94560;animation:asblink 1s infinite;}
  @keyframes asblink{50%{opacity:.3}}`;
  function injectCSS(){
    if(document.getElementById('as-css')) return;
    const s = document.createElement('style'); s.id = 'as-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
  const canCapture = !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) && !/iPhone|iPad|Android/i.test(navigator.userAgent);
  const pickMime = () => ['audio/webm;codecs=opus','audio/mp4','audio/webm'].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t));

  function open(o){
    injectCSS();
    o = o || {};
    const ov = document.createElement('div'); ov.id = 'asSheet';
    ov.innerHTML = `<div class="as-box">
      <h2>➕ Add a song</h2>
      <div class="as-row"><input type="text" id="asTitle" placeholder="Song name (optional)">
        <label><input type="checkbox" id="asClass" checked> 🎒 From class</label></div>
      <div class="as-grid" id="asOpts">
        <label class="as-opt"><span class="ic">📁</span>Video or music file<small>mp4 · mov · mp3 · m4a</small>
          <input type="file" id="asFile" multiple accept="audio/*,video/*,.mp4,.mov,.m4a,.mp3,.wav,.webm,.json,application/json"></label>
        <button class="as-opt${canCapture ? '' : ' off'}" id="asTab"><span class="ic">🎬</span>Capture a Chrome tab
          <small>${canCapture ? 'record a video playing in another tab' : 'needs Chrome on a computer'}</small></button>
        <label class="as-opt"><span class="ic">📄</span>MIDI / MusicXML<small>exact notes — no guessing</small>
          <input type="file" id="asSheetFile" multiple accept=".mid,.midi,.musicxml,.xml,.mxl,audio/midi,audio/x-midi"></label>
        <span id="asPhotoSlot" style="display:contents"></span>
        <button class="as-opt" id="asSing"><span class="ic">🎤</span>Sing it<small>your voice → notes</small></button>
      </div>
      <div id="asWork" style="display:none;flex-direction:column;gap:8px">
        <div class="as-msg" id="asMsg"></div><div class="as-bar"><i id="asBar"></i></div>
        <div id="asAct" class="as-row"></div>
      </div>
      <div class="as-tip">Tip: songs with a band behind the voice come out rough on the device —
        fix them in ✏️, use ✨ Better notes when it's set up, or find a MIDI/MusicXML of the song (MuseScore, IMSLP)
        for exact notes.</div>
      <div class="as-row" style="justify-content:flex-end"><button class="as-btn" id="asClose">Close</button></div>
    </div>`;
    document.body.appendChild(ov);
    const $ = id => ov.querySelector('#' + id);
    let busy = false, cleanup = null, closed = false;
    const close = () => { closed = true; if(cleanup) cleanup(); ov.remove(); };
    $('asClose').onclick = close;

    const work = (msg, frac) => {
      $('asOpts').style.display = 'none'; $('asWork').style.display = 'flex';
      $('asMsg').className = 'as-msg'; $('asMsg').textContent = msg;
      if(frac != null) $('asBar').style.width = Math.round(frac * 100) + '%';
    };
    const fail = msg => {
      busy = false; $('asMsg').className = 'as-msg as-err'; $('asMsg').textContent = '⚠ ' + msg;
      $('asAct').innerHTML = '<button class="as-btn" id="asBack">← Try another way</button>';
      $('asBack').onclick = () => { $('asWork').style.display = 'none'; $('asOpts').style.display = 'grid'; $('asAct').innerHTML = ''; };
    };
    const title = fallback => ($('asTitle').value.trim() || fallback || 'My song').slice(0, 40);

    async function save(song, blob, kind){
      if(closed) return;                       // sheet closed while working — drop it
      if(song.notes.length < 2) return fail('Didn’t find a tune in that — try a clearer part of the song.');
      song.title = ($('asTitle').value.trim() || song.title || 'My song').slice(0, 40);
      if($('asClass').checked) song.tag = 'class';
      let newAudio = null;                     // a recording written by THIS save (rolled back if the song isn't)
      try{
        if(blob){
          if(!song.audioId) newAudio = song.audioId = 'aud_' + song.id;
          song.sync = { ...(song.sync || {}), audioId: song.audioId, kind: kind || 'audio' };
          await MC.store.saveAudio(song.audioId, blob);
        }
        await MC.store.saveTake(song);
      }catch(e){
        // the recording can be hundreds of MB: don't leave it orphaned when the song failed to save
        if(newAudio){ try{ await MC.store.deleteAudio(newAudio); }catch(_){} }
        return fail('Couldn’t save: ' + e.message);
      }
      work(`✓ “${song.title}” — ${song.notes.length} notes, ${song.bpm} BPM` + (song.rough ? ' · rough notes — add the sheet for exact ones' : ''), 1);
      $('asAct').innerHTML = '<button class="as-btn go" id="asOpen">▶ Open it</button>';
      $('asOpen').onclick = () => { close(); o.onSaved && o.onSaved(song); };
      busy = false;
    }
    // "NP043_ENG_Let’s Play Together!.mp4" ↔ "Let_s Play Together!.song.json"
    const titleKey = n => n.replace(/\.[^.]+$/, '').replace(/\.song$/i, '').replace(/^NP\d+[A-Z]?_(ENG_)?/i, '')
      .toLowerCase().replace(/[^a-z0-9]/g, '');
    async function addMany(media, jsons){
      const byKey = new Map(media.map(m => [titleKey(m.name), m]));
      const added = [], skipped = [];
      for(let i = 0; i < jsons.length; i++){
        if(closed) return;
        const j = jsons[i], name = j.name.replace(/\.json$/i, '').replace(/\.song$/i, '').replace(/_s\b/g, '’s').slice(0, 40);
        const key = titleKey(j.name), f = byKey.get(key) || media.find(m => titleKey(m.name).startsWith(key) || key.startsWith(titleKey(m.name)));
        work(`Adding ${i + 1} of ${jsons.length}: ${name}…`, i / jsons.length);
        if(!f){ skipped.push(name + ' (no video)'); continue; }
        if(f.size > 400e6){ skipped.push(name + ' (video too big)'); continue; }
        const kind = /^video\//.test(f.type) || /\.(mp4|mov|webm|m4v)$/i.test(f.name) ? 'video' : 'audio';
        let audioId = null;
        try{
          const res = JSON.parse(await j.text());
          const song = fromAnalysis(name, kind, res);
          if(song.notes.length < 2){ skipped.push(name + ' (no tune)'); continue; }
          if($('asClass').checked) song.tag = 'class';
          audioId = song.audioId = 'aud_' + song.id;
          song.sync = { ...(song.sync || {}), audioId, kind };
          await MC.store.saveAudio(audioId, f);
          await MC.store.saveTake(song);
          added.push(song);
        }catch(err){
          if(audioId){ try{ await MC.store.deleteAudio(audioId); }catch(_){} }
          skipped.push(name + ' (' + err.message + ')');
        }
      }
      busy = false;
      work(`✓ Added ${added.length} song${added.length === 1 ? '' : 's'}` + (added.some(x => x.rough) ? ' · some have rough notes' : '')
        + (skipped.length ? ` · skipped: ${skipped.join(', ')}` : ''), 1);
      $('asAct').innerHTML = added.length ? '<button class="as-btn go" id="asOpen">▶ Open the first</button>' : '';
      if(added.length) $('asOpen').onclick = () => { close(); o.onSaved && o.onSaved(added[0]); };
    }
    async function transcribe(blob, kind, name){
      work('Getting the music ready…', 0.02);
      try{
        const song = await Hear.transcribeBlob(blob, { title: name, source: kind === 'video' ? 'video' : 'audio-file', kind,
          onProgress: (p, m) => work((m === 'Listening…' ? '👂 Listening for the notes…' : m), p) });
        song.title = name;
        await save(song, blob, kind);
      }catch(e){ fail(/decode|Unable to decode|EncodingError/i.test(e.message || '') ? 'This file’s sound can’t be read here — try an mp4/mp3.' : e.message); }
    }

    // 📁 audio / video file
    // picked together with the recording, a song.json (from nueava-listen —
    // e.g. its score mode: notes from the sheet, timing from the recording)
    // gives the notes; no transcription on the device
    $('asFile').onchange = async e => {
      const files = [...(e.target.files || [])]; e.target.value = '';
      const isJson = x => /\.json$/i.test(x.name) || /json/.test(x.type);
      const f = files.find(x => !isJson(x)), notesFile = files.find(isJson);
      // several recordings + notes files at once (a folder of class songs): pair them by title
      if(files.filter(isJson).length > 1 && !busy){ busy = true; return addMany(files.filter(x => !isJson(x)), files.filter(isJson)); }
      if(!f || busy) return; busy = true;
      if(f.size > 400e6) return fail('That file is very big (over 400 MB) — trim it to the song first.');
      const kind = /^video\//.test(f.type) || /\.(mp4|mov|webm|m4v)$/i.test(f.name) ? 'video' : 'audio';
      const name = title(f.name.replace(/\.[^.]+$/, ''));
      if(!notesFile) return transcribe(f, kind, name);
      work('Reading the notes file…', 0.5);
      try{
        const res = JSON.parse(await notesFile.text());
        await save(fromAnalysis(name, kind, res), f, kind);
      }catch(err){ fail('That notes file can’t be used here — ' + err.message); }
    };

    // 📄 MIDI / MusicXML
    const readSheet = async f => {
      const song = /\.(mid|midi)$/i.test(f.name) || /midi/.test(f.type) ? SongFile.parseMidi(await f.arrayBuffer())
        : SongFile.parseMusicXML(await SongFile.musicXMLText(await f.arrayBuffer()));
      if(!song.title || /MIDI song|Sheet song/.test(song.title)) song.title = f.name.replace(/\.[^.]+$/, '');
      return song;
    };
    $('asSheetFile').onchange = async e => {
      const files = [...(e.target.files || [])]; e.target.value = '';
      if(!files.length || busy) return; busy = true;
      if(files.length === 1){
        work('Reading the sheet…', 0.5);
        try{ await save(await readSheet(files[0]), null); }catch(err){ fail(err.message); }
        return;
      }
      // several pages at once (her book pages, read on the Mac): each one its own song, titled by its file name
      const added = [], skipped = [];
      for(let i = 0; i < files.length; i++){
        if(closed) return;
        work(`Adding ${i + 1} of ${files.length}: ${files[i].name}…`, i / files.length);
        try{
          const song = await readSheet(files[i]);
          song.title = song.title.slice(0, 40);
          if(song.notes.length < 2){ skipped.push(files[i].name); continue; }
          if($('asClass').checked) song.tag = 'class';
          await MC.store.saveTake(song); added.push(song);
        }catch(err){ skipped.push(files[i].name + ' (' + err.message + ')'); }
      }
      busy = false;
      work(`✓ Added ${added.length} song${added.length === 1 ? '' : 's'}` + (skipped.length ? ` · skipped: ${skipped.join(', ')}` : ''), 1);
      $('asAct').innerHTML = added.length ? '<button class="as-btn go" id="asOpen">▶ Open the first</button>' : '';
      if(added.length) $('asOpen').onclick = () => { close(); o.onSaved && o.onSaved(added[0]); };
    };

    // 📷 sheet music photo → OMR server → MusicXML (or tokens) → song.
    // No server address yet → the option asks for it first.
    const sheet = o.sheet;
    const photoOpt = () => {
      const ready = sheet && sheet.url();
      $('asPhotoSlot').innerHTML = !sheet ? '' : ready
        ? `<label class="as-opt"><span class="ic">📷</span>Sheet music photo<small>a photo of one page of printed music</small>
             <input type="file" id="asPhoto" accept="image/*"></label>`
        : `<button class="as-opt" id="asPhotoSet"><span class="ic">📷</span>Sheet music photo<small>grown-ups: connect the reader once</small></button>`;
      if(!sheet) return;
      if(ready) $('asPhoto').onchange = readPhoto;
      else $('asPhotoSet').onclick = () => {
        if(busy) return;
        work('', null);
        $('asMsg').innerHTML = 'Paste the address of the sheet-music reader (the “Pitch Trainer OMR” Hugging Face Space):';
        $('asAct').innerHTML = '<input type="text" id="asOmrUrl" placeholder="https://…hf.space"><button class="as-btn go" id="asOmrSave">Save</button><button class="as-btn" id="asOmrBack">← Back</button>';
        const back = () => { $('asWork').style.display = 'none'; $('asOpts').style.display = 'grid'; $('asAct').innerHTML = ''; photoOpt(); };
        $('asOmrBack').onclick = back;
        $('asOmrSave').onclick = () => {
          try{ sheet.setUrl($('asOmrUrl').value); back(); }
          catch(err){ $('asMsg').className = 'as-msg as-err'; $('asMsg').textContent = '⚠ ' + err.message; }
        };
      };
    };
    async function readPhoto(e){
      const f = e.target.files && e.target.files[0]; e.target.value = '';
      if(!f || busy) return; busy = true;
      work('📷 Reading the sheet… (the first read can take a minute while the server wakes up)', 0.3);
      try{
        const { tokens, xml } = await sheet.read(f);
        const name = title(/^(image|IMG_|photo)/i.test(f.name) ? 'Sheet song' : f.name.replace(/\.[^.]+$/, ''));
        await save(SongFile.fromOmr(tokens, xml, { title: name }), null);
      }catch(err){ fail('Couldn’t read that page — ' + (err.message || err) + '. Try a flatter, brighter photo of one page.'); }
    }
    photoOpt();

    // 🎬 capture a Chrome tab's audio
    $('asTab').onclick = async () => {
      if(!canCapture || busy) return; busy = true;
      let stream;
      try{
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
          preferCurrentTab: false, selfBrowserSurface: 'exclude', systemAudio: 'exclude', surfaceSwitching: 'include' });
      }catch(e){ return fail('Capture was cancelled.'); }
      const tracks = stream.getAudioTracks();
      if(!tracks.length){ stream.getTracks().forEach(t => t.stop()); return fail('No sound came through — pick a TAB and tick “Also share tab audio”.'); }
      const mt = pickMime(), chunks = [];
      const rec = new MediaRecorder(new MediaStream(tracks), mt ? { mimeType: mt } : undefined);
      rec.ondataavailable = ev => { if(ev.data && ev.data.size) chunks.push(ev.data); };
      const t0 = Date.now();
      work('', null);
      $('asMsg').innerHTML = '<span class="as-rec"><span class="as-dot"></span>Recording the tab… <span id="asTime">0:00</span></span>' +
        '<div class="as-tip" style="margin-top:6px">Play the video in the other tab from the start of the song. Come back and tap Stop when it ends.</div>';
      $('asAct').innerHTML = '<button class="as-btn go" id="asStop">■ Stop</button>';
      const tick = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); const el = $('asTime'); if(el) el.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }, 500);
      const finish = () => new Promise(res => {
        clearInterval(tick);
        rec.onstop = () => { stream.getTracks().forEach(t => t.stop()); res(new Blob(chunks, { type: rec.mimeType || 'audio/webm' })); };
        if(rec.state !== 'inactive') rec.stop(); else rec.onstop();
      });
      cleanup = () => { cleanup = null; try{ clearInterval(tick); if(rec.state !== 'inactive') rec.stop(); stream.getTracks().forEach(t => t.stop()); }catch(e){} };
      let done = false;
      const stopNow = async () => {
        if(done) return; done = true; cleanup = null;
        const blob = await finish();
        if(Date.now() - t0 < 2500) return fail('That was too short — record the whole song.');
        transcribe(blob, 'audio', title('Captured song'));
      };
      tracks[0].addEventListener('ended', stopNow);          // Chrome's own “Stop sharing” bar
      rec.start(500);
      $('asStop').onclick = stopNow;
    };

    // 🎤 sing it
    $('asSing').onclick = async () => {
      if(busy) return; busy = true;
      let r;
      try{ r = await Hear.singRecorder({ detectPitch: o.detectPitch }); }
      catch(e){ return fail('Mic: ' + e.message); }
      work('', null);
      $('asMsg').innerHTML = '<span class="as-rec"><span class="as-dot"></span>Sing your song…</span>';
      $('asAct').innerHTML = '<button class="as-btn go" id="asStop">■ Done</button>';
      cleanup = () => { cleanup = null; r.stop(); };
      $('asStop').onclick = async () => {
        cleanup = null;
        work('Working out the notes…', 0.6);
        const { take, blob } = await r.stop();
        take.title = title('Sung song');
        save(take, blob, 'audio');
      };
    };
  }

  // a nueava-listen song.json → a song. Score mode puts the sheet's notes at the recording's pitch (score.shift);
  // she plays them as written in her book, so they go back to the sheet's key and the song remembers the shift
  // (👂 Hear then uses the computer voice, not a recording in another key)
  function fromAnalysis(title, kind, res){
    const sh = res.score && res.score.accepted && res.melodyModel === 'score' ? (res.score.shift || 0) : 0;
    const r = sh ? { ...res, melody: res.melody.map(n => ({ ...n, m: n.m - sh })) } : res;
    const song = MC.songFromAnalysis(MC.makeTake({ title, source: kind === 'video' ? 'video' : 'audio-file', notes: [] }), r);
    if(res.melodyModel) song.notesFrom = res.melodyModel;
    // score mode tried and failed: the notes came from the recording alone — flag them for the parent
    if(res.score && res.score.accepted === false) song.rough = true;
    if(sh) song.recordingShift = sh;
    return song;
  }
  // Testing on her iPad from the Mac (tools/test-pack.py, ?pack=1): every file in /_pack/ becomes a song once —
  // song.json + its video paired by title, MusicXML pages on their own. Course material reaches the iPad
  // over home Wi-Fi only, never the public site. → [take ids of every pack song] (new and already there).
  const PACK_KEY = () => MC.ns('pitchTrainer_pack');
  const packKey = n => n.replace(/\.[^.]+$/, '').replace(/\.song$/i, '').replace(/^NP\d+[A-Z]?_(ENG_)?/i, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  async function loadPack(base = '_pack/', onProgress = () => {}){
    let done = {};
    try{ done = JSON.parse(localStorage.getItem(PACK_KEY()) || '{}'); }catch(e){}
    const have = new Set((await MC.store.listTakes()).map(t => t.id));
    for(const k of Object.keys(done)) if(!have.has(done[k])) delete done[k];      // deleted on the iPad: bring it back
    const files = await (await fetch(base + 'index.json', { cache: 'no-store' })).json();
    for(const k of Object.keys(done)) if(!files.includes(k)){                       // dropped from the pack: its song goes too
      try{ const t = (await MC.store.listTakes()).find(x => x.id === done[k]); if(t){ await MC.store.deleteTake(t.id); if(t.audioId) await MC.store.deleteAudio(t.audioId); } }catch(e){}
      delete done[k];
    }
    const media = files.filter(f => /\.(mp4|mov|m4a|mp3)$/i.test(f)), jsons = files.filter(f => /\.json$/i.test(f));
    const sheets = files.filter(f => /\.(musicxml|xml|mxl)$/i.test(f));
    const todo = [...jsons, ...sheets].filter(f => !done[f]);
    for(let i = 0; i < todo.length; i++){
      const f = todo[i], get = name => fetch(base + encodeURIComponent(name), { cache: 'no-store' });
      onProgress(i, todo.length, f);
      try{
        let song;
        if(/\.json$/i.test(f)){
          const v = media.find(m => packKey(m) === packKey(f));
          if(!v) continue;
          const res = await (await get(f)).json();
          song = fromAnalysis(f.replace(/\.song\.json$|\.json$/i, '').replace(/_s\b/g, '’s').slice(0, 40), 'video', res);
          const blob = await (await get(v)).blob();
          song.audioId = 'aud_' + song.id;
          song.sync = { ...(song.sync || {}), audioId: song.audioId, kind: 'video' };
          await MC.store.saveAudio(song.audioId, blob);
        } else {
          song = SongFile.parseMusicXML(await SongFile.musicXMLText(await (await get(f)).arrayBuffer()));
          song.title = f.replace(/\.[^.]+$/, '').slice(0, 40);
        }
        song.tag = 'class';
        await MC.store.saveTake(song);
        done[f] = song.id;
        try{ localStorage.setItem(PACK_KEY(), JSON.stringify(done)); }catch(e){}
      }catch(e){ console.warn('pack: skipped', f, e); }
    }
    onProgress(todo.length, todo.length, '');
    return Object.values(done);
  }

  window.AddSong = { open, canCapture, loadPack };
})();
