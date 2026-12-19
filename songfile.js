/* songfile.js — exact song imports: Standard MIDI Files and MusicXML.
   Classic script → window.SongFile; also a node module for tools/core-test.mjs.
   Depends on music-core.js (MusicCore).

   SongFile.parseMidi(arrayBuffer, meta)   → Song (Take)
   SongFile.parseMusicXML(doc|text, meta)  → Song (Take)   (one staff: the melody's)
   SongFile.musicXMLText(arrayBuffer)      → Promise<text>  (.musicxml, .xml or zipped .mxl)
   SongFile.fromOmr(tokens, xml, meta)     → Song (Take)   (a read sheet photo: MusicXML, else tokens)

   These are the "no transcription errors" path: a public-domain MIDI or
   MusicXML of her song gives exact notes; the audio path (hear.js) guesses.
   Melody choice for multi-track files: a track/part literally named
   melody/vocal/voice/right/RH wins; otherwise, of the busy non-drum tracks
   (≥ ⅓ of the busiest track's notes), the one with the highest average pitch —
   the tune usually sits on top.
*/
(function(root){
  'use strict';
  const MC = root.MusicCore || (typeof require !== 'undefined' ? require('./music-core.js') : null);
  const MELODY_NAME = /melod|vocal|voice|lead|sing|right|\brh\b|treble|soprano/i;

  // ── MIDI (SMF type 0/1) ───────────────────────────────────────────────
  function parseMidi(buf, meta){
    const d = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    let p = 0;
    const str = n => { let s = ''; for(let i = 0; i < n; i++) s += String.fromCharCode(d.getUint8(p + i)); p += n; return s; };
    const u32 = () => { const v = d.getUint32(p); p += 4; return v; };
    const u16 = () => { const v = d.getUint16(p); p += 2; return v; };
    const vlq = () => { let v = 0, b; do { b = d.getUint8(p++); v = (v << 7) | (b & 0x7f); } while(b & 0x80); return v; };
    if(str(4) !== 'MThd') throw new Error('Not a MIDI file');
    const hlen = u32(); const fmt = u16(), ntrk = u16(), div = u16(); p += hlen - 6;
    if(div & 0x8000) throw new Error('SMPTE-timed MIDI is not supported');
    const ppq = div;
    let tempoUs = 500000, tempoTick = Infinity, timeSig = [4, 4], keySig = null;
    const tracks = [];
    for(let t = 0; t < ntrk && p < d.byteLength; t++){
      const id = str(4), len = u32(), end = p + len;
      if(id !== 'MTrk'){ p = end; continue; }
      let tick = 0, status = 0, name = '';
      const open = new Map(), notes = [];
      while(p < end){
        tick += vlq();
        let b = d.getUint8(p);
        if(b & 0x80){ status = b; p++; }               // else: running status
        const type = status & 0xf0, ch = status & 0x0f;
        if(status === 0xff){                           // meta
          const mt = d.getUint8(p++), ml = vlq(), at = p;
          if(mt === 0x03) name = str(ml);
          // one tempo per song: the OPENING one (earliest Set Tempo) — the last
          // event was used before, so an ending ritardando slowed the whole song
          else if(mt === 0x51 && ml === 3 && tick < tempoTick){ tempoTick = tick; tempoUs = (d.getUint8(at) << 16) | (d.getUint8(at+1) << 8) | d.getUint8(at+2); }
          else if(mt === 0x58 && ml >= 2) timeSig = [d.getUint8(at), Math.pow(2, d.getUint8(at+1))];
          else if(mt === 0x59 && ml >= 2) keySig = [d.getInt8(at), d.getUint8(at+1)];
          p = at + ml;
        } else if(status === 0xf0 || status === 0xf7){ p += vlq(); }   // sysex
        else if(type === 0x90 || type === 0x80){
          const m = d.getUint8(p++), v = d.getUint8(p++);
          const k = ch * 128 + m;
          // a queue per key: layered/legato files re-strike a pitch before
          // its note-off — first on pairs with first off (Codex P2)
          if(type === 0x90 && v > 0){ if(!open.has(k)) open.set(k, []); open.get(k).push({ m, v, tick, ch }); }
          else if(open.has(k) && open.get(k).length){ const o = open.get(k).shift(); notes.push({ m, ch, v: o.v, t0: o.tick, t1: tick }); }
        }
        else if(type === 0xa0 || type === 0xb0 || type === 0xe0){ p += 2; }
        else if(type === 0xc0 || type === 0xd0){ p += 1; }
        else { p = end; }                              // malformed — skip track
      }
      p = end;
      tracks.push({ name, notes });
    }
    // drums live on channel 10 (index 9)
    const cands = tracks.map(tr => ({ ...tr, notes: tr.notes.filter(n => n.ch !== 9) })).filter(tr => tr.notes.length);
    if(!cands.length) throw new Error('No notes found in this MIDI file');
    const avg = tr => tr.notes.reduce((s, n) => s + n.m, 0) / tr.notes.length;
    const named = cands.find(tr => MELODY_NAME.test(tr.name));
    // unnamed: of the tracks with at least a third of the busiest track's notes
    // (a sparse high ornament/backing track can't win), the highest one
    const most = Math.max(...cands.map(c => c.notes.length));
    const busy = cands.filter(tr => tr.notes.length >= Math.min(8, most) && tr.notes.length >= most / 3);
    const pick = named || busy.sort((a, b) => avg(b) - avg(a))[0];
    let notes = pick.notes.map(n => ({ m: n.m, t: n.t0 / ppq, d: Math.max(1 / 16, (n.t1 - n.t0) / ppq), v: n.v / 127 }));
    notes = MC.skyline(notes.sort((a, b) => a.t - b.t));
    const bpm = Math.round(60000000 / tempoUs);
    const sharpsToKey = s => ['Cb','Gb','Db','Ab','Eb','Bb','F','C','G','D','A','E','B','F#','C#'][s + 7] || 'C';
    // track names are "Melody"/"Piano 1" — not song titles; the caller names it
    return MC.makeTake({ title: (meta && meta.title) || 'MIDI song', source: 'midi-file',
      bpm, timeSig, key: keySig ? sharpsToKey(keySig[0]) : 'C',
      notes, ...(meta || {}) });             // file timing kept as-is (pickup bars stay aligned)
  }

  // ── MusicXML (partwise, uncompressed) ─────────────────────────────────
  const DYNAMICS = new Set(['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'sf', 'sfz', 'fp']);
  const STEP = { C:0, D:2, E:4, F:5, G:7, A:9, B:11 };
  function parseMusicXML(input, meta){
    let doc = input;
    if(typeof input === 'string'){
      const DP = root.DOMParser || (typeof require !== 'undefined' ? require('@xmldom/xmldom').DOMParser : null);
      doc = new DP().parseFromString(input, 'application/xml');
    }
    const kids = (el, tag) => Array.from(el.childNodes || []).filter(n => n.nodeType === 1 && n.nodeName === tag);
    const kid = (el, tag) => kids(el, tag)[0] || null;
    const txt = (el, tag) => { const k = kid(el, tag); return k ? k.textContent.trim() : null; };
    const all = (el, tag) => Array.from(el.getElementsByTagName(tag));
    const score = doc.documentElement;
    if(!score || !/score-partwise/.test(score.nodeName)){
      if(score && /score-timewise/.test(score.nodeName)) throw new Error('Timewise MusicXML — re-export as partwise');
      throw new Error('Not a MusicXML score (export as uncompressed .musicxml)');
    }
    const names = {};
    all(score, 'score-part').forEach(sp => { names[sp.getAttribute('id')] = (txt(sp, 'part-name') || '') + ' ' + (txt(sp, 'part-abbreviation') || ''); });
    // Each part splits into one candidate per staff: a piano part (or a sheet
    // read by OMR) keeps both hands in one <part>, and flattening it mixed the
    // left hand into the tune. On each staff only its first voice counts (in
    // MuseScore files staff 2 starts at voice 5); chord notes are kept so
    // MC.skyline picks the top note — skipping them kept the first-written
    // note, often the lowest.
    const parts = [];
    kids(score, 'part').forEach(part => {
      let div = 1, pos = 0, bpm = null, timeSig = null, fifths = null, dyn = null;
      const staves = {};                                   // staff no → { notes, clef, voice, slur }
      const staff = n => staves[n] || (staves[n] = { notes: [], clef: null, voice: null, slur: 0 });
      let lastStart = 0;
      kids(part, 'measure').forEach(meas => {
        Array.from(meas.childNodes).forEach(el => {
          if(el.nodeType !== 1) return;
          if(el.nodeName === 'attributes'){
            const dv = txt(el, 'divisions'); if(dv) div = +dv;
            const tm = kid(el, 'time'); if(tm && !timeSig) timeSig = [+txt(tm, 'beats'), +txt(tm, 'beat-type')];
            const ky = kid(el, 'key'); if(ky && fifths == null) fifths = +txt(ky, 'fifths');
            kids(el, 'clef').forEach(c => { const s = staff(c.getAttribute('number') || '1'); if(!s.clef) s.clef = txt(c, 'sign'); });
          } else if(el.nodeName === 'direction' || el.nodeName === 'sound'){
            // a dynamic (pp…ff) lasts until the next one; kept on each note as `dyn`
            const dy = el.nodeName === 'direction' && all(el, 'dynamics')[0];
            const dv = dy && Array.from(dy.childNodes).find(c => c.nodeType === 1);
            if(dv && DYNAMICS.has(dv.nodeName)) dyn = dv.nodeName;
            const snd = el.nodeName === 'sound' ? el : all(el, 'sound')[0];
            if(snd && snd.getAttribute('tempo') && !bpm) bpm = Math.round(+snd.getAttribute('tempo'));
          } else if(el.nodeName === 'backup'){ pos -= (+txt(el, 'duration') || 0) / div; }
          else if(el.nodeName === 'forward'){ pos += (+txt(el, 'duration') || 0) / div; }
          else if(el.nodeName === 'note'){
            if(kid(el, 'grace')) return;                       // ornaments carry no time
            const dur = (+txt(el, 'duration') || 0) / div;
            const isChord = !!kid(el, 'chord');
            const start = isChord ? lastStart : pos;
            if(!isChord){ pos += dur; lastStart = start; }
            const s = staff(txt(el, 'staff') || '1'), voice = txt(el, 'voice') || '1';
            if(s.voice == null) s.voice = voice;
            if(voice !== s.voice || kid(el, 'rest')) return;
            // staccato dot → art 'staccato'; a note under a slur (start … stop) → 'legato'
            const slurs = all(el, 'slur').map(x => x.getAttribute('type'));
            const starts = slurs.filter(x => x === 'start').length, stops = slurs.filter(x => x === 'stop').length;
            const inSlur = s.slur > 0 || starts > 0;
            s.slur = Math.max(0, s.slur + starts - stops);
            const art = all(el, 'staccato').length || all(el, 'staccatissimo').length ? 'staccato' : inSlur ? 'legato' : null;
            const pt = kid(el, 'pitch'); if(!pt) return;
            const m = 12 * (+txt(pt, 'octave') + 1) + STEP[txt(pt, 'step')] + (+(txt(pt, 'alter') || 0));
            const ties = kids(el, 'tie').map(t => t.getAttribute('type'));
            const prev = s.notes.slice().reverse().find(n => n.m === m);
            if(ties.includes('stop') && prev && Math.abs(prev.t + prev.d - start) < 1e-6){ prev.d += dur; return; }
            s.notes.push({ m, t: start, d: dur, v: 0.8, ...(dyn ? { dyn } : {}), ...(art ? { art } : {}) });
          }
        });
      });
      const name = names[part.getAttribute('id')] || '';
      Object.keys(staves).sort().forEach((no, i) => {
        const s = staves[no];
        if(s.notes.length) parts.push({ id: part.getAttribute('id') + '/' + no, name, upper: i === 0, clef: s.clef,
          notes: s.notes.sort((a, b) => a.t - b.t), bpm, timeSig, fifths });
      });
    });
    if(!parts.length) throw new Error('No notes found in this score');
    const avg = p => p.notes.reduce((s, n) => s + n.m, 0) / p.notes.length;
    // a melody-named part's upper staff, else the highest-sounding staff
    // (an F-clef-only score — her left-hand pieces — is then its only staff)
    const pick = parts.find(p => MELODY_NAME.test(p.name) && p.upper) || parts.slice().sort((a, b) => avg(b) - avg(a))[0];
    const fifths = pick.fifths || 0;
    const key = ['Cb','Gb','Db','Ab','Eb','Bb','F','C','G','D','A','E','B','F#','C#'][fifths + 7] || 'C';
    const workTitle = all(score, 'work-title')[0] || all(score, 'movement-title')[0];
    return MC.makeTake({ title: (meta && meta.title) || (workTitle && workTitle.textContent.trim()) || 'Sheet song',
      source: 'musicxml', bpm: pick.bpm || parts.find(p => p.bpm)?.bpm || 96,
      timeSig: pick.timeSig || [4, 4], key, notes: MC.skyline(pick.notes), ...(meta || {}) });
  }

  // ── Writer (for tests, and later "export MIDI") ───────────────────────
  function writeMidi(take, opts){
    opts = opts || {};
    const ppq = 480, bytes = [];
    const push = (...b) => bytes.push(...b);
    const vlq = v => { const out = [v & 0x7f]; while((v >>= 7)) out.unshift((v & 0x7f) | 0x80); return out; };
    const evs = [];
    take.notes.forEach(n => {
      evs.push({ tick: Math.round(n.t * ppq), on: true, m: n.m, v: Math.round((n.v || .8) * 127) });
      evs.push({ tick: Math.round((n.t + n.d) * ppq), on: false, m: n.m, v: 0 });
    });
    evs.sort((a, b) => a.tick - b.tick || (a.on - b.on));
    const trk = [];
    const us = Math.round(60000000 / (take.bpm || 120));
    trk.push(0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255);
    const ts = take.timeSig || [4,4];
    trk.push(0, 0xff, 0x58, 4, ts[0], Math.log2(ts[1]), 24, 8);
    const nm = take.trackName || 'Melody'; trk.push(0, 0xff, 0x03, nm.length, ...Array.from(nm).map(c => c.charCodeAt(0)));
    let last = 0;
    evs.forEach(e => { trk.push(...vlq(e.tick - last), e.on ? 0x90 : 0x80, e.m, e.v); last = e.tick; });
    trk.push(0, 0xff, 0x2f, 0);
    const u32 = v => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    // optional second track: the chords as block chords (Dad's part / accompaniment)
    const chords = opts.chords && take.parts && take.parts.chords && take.parts.chords.length ? take.parts.chords : null;
    const trks = [trk];
    if(chords){
      const c2 = [], ev = [];
      const cn = 'Chords'; c2.push(0, 0xff, 0x03, cn.length, ...Array.from(cn).map(c => c.charCodeAt(0)));
      chords.forEach(c => {
        const ms = c.ms || [48 + c.root, 48 + c.root + (c.minor ? 3 : 4), 48 + c.root + 7];
        ms.forEach(m => { ev.push({ tick: Math.round(c.t * ppq), on: true, m }); ev.push({ tick: Math.round((c.t + c.d) * ppq) - 1, on: false, m }); });
      });
      ev.sort((a, b) => a.tick - b.tick || (a.on - b.on));
      let last2 = 0;
      ev.forEach(e => { c2.push(...vlq(Math.max(0, e.tick - last2)), e.on ? 0x91 : 0x81, e.m, e.on ? 70 : 0); last2 = Math.max(last2, e.tick); });
      c2.push(0, 0xff, 0x2f, 0);
      trks.push(c2);
    }
    push(0x4d,0x54,0x68,0x64, ...u32(6), 0, trks.length > 1 ? 1 : 0, 0, trks.length, (ppq >> 8) & 255, ppq & 255);
    trks.forEach(t => push(0x4d,0x54,0x72,0x6b, ...u32(t.length), ...t));
    return new Uint8Array(bytes);
  }

  // ── MusicXML writer — open in MuseScore to print a proper score ───────
  // Melody on one treble staff, split into bars (ties across barlines), rests
  // in the gaps, the song's key/time/tempo, chord symbols from parts.chords.
  // Grid: 16th notes (divisions = 4).
  const KEY_FIFTHS = { C:0, G:1, D:2, A:3, E:4, B:5, 'F#':6, 'C#':7, F:-1, Bb:-2, Eb:-3, Ab:-4, Db:-5, Gb:-6, Cb:-7 };
  const STEPS_SHARP = [['C',0],['C',1],['D',0],['D',1],['E',0],['F',0],['F',1],['G',0],['G',1],['A',0],['A',1],['B',0]];
  const STEPS_FLAT  = [['C',0],['D',-1],['D',0],['E',-1],['E',0],['F',0],['G',-1],['G',0],['A',-1],['A',0],['B',-1],['B',0]];
  // 16th-note lengths that are a single written note (with dots)
  const WRITABLE = [[16,'whole',0],[12,'half',1],[8,'half',0],[6,'quarter',1],[4,'quarter',0],[3,'eighth',1],[2,'eighth',0],[1,'16th',0]];
  function pieces(len){                                  // split a length into writable notes
    const out = []; let left = len;
    while(left > 0){ const w = WRITABLE.find(x => x[0] <= left); out.push(w); left -= w[0]; }
    return out;
  }
  function writeMusicXML(song){
    const x = s => String(s).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
    const ts = song.timeSig || [4, 4], bar16 = ts[0] * 16 / ts[1];
    const keyName = String(song.key || 'C').replace(/m$/, '');
    const fifths = KEY_FIFTHS[keyName] != null ? KEY_FIFTHS[keyName] : 0;
    const spell = fifths < 0 ? STEPS_FLAT : STEPS_SHARP;
    // melody on the 16th grid, one line, no overlaps
    const line = MC.skyline(song.notes || []).map(n => ({ m: n.m, a: Math.max(0, Math.round(n.t * 4)), b: Math.max(Math.round(n.t * 4) + 1, Math.round((n.t + n.d) * 4)) }));
    line.forEach((n, i) => { if(line[i + 1] && n.b > line[i + 1].a) n.b = Math.max(n.a + 1, line[i + 1].a); });
    const chords = (song.parts && song.parts.chords) || [];
    const end = Math.max(line.length ? line[line.length - 1].b : bar16, ...chords.map(c => Math.round((c.t + c.d) * 4)));
    const nBars = Math.max(1, Math.ceil(end / bar16));
    // events: notes and rests filling every bar
    const evs = []; let pos = 0;
    line.forEach(n => { if(n.a > pos) evs.push({ a: pos, b: n.a, rest: true }); evs.push(n); pos = n.b; });
    if(pos < nBars * bar16) evs.push({ a: pos, b: nBars * bar16, rest: true });
    let body = '';
    for(let bi = 0; bi < nBars; bi++){
      const b0 = bi * bar16, b1 = b0 + bar16;
      body += `<measure number="${bi + 1}">`;
      if(bi === 0){
        body += `<attributes><divisions>4</divisions><key><fifths>${fifths}</fifths></key>` +
                `<time><beats>${ts[0]}</beats><beat-type>${ts[1]}</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>` +
                `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${Math.round(song.bpm || 90)}</per-minute></metronome></direction-type><sound tempo="${Math.round(song.bpm || 90)}"/></direction>`;
      }
      const used = new Set();
      evs.filter(e => e.a < b1 && e.b > b0).forEach(e => {
        const a = Math.max(e.a, b0), b = Math.min(e.b, b1);
        // chord symbols that start inside this event: placed before it, with an
        // <offset> when the change falls mid-note (a held note under a new chord)
        chords.forEach((c, ci) => {
          const ct = Math.round(c.t * 4);
          if(used.has(ci) || ct < a || ct >= b) return;
          used.add(ci);
          const [st, al] = spell[((c.root % 12) + 12) % 12];
          body += `<harmony><root><root-step>${st}</root-step>${al ? `<root-alter>${al}</root-alter>` : ''}</root><kind>${c.minor ? 'minor' : 'major'}</kind>` +
                  (ct > a ? `<offset>${ct - a}</offset>` : '') + `</harmony>`;
        });
        const ps = pieces(b - a);
        ps.forEach((p, pi) => {
          if(e.rest){ body += `<note><rest/><duration>${p[0]}</duration><voice>1</voice><type>${p[1]}</type>${p[2] ? '<dot/>' : ''}</note>`; return; }
          const [st, al] = spell[MC.pc(e.m)], oct = MC.octaveOf(e.m) + (st === 'C' && al < 0 ? 1 : 0) - (st === 'B' && al > 0 ? 1 : 0);
          const tieStart = pi < ps.length - 1 || b < e.b, tieStop = pi > 0 || a > e.a;
          body += `<note><pitch><step>${st}</step>${al ? `<alter>${al}</alter>` : ''}<octave>${oct}</octave></pitch>` +
                  `<duration>${p[0]}</duration>${tieStop ? '<tie type="stop"/>' : ''}${tieStart ? '<tie type="start"/>' : ''}` +
                  `<voice>1</voice><type>${p[1]}</type>${p[2] ? '<dot/>' : ''}` +
                  (tieStart || tieStop ? `<notations>${tieStop ? '<tied type="stop"/>' : ''}${tieStart ? '<tied type="start"/>' : ''}</notations>` : '') + `</note>`;
        });
      });
      body += '</measure>';
    }
    return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="3.1"><work><work-title>${x(song.title || 'Song')}</work-title></work>
<identification><encoding><software>Pitch Trainer</software></encoding></identification>
<part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list>
<part id="P1">${body}</part></score-partwise>`;
  }

  // ── .mxl (zipped MusicXML, MuseScore's default export) ────────────────
  // A minimal ZIP reader: central directory → META-INF/container.xml names
  // the score → inflate it with the browser's own DecompressionStream
  // ('deflate-raw'; Safari 16.4+, Chrome 80+, Node 18+). No library.
  async function unzipMxl(buf){
    const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for(let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if(dv.getUint32(i, true) === 0x06054b50){ eocd = i; break; }
    if(eocd < 0) throw new Error('Not a .mxl file (no zip directory)');
    const entries = {};
    let p = dv.getUint32(eocd + 16, true);
    for(let k = dv.getUint16(eocd + 10, true); k > 0; k--){
      if(dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      entries[new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen))] = { method, size, local };
      p += 46 + nlen + xlen + clen;
    }
    const read = async name => {
      const e = entries[name]; if(!e) return null;
      const start = e.local + 30 + dv.getUint16(e.local + 26, true) + dv.getUint16(e.local + 28, true);
      const data = u8.subarray(start, start + e.size);
      if(e.method === 0) return new TextDecoder().decode(data);
      if(e.method !== 8) throw new Error('Unsupported .mxl compression');
      const out = new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')));
      return out.text();
    };
    const container = await read('META-INF/container.xml');
    const root = container && (container.match(/full-path="([^"]+)"/) || [])[1];
    const name = root || Object.keys(entries).find(n => /\.(musicxml|xml)$/i.test(n) && !/^META-INF\//.test(n));
    const xml = name && await read(name);
    if(!xml) throw new Error('No score inside this .mxl');
    return xml;
  }
  // a file's text: plain MusicXML as is, .mxl unzipped (zip files start "PK")
  async function musicXMLText(buf){
    const u8 = new Uint8Array(buf);
    return u8[0] === 0x50 && u8[1] === 0x4b ? unzipMxl(buf) : new TextDecoder().decode(u8);
  }

  // A sheet photo read by the OMR server: its MusicXML keeps key, time and
  // ties; the token string ("C4:1 R:0.5 …") is the fallback for old servers
  // or MusicXML that doesn't parse.
  function fromOmr(tokens, xml, meta){
    meta = { source: 'omr', ...(meta || {}) };
    if(xml){
      try{
        const song = parseMusicXML(xml, meta);
        if(song.notes && song.notes.length) return song;
      }catch(e){ /* fall through to the tokens */ }
    }
    return MC.fromTokens(tokens || '', meta);
  }

  const SongFile = { parseMidi, parseMusicXML, musicXMLText, fromOmr, writeMidi, writeMusicXML };
  if(typeof module !== 'undefined' && module.exports) module.exports = SongFile;
  else root.SongFile = SongFile;
})(typeof window !== 'undefined' ? window : globalThis);
