/* songs.js — Songs tab: shelf, colour lane / colour staff, follow engine.
   Classic script → window.Songs. Depends on music-core.js.

   const songs = Songs.create({
     host,                 // element the shelf + player render into
     getKb:  () => kb,     // Piano v2 instance (piano.js) — targets/flash/wobble
     getLevel: () => level,
     getLabels: () => 'solfege',
     audio:  () => AudioContext (already resumed inside a gesture),
     playNote(ac, midi, when, dur, {vel, tag}),  // scheduled note (sound.js)
     cancelNotes(tag),                // stop every note scheduled with tag
     click(ac, when, accent),         // metronome click
     avatar: () => dataURL|null,
     onOpen(take) / onClose(),        // index.html adjusts the keyboard
   });
   songs.onKey(m)   — call from the keyboard's note-on
   songs.show() / songs.hide() / songs.refresh()

   Follow modes:
   - wait   : the next key pulses; nothing moves until it's pressed. No timing
              pressure, wrong keys get a gentle wobble — never a buzzer.
   - timed  : 🎵 Play along — the music plays and the notes scroll to the
              line after a one-bar count-in; presses are graded against the
              beat with a per-level window (Sprout: generous, never scored down).
   - demo   : 👂 Listen — the app plays it, the notes scroll, keys light up.
*/
(function(){
  'use strict';
  const MC = window.MusicCore;
  const STICKER_KEY = MC.adoptKey('musicEco_stickers');      // env-scoped (MusicCore.ns)
  const LATENCY_KEY = MC.adoptKey('musicEco_latencyMs');
  // Kid mode: the song a grown-up set for this week, and the songs she has finished (newest first)
  const WEEK_KEY = MC.ns('pitchTrainer_thisWeek');
  const LEARNED_KEY = MC.ns('pitchTrainer_learned');
  const KID_COPY = {
    en: { week: 'This week', class: 'Class songs', book: 'My book', own: 'My songs', library: 'Song library',
      stars: (n) => n + ' of 3 stars', ready: 'Listen or play', review: 'Review the marked score',
      match: { right: 'Right note', higher: 'Play higher', lower: 'Play lower', ok: 'On the beat', early: 'Early', late: 'Late',
        soft: 'Soft', loud: 'Loud', sticky: 'Sticky', smooth: 'Smooth' } },
    'zh-hant': { week: '本週歌曲', class: '課堂歌曲', book: '我的課本', own: '我的歌曲', library: '歌曲庫',
      stars: (n) => '獲得 ' + n + ' 顆星（共 3 顆）', ready: '聽一聽，或開始彈奏', review: '查看有標記的樂譜',
      match: { right: '音符正確', higher: '彈高一點', lower: '彈低一點', ok: '拍子正確', early: '太早', late: '太晚',
        soft: '輕聲', loud: '響亮', sticky: '短音', smooth: '連奏' } },
    'zh-hans': { week: '本周歌曲', class: '课堂歌曲', book: '我的课本', own: '我的歌曲', library: '歌曲库',
      stars: (n) => '获得 ' + n + ' 颗星（共 3 颗）', ready: '听一听，或开始弹奏', review: '查看有标记的乐谱',
      match: { right: '音符正确', higher: '弹高一点', lower: '弹低一点', ok: '拍子正确', early: '太早', late: '太晚',
        soft: '轻声', loud: '响亮', sticky: '短音', smooth: '连奏' } },
  };
  const kidCopy = () => KID_COPY[document.documentElement.lang.toLowerCase()] || KID_COPY.en;
  const FLAT_KEYS = new Set(['F','Bb','Eb','Ab','Db','Gb']);
  const DIATONIC = { C:0, D:1, E:2, F:3, G:4, A:5, B:6 };
  const SHARP_SPELL = [['C',''],['C','♯'],['D',''],['D','♯'],['E',''],['F',''],['F','♯'],['G',''],['G','♯'],['A',''],['A','♯'],['B','']];
  const FLAT_SPELL  = [['C',''],['D','♭'],['D',''],['E','♭'],['E',''],['F',''],['G','♭'],['G',''],['A','♭'],['A',''],['B','♭'],['B','']];

  const CSS = `
  #songsView{width:100%;max-width:1100px;display:none;flex-direction:column;gap:8px;}
  .sg-shelf h3{font-size:.72rem;letter-spacing:.08em;text-transform:uppercase;color:var(--text-2);margin:6px 2px;}
  .sg-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px;}
  .sg-card{background:var(--surface);border:2px solid var(--line);border-radius:14px;padding:12px 8px;cursor:pointer;
    display:flex;flex-direction:column;align-items:center;gap:4px;color:var(--text);font-weight:700;font-size:.8rem;
    text-align:center;transition:transform .1s,border-color .15s;position:relative;}
  .sg-card:active{transform:scale(.96);}
  .sg-card .ic{font-size:2rem;line-height:1;}
  .sg-practice{grid-template-columns:repeat(auto-fill,minmax(150px,1fr));}
  .sg-card.sg-today{background:var(--today-bg,linear-gradient(135deg,#2a1f5a,#1b2f5a));border-color:var(--accent);grid-column:span 2;}
  .sg-card.sg-add{border-style:dashed;border-color:var(--line-strong);background:var(--surface);}
  .sg-card .st{font-size:.68rem;color:var(--gold);min-height:1em;}
  .sg-card .len{font-size:.66rem;font-weight:600;color:var(--text-2);}
  .sg-arr{font-size:.74rem;font-weight:700;color:var(--text-2);font-variant-numeric:tabular-nums;min-width:6.5em;}
  .sg-card .dots{display:flex;gap:2px;justify-content:center;flex-wrap:wrap;max-width:100%;}
  .sg-card .dots i{width:7px;height:7px;border-radius:50%;}
  .sg-card .del{position:absolute;top:4px;right:6px;font-size:.7rem;color:var(--text-3);padding:2px 4px;}
  .sg-empty{font-size:.74rem;color:var(--text-3);padding:4px 2px;}
  .sg-top{display:flex;align-items:center;gap:6px 8px;flex-wrap:wrap;}
  .sg-top .t{flex:1 1 55%;font-weight:800;font-size:.95rem;color:var(--text);text-align:center;}
  .sg-top .sg-ctrl{flex:1 1 100%;}
  @media(min-width:700px){.sg-top .sg-ctrl{flex:0 1 auto;} .sg-top .t{flex:1 1 auto;}}
  @media(orientation:landscape) and (max-height:500px){
    .sg-top .t{display:none;} .sg-top .sg-ctrl{flex:1 1 auto;justify-content:flex-start;}
    .sg-btn{padding:5px 10px;} .sg-ctrl label{display:none;}
  }
  .sg-btn{background:var(--surface-2);border:2px solid var(--line-strong);color:var(--text);border-radius:12px;padding:7px 12px;
    font-size:.8rem;font-weight:700;cursor:pointer;}
  .sg-btn.sel{background:var(--sel);color:var(--on-sel);border-color:var(--accent);}
  .sg-btn.go{background:var(--primary);border-color:var(--primary);color:var(--on-primary);}
  .sg-btn:disabled{opacity:.45;cursor:default;}
  .sg-views{display:flex;gap:4px;justify-content:center;}
  .sg-views .sg-btn{padding:5px 12px;font-size:.76rem;}
  .sg-media video{display:block;max-height:28vh;max-width:100%;margin:0 auto;border-radius:10px;background:#000;}
  @media(orientation:landscape) and (max-height:500px){.sg-media video{max-height:22vh;}}
  .sg-canvas{width:100%;display:block;border-radius:12px;background:var(--stage);border:1px solid var(--line);touch-action:pan-y;}
  .sg-field{position:relative;}
  .sg-field.fall .sg-canvas{border-radius:12px 12px 0 0;border-bottom:none;}
  .sg-cue,.sg-gear{display:none;}
  /* list shelf (Sunset Stage): Today / Echo rows, folders of songs, amber ▶ */
  .sg-list{display:flex;flex-direction:column;gap:8px;width:100%;max-width:780px;margin:0 auto;}
  .sg-list .sg-row,.sg-list summary{display:flex;align-items:center;gap:12px;width:100%;min-height:46px;padding:6px 14px;cursor:pointer;
    background:transparent;border:2px solid var(--line-strong);border-radius:7px;color:var(--text);font:inherit;font-size:1.1rem;font-weight:600;text-align:left;list-style:none;}
  .sg-list summary::-webkit-details-marker{display:none;}
  .sg-list .chev{margin-left:auto;font-size:1.3rem;transition:transform .15s;}
  .sg-list details[open]>summary .chev{transform:rotate(90deg);}
  .sg-list details[open]{border:2px solid var(--line-strong);border-radius:7px;}
  .sg-list details[open]>summary{border:none;border-bottom:2px solid var(--line);border-radius:0;background:var(--surface-2);}
  .sg-list .sg-songs{display:flex;flex-direction:column;padding:2px 10px 6px 30px;}
  .sg-list .sg-card.sg-song{width:100%;font:inherit;flex-direction:row;justify-content:flex-start;gap:12px;padding:8px 6px;min-height:44px;background:transparent;border:none;
    border-bottom:1px solid var(--line);border-radius:0;box-shadow:none;font-size:1.05rem;font-weight:600;color:var(--text);text-align:left;}
  .sg-list .sg-card.sg-song:last-child{border-bottom:none;}
  .sg-list .sg-song .go{margin-left:auto;background:var(--gold);color:var(--on-sel);border-radius:5px;padding:3px 14px;font-size:.85rem;}
  .sg-list .sg-rowwrap{display:flex;align-items:center;gap:4px;border-bottom:1px solid var(--line);}
  .sg-list .sg-rowwrap:last-child{border-bottom:none;} .sg-list .sg-rowwrap .sg-card.sg-song{border-bottom:none;}
  .sg-list .sg-delbtn{flex:none;min-width:44px;min-height:44px;background:transparent;border:none;color:var(--text-3);font:inherit;font-size:.9rem;cursor:pointer;}
  #songsView.sg-fallview .sg-cue{display:flex;align-items:center;gap:12px;padding:2px 4px;min-height:48px;}
  .sg-cue b{font-size:1rem;letter-spacing:.06em;color:var(--text);white-space:nowrap;}
  .sg-cue b em{font-style:normal;color:var(--gold);}
  .sg-oct{display:inline-block;width:18px;height:18px;margin-left:10px;vertical-align:-2px;background:var(--c);}
  .sg-oct.circle{border-radius:50%;} .sg-oct.square{border-radius:3px;} .sg-oct.triangle{clip-path:polygon(50% 4%,100% 96%,0 96%);}
  .sg-rough{margin:4px 0 8px;padding:6px 10px;border-left:3px solid var(--gold);background:var(--surface-2);font-size:.85rem;color:var(--text);}
  .sg-piano-practice{display:none;}
  #songsView.sg-piano-mode .sg-piano-practice{display:grid;gap:10px;}
  #songsView.sg-piano-mode :is(.sg-cue,.sg-field,.sg-prog,.sg-media,.sg-arr){display:none;}
  #songsView.sg-piano-mode details.sg-grown .sg-ctrl{display:none;}
  .sg-piano-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;}
  .sg-piano-bar button{min-height:44px;}
  .sg-piano-input{color:var(--text-2);font-size:.9rem;}
  .sg-piano-targets{display:flex;justify-content:center;align-items:end;gap:clamp(14px,4vw,42px);
    min-height:clamp(156px,30svh,280px);padding:16px;border:1px solid var(--line-strong);
    border-bottom:3px solid var(--now);border-radius:6px 6px 0 0;background:var(--stage);}
  .sg-piano-note{display:grid;justify-items:center;align-content:center;gap:8px;min-width:clamp(83px,14vw,168px);
    min-height:clamp(80px,18svh,150px);padding:8px;color:var(--text);border:2px solid var(--c,var(--line-strong));
    border-radius:8px;font:700 clamp(2rem,7vw,5.25rem)/1 Pixelify,ui-monospace,monospace;}
  .sg-piano-note .sg-oct{margin-left:0;}
  .sg-piano-message{min-height:1.5em;color:var(--text);text-align:center;}
  .sg-piano-message[data-state="correct"]{color:var(--now);}
  .sg-piano-count{display:flex;gap:6px;align-items:center;}
  .sg-piano-count i{width:12px;height:12px;border:1px solid var(--line-strong);border-radius:2px;}
  .sg-piano-count i[data-done]{background:var(--now);}
  .sg-piano-actions{display:flex;align-items:center;gap:6px;}
  /* Musicland's child shelf and score desk share the same ink, paper and controls. */
  #songsView:has(.sg-kidhome){align-self:stretch;max-width:none;flex:1;min-height:0;}
  .sg-kidhome{display:grid;grid-template-columns:minmax(0,1fr);gap:clamp(14px,2.5svh,24px);
    align-content:start;min-height:0;flex:1;overflow:auto;padding:4px 5px 8px;}
  .sg-feature{display:grid;gap:8px;}
  .sg-feature h2{font:700 clamp(1.15rem,3.5vw,1.65rem)/1.12 Pixelify,system-ui,sans-serif;color:var(--text);}
  .sg-week{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:clamp(12px,3vw,32px);
    width:100%;min-height:clamp(108px,19svh,166px);padding:clamp(12px,2.8vw,28px);border:0;border-radius:22px;
    background:#f7dda9;color:#30213e;cursor:pointer;text-align:left;box-shadow:0 6px 20px #120e2433;}
  .sg-week .nm{font:700 clamp(1.55rem,5.8vw,3.2rem)/1.04 Pixelify,system-ui,sans-serif;overflow-wrap:anywhere;}
  .sg-week .go{display:grid;place-items:center;width:clamp(48px,9vw,72px);aspect-ratio:1;border-radius:50%;background:#342750;color:#fff3d7;}
  .sg-week .go::before{content:'';width:21px;height:24px;background:currentColor;clip-path:polygon(0 0,100% 50%,0 100%);margin-left:4px;}
  .sg-cover{position:relative;display:grid;place-items:center;isolation:isolate;width:56px;aspect-ratio:1;
    border-radius:14px;background:var(--cover,#bce3d5);color:#30213e;overflow:hidden;}
  .sg-cover .ic{font:2rem/1 system-ui,sans-serif;}
  .sg-week .sg-cover{width:clamp(64px,14vw,116px);border-radius:20px;}
  .sg-week .sg-cover .ic{font-size:clamp(2.45rem,7vw,5rem);}
  .sg-cover .melody{position:absolute;inset:20% 12%;background:repeating-linear-gradient(to bottom,#39285238 0 1px,transparent 1px 25%);}
  .sg-cover .melody i{position:absolute;left:var(--x);bottom:var(--y);width:19%;aspect-ratio:1.3;
    border-radius:50%;background:#38284e;transform:rotate(-23deg);box-shadow:inset 0 -3px var(--pitch);}
  .sg-cover .melody i::after{content:'';position:absolute;right:0;bottom:40%;width:1.5px;height:100%;background:#38284e;
    transform:rotate(23deg);transform-origin:bottom;}
  .sg-kidfolders{display:flex;gap:8px;flex-wrap:wrap;}
  .sg-kidfolders button{display:flex;align-items:center;gap:8px;min-height:44px;padding:6px 14px;border:1px solid #81739c;
    border-radius:12px;background:transparent;color:var(--text);font:700 .92rem/1.2 system-ui,sans-serif;cursor:pointer;}
  .sg-kidfolders button[aria-pressed="true"]{background:#d6c9ed;border-color:#d6c9ed;color:#30213e;}
  .sg-kidlibrary{padding:3px 0 8px;}
  .sg-learned{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:8px 14px;align-content:start;}
  .sg-tile{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:12px;min-height:68px;padding:6px 12px 6px 6px;
    border:0;border-radius:14px;background:#33294e;color:var(--text);cursor:pointer;text-align:left;font:700 1rem/1.22 system-ui,sans-serif;}
  .sg-tile .nm{overflow-wrap:anywhere;}
  .sg-tile .go{width:9px;height:9px;border-top:2px solid #d6c9ed;border-right:2px solid #d6c9ed;transform:rotate(45deg);}
  .sg-kidhome [hidden],#songsView.sg-kid-on [hidden]{display:none !important;}
  .sg-kidhome button:focus-visible,#songsView.sg-kid-on button:focus-visible{outline:3px solid var(--now);outline-offset:2px;}
  .sg-kidhome button,.sg-kidbtns button,#songsView.sg-kid-on .sg-piano-result button{transition:transform 120ms cubic-bezier(.23,1,.32,1);}
  .sg-kidhome button:active,.sg-kidbtns button:active,#songsView.sg-kid-on .sg-piano-result button:active{transform:scale(.97);}
  @media(hover:hover) and (pointer:fine){
    .sg-tile:hover{background:#463765;}
    .sg-week:hover .go{background:#533c70;}
  }

  #songsView.sg-kid-on :is(#sgGear,#sgOptions,.sg-part-name,.sg-piano-count,.sg-piano-cards){display:none;}
  #songsView.sg-kid-on.sg-piano-mode{min-height:0;flex:1;}
  #songsView.sg-kid-on .sg-top{flex:none;}
  body #songsView.sg-kid-on.sg-piano-mode .sg-piano-practice{display:grid;flex:1;min-height:0;
    grid-template-columns:minmax(0,2fr) minmax(236px,1fr);gap:12px;align-items:stretch;padding-block:8px;}
  #songsView.sg-kid-on,#pianoHost.kid-piano{--sg-ease-out:cubic-bezier(.23,1,.32,1);}
  .sg-kidstage{position:relative;display:grid;grid-template-rows:auto minmax(0,min(52vw,310px));align-content:center;min-width:0;min-height:0;
    border-radius:20px;background:#fff8e8;padding:10px 12px 4px;box-shadow:inset 0 -4px #e9d9b9;}
  .sg-kidbeat{display:flex;justify-content:center;align-items:center;gap:12px;min-height:30px;}
  .sg-kidbeat i{width:12px;height:12px;border-radius:50%;background:#e6d9bd;border:1px solid #ac9c7e;}
  .sg-kidbeat i:first-of-type{width:17px;height:17px;}
  .sg-kidbeat i[data-on]{background:#f9b933;border-color:#935218;transform:scale(1.2);}
  .sg-kidbeat .n{position:absolute;top:6px;right:9px;z-index:2;display:grid;place-items:center;pointer-events:none;
    min-width:44px;min-height:32px;padding:2px 8px;border-radius:10px;
    font:800 clamp(1.2rem,3.5vw,2rem)/1 Pixelify,system-ui,sans-serif;color:#583410;background:#f8dda5;}
  .sg-kidbeat .n:not(:has(b:not(:empty))){display:none;}
  .sg-kidsheet,.sg-kidcredits{position:relative;overflow:hidden;min-width:0;min-height:0;}
  .sg-kidsheet svg{width:100%;height:100%;display:block;}
  .sg-kidsheet.sg-kidreview{overflow-x:auto;overscroll-behavior-x:contain;scrollbar-color:#917b55 #eee1c8;}
  .sg-sheet-mark{--sg-mark-offset:14px;}
  .sg-sheet-mark[data-side="before"]{transform:translateX(calc(-1 * var(--sg-mark-offset)));}
  .sg-sheet-mark[data-side="after"]{transform:translateX(var(--sg-mark-offset));}
  .sg-match{color:#eee5ff;}
  .sg-match[data-match="on"]{color:#bcebdc;}
  .sg-match[data-match="off"]{color:#f8d67e;}
  .sg-match[data-match="wrong"]{color:#ffaba5;}
  .sg-kidlatest{display:flex;flex-wrap:wrap;justify-content:center;gap:4px 8px;text-align:center;font:700 .85rem/1.2 system-ui,sans-serif;}
  .sg-kidlatest:empty{display:none;}
  .sg-kidlatest .sg-match{padding:3px 6px;border-radius:8px;background:#29203e;}
  .sg-kidcredits{position:absolute;inset:0;z-index:1;pointer-events:none;}
  .sg-kidbeat i[data-idle]{background:#f8ca63;border-color:#ab741a;transform:scale(1.16);}
  .sg-kidring{position:absolute;pointer-events:none;z-index:1;}
  .sg-kidring .face{position:absolute;inset:0;border-radius:50%;border:clamp(2px,.35vw,4px) solid #f2b84b;
    box-shadow:0 0 0 4px #f2b84b38,inset 0 0 0 3px #ffffff99;}
  .sg-kidring .combo{position:absolute;left:calc(100% - 6px);top:70%;min-width:1.4em;padding:2px 4px;border-radius:1em;
    background:#f7dda9;color:#583410;text-align:center;font:900 .9rem/1 system-ui,sans-serif;font-variant-numeric:tabular-nums;
    transition:opacity 135ms var(--sg-ease-out);}
  .sg-kidring .combo:empty{display:none;}
  .sg-kidring .combo:not([data-visible]){opacity:0;}
  .sg-kidnow .gauge{position:relative;display:block;width:clamp(110px,22vw,200px);height:14px;border-radius:7px;background:#3d3260;border:2px solid var(--line-strong);overflow:visible;}
  .sg-kidnow .gauge .track{position:absolute;inset:0;overflow:hidden;border-radius:5px;}
  .sg-kidnow .gauge i{display:block;height:100%;border-radius:5px;background:#9ad7c2;transform:scaleX(0);transform-origin:left;}
  .sg-kidnow .gauge[data-rise] i{transition:transform 180ms var(--sg-ease-out);}
  .sg-kidnow .gauge.pass i{background:#f6c64f;}
  .sg-kidnow .gauge em{position:absolute;top:-4px;bottom:-4px;width:3px;margin-left:-1px;background:#f6c64f;border-radius:2px;}
  .sg-kidnow .gauge .shine{position:absolute;inset:0;width:45%;opacity:0;
    background:linear-gradient(105deg,transparent,#fff8e8cb,transparent);}
  .sg-kidnow .gauge .spark{position:absolute;left:-6px;top:-9px;width:15px;height:15px;opacity:0;
    background:#ffe6a0;clip-path:polygon(50% 0,61% 38%,100% 50%,61% 62%,50% 100%,39% 62%,0 50%,39% 38%);}
  .sg-hit{position:absolute;}
  .sg-hit .flash,.sg-hit i{position:absolute;top:50%;left:50%;}
  .sg-hit .flash{inset:0;border:4px solid #ffbc37;border-radius:50%;box-shadow:0 0 0 2px #fff4bc;
    animation:sgHitFlash 220ms var(--sg-ease-out) both;}
  .sg-hit.soft .flash{border:2px solid #a88abe;box-shadow:none;animation-name:sgHitRipple;}
  .sg-hit i{width:var(--size);height:var(--size);margin:calc(var(--size) / -2);background:#cf8c26;
    clip-path:polygon(50% 0,65% 35%,100% 50%,65% 65%,50% 100%,35% 65%,0 50%,35% 35%);
    animation:sgHitSpark 260ms var(--sg-ease-out) both;}
  .sg-hit i:nth-of-type(3n){background:#9870ae;}
  @keyframes sgHitFlash{from{transform:scale(1.02);opacity:1;} to{transform:scale(1.32);opacity:0;}}
  @keyframes sgHitRipple{from{transform:scale(.98);opacity:.8;} to{transform:scale(1.18);opacity:0;}}
  @keyframes sgHitSpark{
    from{transform:translate(var(--start-x),var(--start-y)) scale(.9);}
    to{transform:translate(var(--x),var(--y)) rotate(35deg) scale(.6);opacity:0;}
  }
  .sg-credit{position:absolute;display:block;padding:4px 8px;border-radius:14px;background:#ffcf65;color:#3b281f;
    font:800 1.08rem/1 system-ui,sans-serif;white-space:nowrap;box-shadow:0 2px 8px #69431e36;
    animation:sgCredit 290ms var(--sg-ease-out) both;}
  .sg-credit.soft{padding:2px 5px;background:#ebe0f4;color:#5a3c70;font-size:.92rem;box-shadow:none;animation-name:sgCreditSoft;}
  @keyframes sgCredit{
    0%{transform:translate(-50%,-75%) scale(.88);}
    34%{transform:translate(-50%,-122%) scale(1.08);}
    69%{opacity:1;}
    100%{transform:translate(-50%,-172%);opacity:0;}
  }
  @keyframes sgCreditSoft{
    0%{transform:translate(-50%,-80%) scale(.92);opacity:.9;}
    50%{opacity:.9;}
    100%{transform:translate(-50%,-135%);opacity:0;}
  }

  .sg-kidside{position:relative;display:grid;grid-template-rows:minmax(0,1fr) auto;min-width:0;min-height:0;
    padding:12px;border-radius:20px;background:#33294e;}
  .sg-kidcoach{display:grid;align-content:center;justify-items:center;gap:10px;min-height:0;padding:44px 0 0;}
  #songsView.sg-kid-on .sg-piano-message{min-height:0;margin:0;padding:0;text-align:center;
    font:700 clamp(.95rem,2.5vw,1.35rem)/1.14 system-ui,sans-serif;text-wrap:balance;}
  #songsView.sg-kid-on .sg-piano-message:empty{display:none;}
  .sg-kidparent{position:absolute;top:6px;right:6px;width:44px;height:44px;border-radius:13px;border:1px solid #81739c;
    background:#33294e;color:#eee5ff;font-size:1.15rem;cursor:pointer;touch-action:none;-webkit-user-select:none;user-select:none;z-index:1;}
  .sg-piano-practice[data-parent] .sg-kidparent{border-color:var(--now);background:#493b65;}
  .sg-kidparent-panel{display:none;}
  .sg-piano-practice[data-parent] .sg-kidside{grid-template-rows:auto minmax(0,1fr) auto;gap:6px;}
  .sg-piano-practice[data-parent] .sg-kidcoach{justify-items:start;padding:0 46px 0 0;min-height:42px;}
  .sg-piano-practice[data-parent] .sg-kidparent-panel{display:grid;align-content:start;gap:8px;overflow:auto;
    overscroll-behavior:contain;scrollbar-color:#9f8ebd transparent;padding:3px;}
  .sg-piano-practice[data-parent] :is(.sg-kidnow,.sg-kidlatest,.sg-kidsum .stars,.sg-kidsum .bunny){display:none;}
  .sg-kidgoals{display:flex;gap:5px;align-items:center;flex-wrap:wrap;}
  .sg-kidgoals button{width:44px;height:44px;border-radius:10px;border:1px solid #81739c;background:#2a2242;font-size:1.3rem;cursor:pointer;}
  .sg-kidgoals button[aria-pressed="true"]{border-color:var(--now);background:#4a625e;}
  .sg-kidgoals .sep{height:22px;width:1px;background:#81739c;}
  .sg-kidfb{list-style:none;margin:0;padding:0;display:grid;gap:6px;}
  .sg-kidfb li{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:10px;background:#29203e;color:var(--text);font-size:.84rem;}
  .sg-kidfb li[data-wait]{opacity:.65;}
  .sg-kidfb li[data-now]{outline:2px solid var(--now);}
  .sg-kidfb li i{display:grid;place-items:center;min-width:42px;height:28px;padding:0 6px;border-radius:9px;
    background:var(--c);color:#111;font-size:.9rem;font-weight:800;font-style:normal;}
  .sg-kidfb li .ok{color:var(--now);} .sg-kidfb li .ask{margin-left:auto;font-size:1.1rem;}
  .sg-kidfb li > span{display:flex;flex-wrap:wrap;gap:2px 6px;}
  .sg-kidnow{display:grid;justify-items:center;gap:12px;min-width:0;}
  .sg-kidnow .big{display:grid;place-items:center;min-width:clamp(100px,13vw,162px);aspect-ratio:1;
    border-radius:50%;background:var(--c);color:#231933;font:700 clamp(3rem,8vw,5.3rem)/1 Pixelify,system-ui,sans-serif;}
  .sg-kidnow .big.on{outline:3px solid var(--now);outline-offset:4px;}
  .sg-piano-practice[data-complete]:not([data-parent]) .sg-kidcoach{padding-inline:0;}
  .sg-piano-practice[data-complete] .sg-kidnow,.sg-piano-practice:not([data-parent]) .sg-kidsum .detail{display:none;}
  .sg-kidsum{color:var(--text);font-size:.88rem;}
  .sg-kidsum:has(.stars[hidden]),.sg-kidsum.detail:empty{display:none;}
  .sg-kidsum.celebrate{display:flex;align-items:center;justify-content:center;gap:10px;}
  .sg-kidsum .stars{display:flex;align-items:center;justify-content:center;gap:10px;color:#fbd77e;font-size:clamp(2.1rem,5vw,3.5rem);line-height:1;}
  .sg-kidsum .stars .empty{color:#c8b9e6;}
  .sg-kidsum .bunny{display:block;width:clamp(32px,5vw,48px);height:auto;image-rendering:pixelated;transform-origin:50% 90%;}
  .sg-kidsum .stars span{animation:sgStarLand 290ms var(--sg-ease-out) both;}
  .sg-kidsum .stars span:nth-child(2){animation-delay:65ms;}
  .sg-kidsum .stars span:nth-child(3){animation-delay:130ms;}
  .sg-kidsum .bunny{animation:sgBunnyCheer 380ms var(--sg-ease-out) 130ms both;}
  @keyframes sgStarLand{
    from{transform:translateY(-35%) rotate(-12deg) scale(.9);opacity:0;}
    52%{transform:translateY(5%) rotate(3deg) scale(1.12);opacity:1;}
    to{transform:none;}
  }
  @keyframes sgBunnyCheer{
    from,to{transform:none;}
    34%{transform:translateY(-22%) rotate(-9deg);}
    68%{transform:translateY(0) rotate(7deg) scale(1.05,.95);}
  }
  #songsView.sg-kid-on .sg-piano-targets{min-height:0;padding:0;border:0;background:none;}
  #songsView.sg-kid-on .sg-piano-targets:has(.sg-piano-result[hidden]){display:none;}
  #songsView.sg-kid-on .sg-piano-result{display:flex;justify-content:center;gap:8px;flex-wrap:wrap;}
  #songsView.sg-kid-on .sg-piano-result button{min-width:48px;min-height:48px;border:1px solid #a99ac6;border-radius:13px;
    background:#45375e;color:#fff8e8;font:750 1.1rem/1.15 system-ui,sans-serif;}
  #songsView.sg-kid-on .sg-piano-result button[data-primary]{min-width:128px;background:#bcebdc;border-color:#bcebdc;color:#27203e;}
  #songsView.sg-kid-on [data-complete] [data-piano-action="again"]{position:relative;}
  #songsView.sg-kid-on [data-complete] [data-piano-action="again"]::after{content:'';position:absolute;inset:-1px;
    border:2px solid #bcebdc;border-radius:inherit;pointer-events:none;opacity:0;animation:sgAgain 330ms var(--sg-ease-out) 250ms both;}
  @keyframes sgAgain{from{transform:scale(1);opacity:0;} 24%{opacity:.8;} to{transform:scale(1.08,1.16);opacity:0;}}

  #pianoHost.kid-piano .pv2-k{transition:transform 105ms var(--sg-ease-out);transform-origin:50% 0;}
  #pianoHost.kid-piano .pv2-k.down{transform:scaleY(.98);transition-duration:45ms;}

  .sg-kidbtns,.sg-kidbtns .sg-kidtools{display:flex;gap:5px;align-items:center;}
  .sg-kidbtns{gap:10px;margin-left:auto;}
  .sg-kidbtns .sg-kidtools + .sg-kidtools{padding-left:10px;border-left:1px solid #81739c;}
  .sg-kidbtns button{display:grid;place-items:center;width:44px;height:44px;padding:0;border-radius:12px;
    border:1px solid #81739c;background:#33294e;color:#fff8e8;font-size:1.35rem;line-height:1;cursor:pointer;}
  .sg-kidbtns button:disabled{opacity:.5;}
  .sg-kidbtns button[data-keys]{font-size:.94rem;font-weight:800;}
  .sg-kidbtns button[aria-pressed="true"]{border-color:var(--now);background:#3a5558;}
  .sg-kidbtns button[data-next]{color:#30213e;background:#f7dda9;border-color:#f7dda9;animation:sgNext 1.1s ease-in-out 3;}
  @keyframes sgNext{50%{transform:scale(1.06);}}
  #songsView.sg-kid-on,.sg-kidhome{font-variant-ligatures:none;font-feature-settings:"liga" 0,"clig" 0,"calt" 0,"dlig" 0;}
  @media(max-width:820px) and (orientation:portrait){
    body #songsView.sg-kid-on.sg-piano-mode .sg-piano-practice{grid-template-columns:minmax(0,1fr);
      grid-template-rows:minmax(0,1fr) auto;gap:8px;}
    body #songsView.sg-kid-on.sg-piano-mode .sg-piano-practice[data-parent]{grid-template-rows:minmax(0,1fr) minmax(0,1fr);}
    .sg-kidstage{padding:8px 6px 4px;}
    .sg-kidside{padding:9px 12px;}
    .sg-kidcoach{grid-template-columns:minmax(0,1fr) auto;min-height:84px;padding:0 48px 0 0;}
    .sg-kidnow{grid-column:2;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:14px;}
    .sg-kidcoach:has(.sg-piano-message:empty) .sg-kidnow{grid-column:1/-1;}
    .sg-kidnow .gauge{width:clamp(60px,18vw,144px);}
    .sg-kidnow .big{min-width:60px;font-size:2.25rem;}
    .sg-kidlatest{grid-column:1/-1;}
    .sg-piano-practice[data-complete]:not([data-parent]) .sg-kidcoach{min-height:52px;grid-template-columns:1fr;}
    .sg-piano-practice[data-complete]:not([data-parent]) .sg-kidside{gap:6px;}
  }
  @media(max-width:650px) and (orientation:portrait){
    #songsView.sg-kid-on .sg-kidbtns{grid-row:2;grid-column:1/-1;margin:0;justify-content:space-between;}
    .sg-sheet-mark{--sg-mark-offset:20px;}
    .sg-sheet-mark circle{r:18px;}
    .sg-sheet-mark text{font-size:26px;}
  }
  @media(651px <= width <= 820px) and (orientation:portrait){
    .sg-learned{grid-template-columns:repeat(auto-fit,minmax(270px,1fr));}
    .sg-kidstage{grid-template-rows:auto minmax(0,min(48vw,360px));}
    .sg-kidside{padding:12px 16px;}
    .sg-kidcoach{min-height:118px;padding-inline:48px;column-gap:20px;}
    .sg-kidnow .big{min-width:80px;font-size:3rem;}
    .sg-kidlatest{font-size:1rem;}
    .sg-kidlatest .sg-match{padding:4px 8px;}
    .sg-piano-practice[data-complete]:not([data-parent]) .sg-kidcoach{min-height:88px;}
  }
  @media(max-height:500px) and (orientation:landscape){
    .sg-kidhome{grid-template-columns:minmax(0,1fr) minmax(0,1.35fr);grid-template-rows:auto minmax(0,1fr);gap:10px 20px;}
    .sg-feature{grid-row:1/-1;align-content:start;}
    .sg-learned{grid-template-columns:1fr;}
    .sg-week{grid-template-columns:auto minmax(0,1fr);gap:10px;}
    .sg-week .go{grid-column:2;}
    .sg-week .nm{font-size:clamp(1.4rem,3.5vw,2.2rem);}
    body #songsView.sg-kid-on.sg-piano-mode .sg-piano-practice{gap:8px;padding-block:4px;}
    .sg-kidstage{padding:4px 8px 2px;}
    .sg-kidbeat{min-height:20px;}
    .sg-kidnow{gap:8px;}
    .sg-kidnow .big{min-width:64px;font-size:2.25rem;}
    .sg-kidcoach{gap:6px;padding-top:26px;}
  }
  @media(prefers-reduced-motion:reduce){
    .sg-kidsheet svg{transition:none !important;}
    .sg-credit,.sg-credit.soft{transform:translate(-50%,-110%);animation:sgCreditFade 290ms linear both;}
    @keyframes sgCreditFade{70%{opacity:1;} 100%{opacity:0;}}
    .sg-kidbtns button[data-next]{animation:none;}
    .sg-kidbeat i:is([data-on],[data-idle]){transform:none;}
    .sg-kidnow .gauge[data-rise] i,#pianoHost.kid-piano .pv2-k{transition:none;}
    #pianoHost.kid-piano .pv2-k.down{transform:none;}
    .sg-hit i{display:none;}
    .sg-hit .flash,.sg-hit.soft .flash{animation:sgKidFade 200ms linear both;}
    .sg-kidsum .stars span,.sg-kidsum .bunny,#songsView.sg-kid-on [data-complete] [data-piano-action="again"]::after{animation:none;}
    @keyframes sgKidFade{from{opacity:.7;} to{opacity:0;}}
    .sg-kidhome button,.sg-kidbtns button,#songsView.sg-kid-on .sg-piano-result button{transition:none;}
    .sg-kidhome button:active,.sg-kidbtns button:active,#songsView.sg-kid-on .sg-piano-result button:active{transform:none;}
  }
  .sg-cue .pips{margin-left:auto;display:grid;grid-auto-flow:column;gap:3px;}
  .sg-cue .pips i{width:clamp(9px,2vw,15px);height:14px;border:1px solid var(--line-strong);border-radius:2px;}
  .sg-cue .pips i[data-lit]{background:var(--now);border-color:var(--now);}
  #songsView.sg-fallview .sg-prog{display:none;}
  .sg-stop{visibility:hidden;min-width:160px;min-height:52px;font-size:1rem;}
  .sg-stop.on{visibility:visible;}
  .sg-kid{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;}
  .sg-kid .sg-btn{min-height:52px;font-size:.95rem;padding:8px 16px;}
  #songsView.sg-fallview .sg-kid .sg-btn{min-height:46px;padding:6px 4px;font-size:.86rem;}
  @media(min-width:700px){#songsView.sg-fallview .sg-kid .sg-btn{min-height:54px;font-size:1.05rem;} #songsView.sg-fallview .sg-cue b{font-size:1.2rem;}}
  details.sg-grown{align-self:center;}
  details.sg-grown>summary{list-style:none;cursor:pointer;font-size:.74rem;font-weight:700;color:var(--text-3);padding:6px 10px;border-radius:8px;}
  details.sg-grown>summary::-webkit-details-marker{display:none;}
  details.sg-grown[open]>summary{color:var(--text);}
  details.sg-grown .sg-ctrl{margin-top:6px;}
  .sg-ctrl{display:flex;gap:6px;justify-content:center;flex-wrap:wrap;align-items:center;}
  .sg-ctrl label{font-size:.72rem;color:var(--text-2);display:flex;gap:4px;align-items:center;}
  .sg-ctrl input[type=range]{width:90px;accent-color:var(--gold);}
  .sg-prog{height:6px;border-radius:3px;background:var(--line);overflow:hidden;}
  .sg-prog i{display:block;height:100%;width:0;background:linear-gradient(90deg,#e53935,#fb8c00,#fdd835,#43a047,#8e24aa);transition:width .25s;}
  .sg-done{position:fixed;inset:0;z-index:50;background:rgba(8,8,20,.86);display:flex;flex-direction:column;
    align-items:center;justify-content:center;gap:14px;animation:sgfade .25s;}
  .sg-done img,.sg-done .emo{width:120px;height:120px;border-radius:20px;image-rendering:pixelated;
    animation:sgdance .5s ease-in-out infinite alternate;font-size:90px;line-height:120px;text-align:center;}
  .sg-done .stars{font-size:2.4rem;letter-spacing:.2em;}
  .sg-done .msg{font-size:1.1rem;font-weight:800;color:#fff;text-align:center;padding:0 16px;}
  .sg-strip{display:flex;flex-direction:column;align-items:center;gap:4px;background:var(--surface);border-radius:12px;padding:8px 10px;}
  .sg-conf{position:fixed;top:-40px;font-size:26px;pointer-events:none;animation:sgfall linear forwards;z-index:51;}
  @keyframes sgfade{from{opacity:0}to{opacity:1}}
  @keyframes sgnudge{50%{transform:scale(1.08);box-shadow:0 0 0 6px var(--gold)}}
  .sg-btn.sg-nudge{animation:sgnudge 1.1s ease-in-out infinite;}
  @media (prefers-reduced-motion:reduce){.sg-btn.sg-nudge{animation:none;box-shadow:0 0 0 4px var(--gold)}}
  @keyframes sgdance{from{transform:translateY(0) rotate(-6deg)}to{transform:translateY(-14px) rotate(6deg)}}
  @keyframes sgfall{to{transform:translateY(110vh) rotate(540deg)}}
  `;
  function injectCSS(){
    if(document.getElementById('sg-css')) return;
    const s = document.createElement('style'); s.id = 'sg-css'; s.textContent = CSS;
    document.head.appendChild(s);
  }
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
  function readStickers(){
    try{
      const v = JSON.parse(localStorage.getItem(STICKER_KEY) || '{}');
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};   // storage is user-editable
    }catch(e){ return {}; }
  }
  function addSticker(id){ const s = readStickers(); s[id] = (s[id] || 0) + 1; try{ localStorage.setItem(STICKER_KEY, JSON.stringify(s)); }catch(e){} return s[id]; }
  function readWeek(){ try{ return localStorage.getItem(WEEK_KEY) || ''; }catch(e){ return ''; } }
  function setWeek(id){ try{ localStorage.setItem(WEEK_KEY, id); }catch(e){} }
  function readLearned(){ try{ const a = JSON.parse(localStorage.getItem(LEARNED_KEY) || '[]'); return Array.isArray(a) ? a : []; }catch(e){ return []; } }
  function addLearned(id){ try{ localStorage.setItem(LEARNED_KEY, JSON.stringify([id, ...readLearned().filter(x => x !== id)].slice(0, 24))); }catch(e){} }
  function mix(hex, toHex, amt){            // amt=1 → hex, amt=0 → toHex
    const p = h => [1,3,5].map(i => parseInt(h.slice(i, i+2), 16));
    const a = p(hex), b = p(toHex);
    return 'rgb(' + a.map((v,i) => Math.round(b[i] + (v - b[i]) * amt)).join(',') + ')';
  }
  // Shift a melody by whole octaves so it sits inside the playable range.
  function fitToRange(notes, range){
    if(!notes.length) return notes;
    const lo = Math.min(...notes.map(n => n.m)), hi = Math.max(...notes.map(n => n.m));
    let shift = 0;
    while(lo + shift < range[0] && hi + shift + 12 <= range[1]) shift += 12;
    while(hi + shift > range[1] && lo + shift - 12 >= range[0]) shift -= 12;
    // a melody wider than the range (Grow take opened at Sprout) can't move
    // as a whole — fold the stragglers note by note so every step has a key
    const span = range[1] - range[0];
    return notes.map(n => {
      let m = n.m + shift;
      if(span >= 11){ while(m < range[0]) m += 12; while(m > range[1]) m -= 12; }
      return m === n.m ? n : { ...n, m };
    });
  }

  // Play-along timing windows in beats: [tight, loose, accept]. A 4-year-old
  // gets most of a beat either side; Grow is closer to a real rhythm game.
  const WINDOWS = { sprout:[0.3, 0.6, 0.8], bloom:[0.15, 0.35, 0.5], grow:[0.12, 0.3, 0.45] };

  const bpbOf = t => t.timeSig ? t.timeSig[0] * 4 / t.timeSig[1] : 4;

  // Her Yamaha book's short exercises (fixed do), moved from Music Garden.
  // Our own titles, no book lyrics. Each is ONE phrase; it is practised as a
  // repeated arrangement (arrangeFor), never presented as a longer score.
  const EXERCISES = [
    { id:'x_drd',  title:'Do Re Do',            icon:'🌱', tokens:'C4 D4 C4 R' },
    { id:'x_drm',  title:'Up to Mi',            icon:'🌱', tokens:'C4 D4 E4 R' },
    { id:'x_mrd',  title:'Down from Mi',        icon:'🌱', tokens:'E4 D4 C4 R' },
    { id:'x_hcb',  title:'Hot Cross Buns (book)', icon:'🥯', timeSig:[2,4], tokens:'E4 D4 C4 R E4 D4 C4 R C4 C4 D4 D4 E4 D4 C4 R' },
    { id:'x_fa',   title:'Up to Fa and back',   icon:'🌿', tokens:'C4 D4 E4 F4 E4 D4 C4 R' },
    { id:'x_sol',  title:'Steps to Sol',        icon:'🌿', tokens:'C4 D4 E4 R E4 F4 G4 R G4 F4 E4 R E4 D4 C4 R' },
    { id:'x_hill', title:'Five-finger hill',    icon:'⛰️', tokens:'C4 D4 E4 F4 G4:4 G4 F4 E4 D4 C4:4' },
    { id:'x_low',  title:'Low hill (left hand)', icon:'⛰️', tokens:'C3 D3 E3 F3 G3:4 G3 F3 E3 D3 C3:4' },
  ];
  let exTakes = null;
  const exerciseTakes = () => exTakes || (exTakes = EXERCISES.map(x => ({ ...MC.fromTokens(x.tokens, {
    id: x.id, title: x.title, bpm: 76, timeSig: x.timeSig, source: 'builtin', createdAt: 0 }), icon: x.icon, exercise: true })));
  // Practice length: an exercise repeats its phrase at least 8 times; any
  // other song shorter than 20 s repeats whole until it lasts ≥ 20 s.
  // Whole bars only (a closing rest is part of the music), one clock, real
  // tempo — never stretched notes or silent padding. Recordings never repeat.
  const MIN_SEC = 20, EX_REPEATS = 8;
  // the song's own recording, wherever it was stored: imports and sung takes
  // keep it in sync.audioId and/or the top-level audioId (older takes: no sync)
  const recId = t => (t.sync && t.sync.audioId) || t.audioId || null;
  // after deleting a take: its recording(s) can be MBs — remove them unless
  // another saved take still plays the same one
  // the raw recording can be MBs — don't strand it in IndexedDB; but only once
  // the take itself is gone (a failed delete keeps the song AND its recording)
  async function deleteSong(t){
    try{ await MC.store.deleteTake(t.id); }catch(e){ console.warn('[songs] delete failed:', e && e.message); return false; }
    await dropRecordings(t);
    return true;
  }
  async function dropRecordings(t){
    const ids = new Set([t.sync && t.sync.audioId, t.audioId].filter(Boolean));
    if(!ids.size) return;
    let others = [];
    try{ others = (await MC.store.listTakes()).filter(o => o.id !== t.id); }catch(_){ return; }   // unsure → keep
    for(const id of ids){
      if(others.some(o => o.audioId === id || (o.sync && o.sync.audioId === id))) continue;
      try{ await MC.store.deleteAudio(id); }catch(_){}
    }
  }
  function arrangeFor(t, phrase, bpm){
    const bar = bpbOf(t), last = phrase.reduce((mx, n) => Math.max(mx, n.t + n.d), 0);
    const beats = Math.max(bar, Math.ceil(last / bar - 1e-6) * bar), sec = beats * 60 / bpm;
    const reps = recId(t) ? 1
      : t.exercise ? Math.max(EX_REPEATS, Math.ceil(MIN_SEC / sec)) : sec < MIN_SEC ? Math.ceil(MIN_SEC / sec) : 1;
    const notes = reps === 1 ? phrase : [];
    for(let r = 0; reps > 1 && r < reps; r++) phrase.forEach(n => notes.push({ ...n, t: n.t + r * beats, rep: r }));
    return { reps, beats, totalBeats: reps > 1 ? beats * reps : last, sec: (reps > 1 ? beats * reps : last) * 60 / bpm, notes };
  }

  function create(d){
    injectCSS();
    const host = d.host;
    let take = null, notes = [], idx = 0, mode = 'wait', wrong = 0;
    let phrase = [], arr = null, shownRep = -1, arrEl = null;      // phrase = the song once; arr = its practice arrangement
    let demo = null, timed = null, camX = 0, raf = 0, bpm = 90;
    let sing = null, sungM = null, hold = 0, needGap = false, gapT = 0;
    let finishT = 0;                       // pending completion — cancelled on leave
    let guideOn = true, runSeq = 0;        // guide = the melody plays along softly
    // Imported songs carry their original recording: it becomes the clock.
    let media = null, mediaUrl = null, rate = 1, loopAB = null, abStage = 0, partOnly = false;
    // 👨‍👧 Together: her MIDI keyboard plays the tune; the screen is Dad's chords
    let together = false, dadChords = [], dadAt = null;
    function later(fn, ms){ clearTimeout(finishT); finishT = setTimeout(fn, ms); }
    // The arcade themes share a layout and use the same practice controls.
    const plain = () => !!(d.plainLabels && d.plainLabels());
    const kid = () => !!(d.kid && d.kid());
    const modeLabel = (icon, text) => `<i class="sg-icon sg-icon-${icon}" aria-hidden="true"></i><span>${text}</span>`;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let modeControls = null, timingEl = null, timingTimer = 0;
    const modeBtn = id => modeControls?.querySelector(id) || d.belowHost?.querySelector(id);
    function closeOptions(){ host.querySelector('details.sg-grown').open = false; }
    function setModeLabel(button, label){
      const text = button.querySelector('span') || button;
      if(text.textContent !== label) text.textContent = label;
    }
    function timingCue(text, state){
      if(!timingEl) return;
      clearTimeout(timingTimer);
      timingEl.textContent = text;
      timingEl.dataset.state = state;
      if(text) timingTimer = setTimeout(() => { timingEl.textContent = ''; }, 1100);
    }
    let canvas = null, ctx2 = null, progEl = null, stopEl = null, cueEl = null, pipEl = null, pipLit = -1, cueKey = '';
    const judged = new Map();     // note index → 'tight'|'loose'|'miss'|'ok'
    const hits = new Map();       // note index → { dtMs (− early, + late), vel } — Play along only
    let runStart = 0;             // performance.now() when the run began (practice log)
    let onDone = null;            // set by songs.play(): a lesson path takes the result instead of the shelf
    let mediaReady = Promise.resolve(), mediaLoading = false;
    let pianoTurn = null, pianoPane = null, kidSheetObserver = null;
    let speedButton = null, countInEl = null;
    const PART_NOTES = 4;

    function drawPianoInput(){
      if(!pianoTurn) return;
      const midi = d.getPianoMidiState?.();
      const label = pianoTurn.source === 'mic' ? 'Piano mic on'
        : pianoTurn.source === 'off' ? 'Piano mic off'
        : midi === 'connected' ? 'MIDI connected' : d.startPianoInput ? 'Screen keys' : 'Screen keys · no piano mic';
      host.querySelector('.sg-piano-input').textContent = label;
      const connect = host.querySelector('[data-piano-action="midi"]');
      if(connect){
        connect.hidden = midi === 'unsupported' || pianoTurn.source === 'mic';
        connect.disabled = midi === 'connected';
        connect.textContent = midi === 'waiting' ? 'Plug in MIDI' : midi === 'denied' ? 'Retry MIDI' : midi === 'connected' ? 'MIDI ready' : 'Connect MIDI';
      }
    }

    function endPianoInput(){
      if(!pianoTurn) return;
      pianoTurn.inputVersion++;
      pianoTurn.input?.stop();
      pianoTurn.input = null;
      if(pianoTurn.source === 'mic') pianoTurn.source = 'off';
    }

    function closePianoTurn(){
      if(!pianoTurn) return;
      kidSheetObserver?.disconnect();
      kidSheetObserver = null;
      endPianoInput();
      cancelAnimationFrame(pianoTurn.guideFrame);
      if(pianoTurn.guideMedia && media){ try{ media.pause(); }catch(e){} }
      stopKidBeat(pianoTurn);
      if(pianoTurn.guideTag) d.cancelNotes?.(pianoTurn.guideTag);
      pianoTurn = null;
      host.classList.remove('sg-piano-mode');
      host.querySelector('#sgBack')?.setAttribute('aria-label', 'Back to songs');
      d.onPianoPractice?.(false);
      const entry = host.querySelector('#sgPianoMode');
      if(entry){
        entry.hidden = !!modeBtn('#sgPianoQuick');
        entry.textContent = 'Play on my piano';
      }
    }

    function pianoNote(m, cue){
      const pitch = MC.colorOf(m);
      const octave = MC.octaveOf(m);
      const name = MC.label(m, 'solfege');
      return `<span class="sg-piano-note" style="--c:${pitch}" role="img" aria-label="${cue} ${name} ${octave}"><small>${cue === 'Hear' ? 'Listen' : 'Play now'}</small>${name}<i class="sg-oct ${MC.shapeOf(m)}" aria-hidden="true"></i></span>`;
    }

    function drawPianoTurn(){
      const turn = pianoTurn;
      const displayIndex = turn.guiding ? turn.guideIndex : turn.index;
      const note = turn.notes[displayIndex];
      const target = pianoPane.querySelector('.sg-piano-targets');
      const complete = !note && !turn.blocked;
      const finished = complete && turn.completed.size === turn.parts.length;
      const title = turn.blocked ? 'Outside this level’s range' : finished ? 'Song complete!' : 'Part complete!';
      target.querySelector('.sg-piano-cards').innerHTML = note
        ? pianoNote(note.m, turn.guiding ? 'Hear' : 'Play')
        : '<strong>' + title + '</strong>';
      drawPianoInput();
      const sheet = pianoPane.querySelector('.sg-kidsheet');
      const beatRow = pianoPane.querySelector('.sg-kidbeat');
      if(beatRow){
        if(!beatRow.children.length) beatRow.innerHTML = kidBeatMarkup(Math.max(2, Math.round(take ? bpbOf(take) : 4)));
        if(note && !turn.clock && !turn.guiding) idleBeat(turn, beatRow);
        else stopIdleBeat(turn);
      }
      if(sheet) drawKidFeedback(turn, finished, displayIndex);
      host.querySelectorAll('.sg-kidbtns [data-piano-action]').forEach(b => { b.disabled = turn.guiding || turn.blocked; });
      if(finished && take) addLearned(take.id);
      const select = host.querySelector('#sgPianoPart');
      const partName = pianoPane.querySelector('.sg-part-name');
      if(partName) partName.textContent = turn.parts.length ? `Part ${turn.part + 1} of ${turn.parts.length}` : '';
      select.value = String(turn.part);
      select.disabled = turn.guiding || turn.parts.length < 2;
      const progress = pianoPane.querySelector('.sg-piano-count');
      progress.setAttribute('aria-valuemax', turn.notes.length);
      progress.setAttribute('aria-valuenow', turn.index);
      progress.innerHTML = turn.notes.map((_, i) => `<i aria-hidden="true"${i < turn.index ? ' data-done' : ''}></i>`).join('');
      host.querySelector('[data-piano-action="hear"]').disabled = turn.guiding || turn.blocked;
      const replay = pianoPane.querySelector('[data-piano-action="again"]');
      const advance = pianoPane.querySelector('[data-piano-action="next"]');
      replay.hidden = !complete || turn.guiding;
      const home = pianoPane.querySelector('[data-piano-action="home"]');
      if(home){
        replay.textContent = '↺ Again'; advance.textContent = 'Next ▶'; home.hidden = !finished;
        // one big next step: Next between parts, Again at the end; Home stays small
        replay.toggleAttribute('data-primary', finished); advance.toggleAttribute('data-primary', !finished);
        if(complete && !turn.guiding && !turn.cheered){ turn.cheered = true; say(finished ? 'Well done! Play it again?' : 'Well done! Next part'); }
        if(!complete) turn.cheered = false;
      }
      advance.hidden = !!note || turn.guiding || turn.part + 1 >= turn.parts.length;
      target.querySelector('.sg-piano-result').hidden = replay.hidden && advance.hidden && (!home || home.hidden);
      if(sheet){
        const reviewScroll = sheet.scrollLeft;
        sheet.querySelector('svg')?.remove();
        sheet.insertAdjacentHTML('afterbegin', kidSheet(turn.notes, note ? displayIndex : -1, turn.results, turn.guiding ? null : turn.retry));
        rollSheet(sheet, reviewScroll);
      }
      const mic = host.querySelector('#sgPianoMic');
      if(mic) mic.setAttribute('aria-pressed', String(turn.source === 'mic'));
      const entry = host.querySelector('#sgPianoMode');
      entry.hidden = false;
      entry.textContent = 'Use keyboard input';
      // 💡 off: no lit key to follow (she reads the sheet); the keyboard still slides to where the note is
      const lightOff = kid() && d.kidKeys?.().light === false;
      if(d.setPianoTarget) d.setPianoTarget(lightOff ? null : note?.m ?? null);
      else d.getKb()?.setTarget(lightOff ? null : note?.m ?? null);
      if(lightOff && note) d.getKb()?.scrollTo?.(note.m);
    }

    // ── Her sheet: the part on a treble staff, big, one column per note ──
    const LETTER = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];         // semitone → C D E F G A B (sharps)
    const stepOf = m => (Math.floor(m / 12) - 1) * 7 + LETTER[m % 12];   // C4 = 28
    function kidSheet(notes, now, results = [], retry = null){
      const colors = !!d.kidKeys?.().colors, bpb = take ? bpbOf(take) : 4, E = 1e-6;
      // the part as the sheet shows it: notes plus the rests between them (and to the end of the last bar),
      // so a wait the beat expects is visible too
      const items = [];
      notes.forEach((n, i) => {
        items.push({ n, i, t: n.t });
        const end = n.t + (n.d || 1), next = notes[i + 1];
        const until = next ? next.t : Math.ceil((end - E) / bpb) * bpb;
        if(until - end >= .5 - E) items.push({ rest: until - end, t: end });
      });
      const gap = 14, bottom = 112, x0 = 104, slot = 92, W = x0 + Math.max(items.length, 3) * slot + 14, H = 226;
      const yOf = st => bottom - (st - 30) * gap / 2;            // E4 (30) sits on the bottom line
      const ink = '#1c1b2e', line = (x1, x2, y1, y2, w = 1.6) => `<line x1="${x1}" x2="${x2}" y1="${y1}" y2="${y2}" stroke="#2a2a3a" stroke-width="${w}"/>`;
      const nowK = items.findIndex(it => it.n && it.i === now);
      const tx = items.map((it, k) => [+it.t.toFixed(3), x0 + slot * k + slot / 2]);
      let svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMinYMid meet" data-w="${W}" data-h="${H}" data-x="${tx[nowK]?.[1] || 0}" data-y="${nowK < 0 ? 0 : yOf(stepOf(notes[now].m))}" data-tx='${JSON.stringify(tx)}'>`;
      for(let i = 0; i < 5; i++) svg += line(6, W - 6, bottom - i * gap, bottom - i * gap);
      svg += `<text x="8" y="${bottom + 10}" font-size="78" font-family="'Times New Roman',serif" fill="#2a2a3a">𝄞</text>`;
      svg += line(W - 6, W - 6, bottom - 4 * gap, bottom, 3);
      const sig = take?.timeSig || [4, 4];
      svg += `<text x="76" y="${bottom - 2 * gap - 2}" text-anchor="middle" font-size="30" font-weight="900" font-family="'Times New Roman',serif" fill="#2a2a3a">${sig[0]}</text>
        <text x="76" y="${bottom - 2}" text-anchor="middle" font-size="30" font-weight="900" font-family="'Times New Roman',serif" fill="#2a2a3a">${sig[1]}</text>`;
      items.forEach((it, k) => {
        const x = x0 + slot * k + slot / 2;
        // a bar line where the bar changes (bars counted from the song's first beat)
        if(k > 0 && Math.floor((it.t + E) / bpb) !== Math.floor((items[k - 1].t + E) / bpb)) svg += line(x - slot / 2, x - slot / 2, bottom - 4 * gap, bottom);
        if(it.rest){
          const r = it.rest, mid = yOf(34);
          if(r >= 4 - E) svg += `<rect x="${x - 10}" y="${yOf(38)}" width="20" height="7" fill="${ink}"/>`;
          else if(r >= 2 - E) svg += `<rect x="${x - 10}" y="${mid - 7}" width="20" height="7" fill="${ink}"/>`;
          else if(r >= 1 - E) svg += `<path d="M${x - 4} ${mid - 22} l 9 11 l -8 8 l 9 11 q -12 -5 -8 9" fill="none" stroke="${ink}" stroke-width="3.4" stroke-linejoin="round"/>`;
          else svg += `<circle cx="${x - 4}" cy="${mid - 8}" r="4" fill="${ink}"/><path d="M${x - 1} ${mid - 6} l 7 -4 l -8 24" fill="none" stroke="${ink}" stroke-width="2.4"/>`;
          if(Math.abs(r - 3) < E || Math.abs(r - 1.5) < E) svg += `<circle cx="${x + 16}" cy="${mid - 4}" r="2.6" fill="${ink}"/>`;
          return;
        }
        const n = it.n, i = it.i, st = stepOf(n.m), y = yOf(st);
        if(i === now) svg += `<rect x="${x - slot / 2 + 6}" y="8" width="${slot - 12}" height="${H - 16}" rx="12" fill="#7ec8ff" opacity=".35"/>`;
        const res = results[i], wrong = res?.retry ?? (i === now ? retry : null);
        if(res || wrong != null){
          const copy = kidCopy().match;
          if(res){
            const mark = res.timing === 'ok' ? ['on', '#217251', '✓'] : res.timing ? ['off', '#925000', '◷'] : ['right', '#63557a', '✓'];
            const [state, fill, glyph] = mark;
            svg += kidSheetMark(x, state, fill, glyph, copy[timingLabel(res)] || copy.right, wrong == null ? '' : 'before');
          }
          if(wrong != null){
            const higher = wrong < n.m;
            svg += kidSheetMark(x, 'wrong', '#a12e3b', higher ? '↑' : '↓', higher ? copy.higher : copy.lower, res ? 'after' : '');
          }
        }
        for(let l = 28; l >= st; l -= 2) if(l < 30) svg += line(x - 17, x + 17, yOf(l), yOf(l));
        for(let l = 40; l <= st; l += 2) svg += line(x - 17, x + 17, yOf(l), yOf(l));
        const dur = n.d || 1, open = dur >= 2 - E, stem = dur < 4 - E, up = st < 34;
        const fill = open ? '#fff8e8' : colors ? MC.colorOf(n.m) : ink;
        if(MC.isBlack(n.m)) svg += `<text x="${x - 30}" y="${y + 7}" font-size="22" fill="${ink}">♯</text>`;
        svg += `<ellipse${i === now ? ' data-credit-anchor' : ''} cx="${x}" cy="${y}" rx="12" ry="8.5" transform="rotate(-20 ${x} ${y})" fill="${fill}" stroke="${colors ? MC.colorOf(n.m) : ink}" stroke-width="${open ? 3 : 1.5}"/>`;
        if(stem){
          const sx = up ? x + 11 : x - 11, sy = up ? y - 40 : y + 40;
          svg += `<line x1="${sx}" x2="${sx}" y1="${y}" y2="${sy}" stroke="${ink}" stroke-width="2"/>`;
          if(dur < 1 - E) svg += `<path d="M${sx} ${sy} q 12 ${up ? 10 : -10} 8 ${up ? 26 : -26}" fill="none" stroke="${ink}" stroke-width="2.4"/>`;
        }
        if(Math.abs(dur - 3) < E || Math.abs(dur - 1.5) < E) svg += `<circle cx="${x + 18}" cy="${y - (st % 2 ? 0 : 5)}" r="2.6" fill="${ink}"/>`;
        if(n.dyn && n.dyn !== notes[i - 1]?.dyn) svg += `<text x="${x - 36}" y="${H - 29}" font-size="22" font-style="italic" font-weight="900" font-family="'Times New Roman',serif" fill="${ink}">${esc(n.dyn)}</text>`;
        if(n.art === 'staccato') svg += `<circle cx="${x}" cy="${up ? y + 15 : y - 15}" r="3.2" fill="${ink}"/>`;
        const nextIt = items[k + 1];
        if(n.art === 'legato' && nextIt?.n?.art === 'legato'){
          const x2 = x + slot, y2 = yOf(stepOf(nextIt.n.m)), ya = Math.max(y, y2) + 18;
          svg += `<path d="M${x + 4} ${y + 12} Q ${(x + x2) / 2} ${ya + 16} ${x2 - 4} ${y2 + 12}" fill="none" stroke="${ink}" stroke-width="2"/>`;
        }
        svg += `<text x="${x}" y="${H - 7}" text-anchor="middle" font-size="28" font-weight="800" font-family="system-ui,sans-serif" fill="${ink}">${esc(MC.label(n.m, 'solfege'))}</text>`;
      });
      return svg + '</svg>';
    }

    function kidSheetMark(x, state, fill, glyph, label, side){
      return `<g class="sg-sheet-mark" data-match="${state}" data-side="${side}"><title>${esc(label)}</title><circle cx="${x}" cy="25" r="12" fill="${fill}"/>
        <text x="${x}" y="25" text-anchor="middle" dominant-baseline="central" font-size="18" font-weight="800" font-family="system-ui,sans-serif" fill="#fff8e8">${glyph}</text></g>`;
    }

    // a long song doesn't shrink to fit: the sheet keeps its size and rolls, the next note a third of the way in
    function rollSheet(box, reviewScroll = box.scrollLeft){
      const svg = box.querySelector('svg');
      if(!svg) return;
      const bh = box.clientHeight, bw = box.clientWidth;
      if(!bh || !bw) return;
      const units = +svg.dataset.w, across = bw < 440 ? 440 : 520;
      const scale = Math.min(bh / +svg.dataset.h, bw / (units <= 486 ? units : across));
      const h = +svg.dataset.h * scale, w = units * scale, left = Math.max(0, (bw - w) / 2);
      const noteX = +svg.dataset.x * scale, prev = box._roll || 0;
      const live = box._live && pianoTurn?.beat;
      const firstX = (svg._beatPositions ??= JSON.parse(svg.dataset.tx))[0]?.[1] || 0;
      const anchor = w > bw ? bw / 3 : left + (live ? firstX * scale : noteX);
      const review = !noteX && w > bw && pianoTurn?.index === pianoTurn?.notes.length;
      const wasReview = box.classList.contains('sg-kidreview');
      box.classList.toggle('sg-kidreview', review);
      box.tabIndex = review ? 0 : -1;
      box.setAttribute('aria-label', review ? kidCopy().review : 'Music sheet');
      if(review){
        svg.style.cssText = `position:absolute;left:0;top:${(bh - h) / 2}px;height:${h}px;width:${w}px;`;
        box.scrollLeft = wasReview ? reviewScroll : 0;
        kidRing(box, anchor);
        return;
      }
      const offset = live ? prev : noteX && w > bw ? noteX - anchor : 0;
      // A resize starts at the new offset. Only note advances slide the paper.
      const from = box._sheetWidth === bw && box._sheetHeight === bh ? prev : offset;
      box._sheetWidth = bw;
      box._sheetHeight = bh;
      svg.style.cssText = `position:absolute;left:${left}px;top:${(bh - h) / 2}px;height:${h}px;width:${w}px;transform:translateX(${-from}px)`;
      if(wasReview) box.scrollLeft = 0;
      box._roll = offset;
      kidRing(box, anchor);
      if(offset === from) return;
      requestAnimationFrame(() => {
        if(!svg.isConnected) return;
        svg.getBoundingClientRect(); // Commit the starting offset before transitioning a freshly drawn SVG.
        svg.style.transition = 'transform 220ms cubic-bezier(.23,1,.32,1)';
        svg.style.transform = `translateX(${-offset}px)`;
      });
    }

    // Taiko-style play: the notes travel left at the beat's pace to a fixed hit ring a third of the way in;
    // she plays each one as it arrives. While the beat runs the beat clock moves the paper (rollAt); otherwise
    // each new note slides in (rollSheet). The note she's on stops at the ring until she plays it.
    function kidRing(box, x){
      let ring = box.querySelector('.sg-kidring');
      const svg = box.querySelector('svg');
      if(!+svg?.dataset.x){ ring?.remove(); return; }
      if(!ring){
        ring = document.createElement('div');
        ring.className = 'sg-kidring';
        ring.innerHTML = '<span class="face"></span><b class="combo"></b>';
        box.appendChild(ring);
      }
      const scale = parseFloat(svg.style.height) / +svg.dataset.h, top = parseFloat(svg.style.top) || 0;
      const d = 49 * scale;
      ring.style.cssText = `left:${x - d / 2}px;top:${top + +svg.dataset.y * scale - d / 2}px;width:${d}px;height:${d}px`;
      const combo = ring.querySelector('.combo'), streak = pianoTurn?.combo || 0;
      const wasVisible = combo.hasAttribute('data-visible');
      combo.toggleAttribute('data-visible', streak >= 3);
      if(streak >= 3 && (!wasVisible || combo.textContent !== String(streak))){
        combo.textContent = streak;
        animateKid(combo, [{ transform: 'scale(.94)' }, { transform: 'scale(1.22)', offset: .38 }, { transform: 'none' }], 175);
      }
      return ring;
    }
    function rollAt(box, beat, lead){
      const svg = box.querySelector('svg');
      if(!svg || !svg.style.width) return;
      const tx = svg._beatPositions ??= JSON.parse(svg.dataset.tx);
      if(!tx.length) return;
      const scale = parseFloat(svg.style.height) / +svg.dataset.h, bw = box.clientWidth, w = parseFloat(svg.style.width);
      const left = parseFloat(svg.style.left), anchor = w > bw ? bw / 3 : left + tx[0][1] * scale;
      let x = tx[tx.length - 1][1];
      if(beat <= tx[0][0]) x = tx[0][1] - (lead ? (tx[0][0] - beat) / lead * 54 : 0);
      else for(let k = 0; k + 1 < tx.length; k++) if(beat < tx[k + 1][0]){
        x = tx[k][1] + (beat - tx[k][0]) / Math.max(.01, tx[k + 1][0] - tx[k][0]) * (tx[k + 1][1] - tx[k][1]); break;
      }
      const off = left + x * scale - anchor;
      svg.style.transition = 'none';
      svg.style.transform = `translateX(${-off}px)`;
      if(!box._live) kidRing(box, anchor);
      box._roll = off; box._live = true;
    }

    const KID_EASE_OUT = 'cubic-bezier(.23,1,.32,1)';
    function animateKid(el, frames, duration){
      if(!el?.animate || reducedMotion?.matches) return;
      el._kidMotion?.cancel();
      el._kidMotion = el.animate(frames, { duration, easing: KID_EASE_OUT });
    }

    function kidCredit(timing){
      const ring = pianoPane.querySelector('.sg-kidring');
      const anchor = pianoPane.querySelector('[data-credit-anchor]');
      if(!anchor) return;
      const layer = pianoPane.querySelector('.sg-kidcredits');
      const stage = layer.getBoundingClientRect(), note = anchor.getBoundingClientRect();
      if(!stage.width) return;
      const great = timing === 'ok', combo = pianoTurn?.combo || 0;
      const x = note.left + note.width / 2 - stage.left, y = note.top + note.height / 2 - stage.top;
      const size = ring?.getBoundingClientRect().width || Math.max(28, note.width * 1.8);
      const hit = document.createElement('div');
      hit.className = great ? 'sg-hit' : 'sg-hit soft';
      hit.style.cssText = `left:${x - size / 2}px;top:${y - size / 2}px;width:${size}px;height:${size}px`;
      hit.innerHTML = '<span class="flash"></span>';
      if(great && !reducedMotion?.matches){
        const count = combo >= 10 ? 9 : combo >= 6 ? 7 : combo >= 3 ? 5 : 3;
        const reach = size / 2 + 10 + (count - 3) * 2;
        for(let i = 0; i < count; i++){
          const angle = (i + .4) * 2 * Math.PI / count;
          const dx = Math.cos(angle), dy = Math.sin(angle);
          const spark = document.createElement('i');
          spark.style.cssText = `--size:${7 + (i % 2) * 3}px;--start-x:${dx * size * .42}px;--start-y:${dy * size * .42}px;--x:${dx * reach}px;--y:${dy * reach}px`;
          hit.appendChild(spark);
        }
      }
      const pop = document.createElement('span');
      pop.className = great ? 'sg-credit' : 'sg-credit soft';
      pop.textContent = great ? (combo >= 3 ? `Great! ×${combo}` : 'Great! ★') : 'OK';
      pop.style.left = Math.max(54, Math.min(stage.width - 54, x)) + 'px';
      pop.style.top = Math.max(40, note.top - stage.top) + 'px';
      const reward = document.createElement('div');
      reward.append(hit, pop);
      if(layer.childElementCount >= 4) layer.firstElementChild.remove();
      layer.appendChild(reward);
      pop.addEventListener('animationend', () => reward.remove(), { once: true });
    }

    // ── Her beat: a count-in, then a steady light (and click) to play against ──
    // Each note is judged against where its beat fell, not against her own
    // previous note: early / on the beat / late. Windows are broad (±¼ beat
    // = on the beat) because screen and MIDI arrival times aren't exact and
    // 4-year-olds are still learning to sync.
    const kidBeatMarkup = bpb => '<span class="n"><b></b></span>' + '<i></i>'.repeat(bpb);
    function startKidBeat(turn, { countIn = false, clicks = false, t0 = null, spb = 60 / bpm } = {}){
      stopKidBeat(turn);
      const el = pianoPane?.querySelector('.sg-kidbeat');
      if(!el || !turn.notes.length) return;
      const ac = d.audio(), bpb = Math.max(2, Math.round(take ? bpbOf(take) : 4)), origin = turn.notes[0].t;
      const lead = countIn ? bpb : 0;
      // The visual count-in can start while the tap's AudioContext.resume() is pending.
      // Once audio runs, carry the elapsed time into its clock and schedule the remaining clicks.
      const began = performance.now(), audioStart = ac.currentTime;
      let audioOffset = ac.state === 'running' ? 0 : null;
      const beatNow = () => {
        if(audioOffset != null) return ac.currentTime + audioOffset;
        const elapsed = audioStart + (performance.now() - began) / 1000;
        if(ac.state === 'running') audioOffset = elapsed - ac.currentTime;
        return elapsed;
      };
      if(t0 == null) t0 = audioStart + lead * spb;
      const span = Math.ceil(Math.max(...turn.notes.map(n => n.t - origin + n.d))) + 4;   // a few beats' grace after the last note
      const bus = ac.createGain(); bus.connect(ac.destination);
      turn.clock = { t0, spb, origin, end: t0 + span * spb, lead, now: beatNow };
      let scheduleClicks = clicks;
      turn.beat = { bus };
      el.innerHTML = kidBeatMarkup(bpb);
      const dots = [...el.querySelectorAll('i')], num = el.querySelector('.n b');
      let lastLit = -1;
      const draw = () => {
        if(pianoTurn !== turn || !turn.beat) return;
        const time = beatNow();
        if(scheduleClicks && audioOffset != null){
          scheduleClicks = false;
          for(let i = -lead; i < span; i++){
            const when = t0 + i * spb - audioOffset;
            if(when >= ac.currentTime - .02) d.click?.(ac, Math.max(when, ac.currentTime), ((Math.round(origin) + i) % bpb + bpb) % bpb === 0, bus);
          }
        }
        const elapsed = (time - t0) / spb;
        const at = lead ? Math.max(-lead, elapsed) : elapsed;
        if(at > span){ stopKidBeat(turn); return; }
        const whole = Math.floor(at), on = at - whole < .3 && at >= -lead;
        const lit = on ? ((Math.round(origin) + whole) % bpb + bpb) % bpb : -1;
        if(lit !== lastLit){
          dots.forEach((dot, i) => dot.toggleAttribute('data-on', i === lit));
          lastLit = lit;
          if(lit >= 0) animateKid(pianoPane.querySelector('.sg-kidring .face'),
            [{ transform: lit === 0 ? 'scale(1.13)' : 'scale(1.045)' }, { transform: 'none' }], lit === 0 ? 190 : 140);
        }
        const txt = at < 0 && at >= -lead ? String(lead + whole + 1) : lead && at >= 0 && at < .9 ? 'Go!' : '';
        if(num.textContent !== txt){
          num.textContent = txt;
          if(txt) animateKid(num, [{ transform: 'scale(.92)', opacity: .8 },
            { transform: txt === 'Go!' ? 'scale(1.2)' : 'scale(1.08)', opacity: 1, offset: .42 },
            { transform: 'none', opacity: 1 }], txt === 'Go!' ? 225 : 170);
          if(txt === 'Go!'){ pianoMessage(txt); say('Go'); }
        }
        const sheetBox = pianoPane.querySelector('.sg-kidsheet'), cur = turn.notes[turn.guiding ? turn.guideIndex : turn.index];
        // the note she's on never travels past the ring: if she's behind, the paper waits there for her
        // (running on put the NEXT note in the ring, she played that one and was told "Higher" — 20 Dec)
        if(sheetBox && cur) rollAt(sheetBox, Math.min(origin + at, cur.t), lead);
        turn.beatFrame = requestAnimationFrame(draw);
      };
      draw();
    }
    // before she starts: the beat lights pulse softly at the song's speed (no clicks), so the beat is there to feel
    function idleBeat(turn, el){
      if(turn.idleFrame) return;
      const dots = [...el.querySelectorAll('i')];
      const spb = 60 / bpm * 1000, t0 = performance.now();
      let last = -2;
      const tick = () => {
        const b = (performance.now() - t0) / spb, whole = Math.floor(b), lit = b - whole < .68 ? whole % dots.length : -1;
        if(lit !== last){ dots.forEach((x, i) => x.toggleAttribute('data-idle', i === lit)); last = lit; }
        turn.idleFrame = requestAnimationFrame(tick);
      };
      tick();
    }
    function stopIdleBeat(turn){
      if(!turn?.idleFrame) return;
      cancelAnimationFrame(turn.idleFrame);
      turn.idleFrame = 0;
      pianoPane?.querySelectorAll('.sg-kidbeat i[data-idle]').forEach(x => x.removeAttribute('data-idle'));
    }
    function stopKidBeat(turn){
      stopIdleBeat(turn);
      if(!turn?.beat) return;
      cancelAnimationFrame(turn.beatFrame);
      try{ turn.beat.bus.disconnect(); }catch(e){}
      turn.beat = null;
      const sb = pianoPane?.querySelector('.sg-kidsheet'); if(sb) sb._live = false;
      pianoPane?.querySelectorAll('.sg-kidbeat i[data-on]').forEach(x => x.removeAttribute('data-on'));
      const num = pianoPane?.querySelector('.sg-kidbeat .n b'); if(num) num.textContent = '';
    }
    // smooth = held through most of the note; sticky = let go early (short and bouncy)
    function kidHold(turn, i, held){
      const n = turn.notes[i], next = turn.notes[i + 1];
      const spb = turn.clock?.spb || 60 / bpm, len = ((next ? next.t - n.t : n.d) || 1) * spb;
      const k = held / len;
      return k >= .7 ? 'smooth' : k <= .45 ? 'sticky' : 'between';
    }
    // MIDI velocity 1–127; screen keys don't know how hard she pressed
    const kidLoud = v => v == null ? null : v >= 85 ? 'loud' : v <= 55 ? 'soft' : 'middle';
    // what the sheet asks for on this note, else the goal chip she picked
    const SOFT = new Set(['ppp', 'pp', 'p', 'mp']), LOUD = new Set(['f', 'ff', 'fff', 'sf', 'sfz', 'fp']);
    const wantVol = (n, goals) => SOFT.has(n.dyn) ? 'soft' : LOUD.has(n.dyn) ? 'loud' : goals.vol;
    const wantTouch = (n, goals) => n.art === 'staccato' ? 'sticky' : n.art === 'legato' ? 'smooth' : goals.touch;
    const GOALS_KEY = MC.ns('pitchTrainer_kidGoals');
    function readGoals(){ try{ return { vol: null, touch: null, ...JSON.parse(localStorage.getItem(GOALS_KEY) || '{}') }; }catch(e){ return { vol: null, touch: null }; } }
    function setGoal(kind, val){
      const g = readGoals(); g[kind] = g[kind] === val ? null : val;
      try{ localStorage.setItem(GOALS_KEY, JSON.stringify(g)); }catch(e){}
    }
    // short spoken cues for a pre-reader (iPad Safari speaks; anywhere it can't, the words still show)
    function say(text){
      if(!kid()) return;
      try{ const u = new SpeechSynthesisUtterance(text); u.rate = .95; u.pitch = 1.15; speechSynthesis.cancel(); speechSynthesis.speak(u); }catch(e){}
    }
    // first run: one action lit at a time — 👂 then 🎤 then 🎹 (all stay tappable)
    function spotlight(step){
      host.querySelectorAll('.sg-kidbtns [data-piano-action]').forEach(b => b.toggleAttribute('data-next', b.dataset.pianoAction === step));
    }
    function kidBeatOffset(turn, i){
      const c = turn.clock;
      if(!c) return null;
      const now = c.now();
      if(now > c.end) return null;        // the beat ran out: she finishes untimed
      return (now - (c.t0 + (turn.notes[i].t - c.origin) * c.spb)) / c.spb;   // in beats, − early
    }
    const timingLabel = res => res.timing === 'off' ? (res.beatOffset < 0 ? 'early' : 'late') : res.timing;
    // Hold 👪 for the full note history and the goal chips.
    const PARENT_KEY = MC.ns('pitchTrainer_parentView');
    const parentView = () => { try{ return localStorage.getItem(PARENT_KEY) === '1'; }catch(e){ return false; } };
    const KID_GOAL = .7;
    const kidScore = turn => turn.notes.length ? (turn.results || []).reduce((a, x) => a + (x?.score || 0), 0) / turn.notes.length : 0;
    function drawKidChild(turn, nowIndex){
      const box = pianoPane.querySelector('.sg-kidnow');
      if(!box) return;
      const r = turn.results || [], colors = !!d.kidKeys?.().colors, n = turn.notes[nowIndex];
      const on = n && !turn.guiding && (turn.clock || r.length || turn.heard?.sing);
      box.hidden = !n;
      const circle = box.querySelector('.big');
      const name = n ? MC.label(n.m, 'solfege') : '';
      if(circle.textContent !== name) circle.textContent = name;
      circle.classList.toggle('on', !!on);
      circle.style.setProperty('--c', n && colors ? MC.colorOf(n.m) : '#f7dda9');
      // Keep the fill mounted so it can retarget from its current position on a fast run.
      const sc = kidScore(turn), gauge = box.querySelector('.gauge'), progress = Math.round(sc * 100);
      const reached = sc >= KID_GOAL, passed = gauge.classList.contains('pass');
      gauge.classList.toggle('pass', reached);
      if(progress !== Number(gauge.dataset.score)){
        gauge.toggleAttribute('data-rise', progress > Number(gauge.dataset.score));
        gauge.dataset.score = progress;
        gauge.setAttribute('aria-label', `Score ${progress}%`);
        gauge.querySelector('i').style.transform = `scaleX(${progress / 100})`;
      }
      if(reached && !passed){
        animateKid(gauge.querySelector('.shine'), [{ transform: 'translateX(-100%)', opacity: 1 },
          { transform: 'translateX(220%)', opacity: 0 }], 360);
        animateKid(gauge.querySelector('.spark'), [{ transform: 'translateY(8px) scale(.9)', opacity: 1 },
          { transform: 'translateY(-9px) scale(1.15)', opacity: 0 }], 300);
      }
    }
    function drawKidFeedback(turn, finished, nowIndex){
      const list = pianoPane.querySelector('.sg-kidfb');
      if(!list) return;
      pianoPane.toggleAttribute('data-parent', parentView());
      pianoPane.toggleAttribute('data-complete', finished);
      drawKidChild(turn, nowIndex);
      const r = turn.results || [], colors = !!d.kidKeys?.().colors, goals = readGoals();
      const copy = kidCopy().match;
      const latest = pianoPane.querySelector('.sg-kidlatest');
      const wrong = turn.retry != null;
      const recent = wrong ? null : r[turn.index - 1];
      const describeWrong = (played, expected) => played < expected ? '↑ ' + copy.higher : '↓ ' + copy.lower;
      const chip = (state, label) => `<span class="sg-match" data-match="${state}">${esc(label)}</span>`;
      if(turn.guiding || (!wrong && !recent)) latest.innerHTML = '';
      else if(wrong) latest.innerHTML = chip('wrong', describeWrong(turn.retry, turn.notes[turn.index].m));
      else {
        const expected = turn.notes[turn.index - 1], name = MC.label(expected.m, 'solfege');
        const time = timingLabel(recent), vol = kidLoud(recent.vel);
        latest.innerHTML = chip('on', `✓ ${name} · ${copy.right}`) +
          (time ? chip(time === 'ok' ? 'on' : 'off', copy[time]) : '') +
          (recent.retry != null ? chip('wrong', describeWrong(recent.retry, expected.m)) : '') +
          (copy[vol] ? chip('right', copy[vol]) : '') + (copy[recent.hold] ? chip('right', copy[recent.hold]) : '');
      }
      const chips = pianoPane.querySelector('.sg-kidgoals');
      if(chips) chips.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(goals[b.dataset.goal] === b.dataset.val)));
      list.innerHTML = turn.notes.map((n, i) => {
        const res = r[i], name = esc(MC.label(n.m, 'solfege'));
        const on = i === nowIndex && !turn.guiding && (turn.clock || r.length || turn.heard?.sing);
        const state = res ? '' : on ? ' data-now' : ' data-wait';
        const note = !res ? (on ? 'your turn' : '') : `<span class="ok">✓ ${copy.right}</span>`;
        const retry = res?.retry ?? (i === nowIndex ? turn.retry : null);
        const pitch = retry != null ? chip('wrong', describeWrong(retry, n.m)) : '';
        const time = res?.timing ? chip(res.timing === 'ok' ? 'on' : 'off', copy[timingLabel(res)]) : '';
        const want = wantTouch(n, goals), hold = res?.hold && res.hold !== 'between' ? res.hold : null;
        const touch = hold ? chip(!want || want === hold ? 'on' : 'off', (hold === 'smooth' ? '🫧 ' : '🐸 ') + copy[hold]) : '';
        const loud = kidLoud(res?.vel), wantV = wantVol(n, goals);
        const vol = copy[loud] ? chip(!wantV || wantV === loud ? 'on' : 'off', (loud === 'loud' ? '🐘 ' : '🐭 ') + copy[loud]) : '';
        const asks = [wantVol(n, goals) === 'loud' ? '🐘' : wantVol(n, goals) === 'soft' ? '🐭' : '', want === 'smooth' ? '🫧' : want === 'sticky' ? '🐸' : ''].join('');
        const ask = !res && asks ? ` <span class="ask" title="Play it like this">${asks}</span>` : '';
        return `<li${state}><i style="--c:${colors ? MC.colorOf(n.m) : '#e8e2cf'}">${name}</i><span>${note}${pitch}${time}${touch}${vol}${ask}</span></li>`;
      }).join('');
      const starsEl = pianoPane.querySelector('.sg-kidsum .stars');
      const detail = pianoPane.querySelector('.sg-kidparent-panel .detail');
      const showStars = r.length === turn.notes.length && turn.notes.length > 0;
      const bunny = pianoPane.querySelector('.sg-kidsum .bunny');
      starsEl.hidden = !showStars;
      if(!showStars) bunny.hidden = true;
      detail.innerHTML = '';
      if(showStars){
        const right = r.filter(x => !x.tries).length, timed = r.filter(x => x.timing), onTime = timed.filter(x => x.timing === 'ok').length;
        const meets = (x, n) => { const t = wantTouch(n, goals), v = wantVol(n, goals), l = kidLoud(x.vel);
          return (!t || x.hold == null || x.hold === 'between' || x.hold === t) && (!v || l == null || l === 'middle' || l === v); };
        const clean = r.filter((x, i) => !x.tries && (!x.timing || x.timing === 'ok') && meets(x, turn.notes[i])).length / r.length;
        const sc = kidScore(turn), stars = 1 + Number(sc >= KID_GOAL) + Number(sc >= .9 && clean >= .5);
        const volNote = turn.notes.some(n => wantVol(n, goals)) && r.every(x => x.vel == null) ? '<br><small>Loud / soft needs a piano keyboard (MIDI)</small>' : '';
        starsEl.setAttribute('aria-label', kidCopy().stars(stars));
        bunny.hidden = stars < 2;
        [...starsEl.children].forEach((star, i) => {
          const earned = i < stars;
          star.classList.toggle('empty', !earned);
          if(star.textContent !== (earned ? '★' : '☆')) star.textContent = earned ? '★' : '☆';
        });
        detail.innerHTML = `Right first time ${right}/${r.length}${timed.length ? ` · On the beat ${onTime}/${timed.length}` : ''}${volNote}${finished ? '<br>Song complete!' : ''}`;
      }
    }

    function pianoMessage(text, state = ''){
      const message = pianoPane.querySelector('.sg-piano-message');
      message.textContent = text;
      message.dataset.state = state;
    }

    function startPianoTurn(){
      if(pianoTurn) return;
      stopAll(); stopSing(); pulse(false);
      const original = MC.skyline(take.notes);
      const section = take.section;
      const melody = partOnly ? original.filter(n => n.t >= section.from - 1e-6 && n.t < section.to) : original;
      const parts = [];
      // her page: the whole song in one go (the sheet rolls along); a note outside her keys moves by octaves into C3–C5
      if(kid()) parts.push(melody.map(n => { let m = n.m; while(m < 48) m += 12; while(m > 72) m -= 12; return m === n.m ? n : { ...n, m }; }));
      else for(let i = 0; i < melody.length; i += PART_NOTES) parts.push(melody.slice(i, i + PART_NOTES));
      pianoTurn = { parts, part: 0, completed: new Set(), index: 0, guiding: false, input: null, inputVersion: 0, source: 'keys' };
      const select = host.querySelector('#sgPianoPart');
      select.innerHTML = parts.map((_, i) => `<option value="${i}">Part ${i + 1} of ${parts.length}</option>`).join('');
      usePianoPart(0, false);
      host.classList.add('sg-piano-mode');
      host.querySelector('#sgBack').setAttribute('aria-label', 'Back to song');
      d.onPianoPractice?.(true);
      const sheet = pianoPane.querySelector('.sg-kidsheet');
      if(sheet && typeof ResizeObserver === 'function'){
        kidSheetObserver = new ResizeObserver(() => rollSheet(sheet));
        kidSheetObserver.observe(sheet);
      }
      closeOptions();
      setBtns();
      focusPianoTarget();
    }

    function focusPianoTarget(){
      pianoPane.querySelector('.sg-piano-targets').focus({preventScroll:true});
    }

    function usePianoPart(part, focus = true){
      const turn = pianoTurn;
      if(!turn || turn.guiding) return;
      const notes = turn.parts[part] || [];
      const [low, high] = kid() ? [48, 72] : d.getLevel().range;     // her keyboard is C3–C5
      turn.part = part;
      turn.index = 0; turn.results = []; turn.tries = 0; turn.retry = null; turn.clock = null; turn.combo = 0;
      const sheet = pianoPane.querySelector('.sg-kidsheet');
      if(sheet){ sheet._roll = 0; sheet.querySelector('.sg-kidring')?.remove(); }
      pianoPane.querySelector('.sg-kidcredits')?.replaceChildren();
      stopKidBeat(turn);
      turn.blocked = !notes.length || notes.some(n => n.m < low || n.m > high);
      turn.notes = turn.blocked ? [] : notes;
      if(turn.blocked) endPianoInput();
      drawPianoTurn();
      pianoMessage(turn.blocked ? 'Pick another part or ask a grown-up.' : turn.source === 'off' ? 'Tap Use mic when you’re ready.' : '');
      if(focus) focusPianoTarget();
    }

    function acceptPianoNote(m, vel){
      const turn = pianoTurn;
      const expected = turn?.notes[turn.index]?.m;
      if(expected == null || turn.guiding || !Number.isInteger(m)) return;
      const c = turn.clock;
      if(kid() && c?.lead && c.now() < c.t0){ pianoMessage('Wait for Go!', 'retry'); return; }
      if(m !== expected){
        turn.tries = (turn.tries || 0) + 1;
        if(kid()){
          turn.retry = m;
          turn.combo = 0;
          drawPianoTurn();
          pianoMessage('');
          animateKid(pianoPane.querySelector('.sg-kidnow .big'),
            [{ transform: 'translateX(-2px)' }, { transform: 'translateX(2px)', offset: .48 }, { transform: 'none' }], 150);
          say(m < expected ? 'Higher' : 'Lower');
        }
        else pianoMessage('Try the highlighted note.', 'retry');
        return;
      }
      // she started without 🎹 Play's count-in: her first note is beat one, and the beat carries on from there
      const now = d.audio().currentTime;
      if(kid()) pianoPane.querySelector('.sg-kidnow .big')?._kidMotion?.cancel();
      if(kid() && turn.index === 0 && (!c || c.now() > c.end)) startKidBeat(turn, { clicks: true, t0: now });
      if(kid() && turn.index === 0) spotlight(null);              // she's playing: no step to point at
      if(turn.results){
        const prev = turn.results[turn.index - 1];
        // pressed the next key while still holding the last one = smooth
        if(prev && prev.hold == null) prev.hold = 'smooth';
        const beatOffset = kidBeatOffset(turn, turn.index);
        const timing = beatOffset == null ? null : Math.abs(beatOffset) <= .25 ? 'ok' :
          Math.abs(beatOffset) > .75 ? 'off' : beatOffset < 0 ? 'early' : 'late';
        turn.results[turn.index] = { tries: turn.tries || 0, retry: turn.retry, timing, beatOffset,
          pressAt: performance.now(), vel: Number.isFinite(vel) ? vel : null };
        // a whole song: after a slip (a search for the key, or far off the beat) the beat picks up again from this note,
        // so one slip doesn't put every later note off the beat
        const res = turn.results[turn.index], c2 = turn.clock;
        // Great = right first time and on the beat (or untimed); OK = right but early / late, or found after a search
        const great = !res.tries && (res.timing === 'ok' || res.timing == null);
        turn.combo = great ? (turn.combo || 0) + 1 : 0;
        res.score = great ? 1 : res.timing === 'off' && res.tries ? 0 : .5;
        if(kid() && res.score) kidCredit(great ? 'ok' : res.timing || 'late');
        if(kid() && turn.index > 0 && c2 && (res.tries || res.timing === 'off' || res.timing === null))
          startKidBeat(turn, { clicks: true, spb: c2.spb, t0: now - (turn.notes[turn.index].t - turn.notes[0].t) * c2.spb });
        turn.tries = 0;
        turn.retry = null;
      }
      turn.index++;
      const done = turn.index === turn.notes.length;
      if(done){
        turn.completed.add(turn.part);
        endPianoInput();
        stopKidBeat(turn);
      }
      drawPianoTurn();
      pianoMessage(done || kid() ? '' : '✓ Right note', 'correct');
      if(done) focusPianoTarget();
    }

    async function startPianoMic(){
      const turn = pianoTurn;
      if(!turn || turn.blocked || turn.guiding || turn.index === turn.notes.length || !d.startPianoInput) return;
      endPianoInput();
      turn.source = 'off';
      const version = turn.inputVersion;
      drawPianoTurn(); pianoMessage('Starting microphone…');
      try{
        const input = await d.startPianoInput({
          onNote: event => { if(pianoTurn === turn && turn.inputVersion === version && turn.source === 'mic') acceptPianoNote(event.midi); },
          onSilence: () => { if(pianoTurn === turn && turn.inputVersion === version && turn.source === 'mic') pianoMessage('Listening for your piano…'); }
        });
        if(pianoTurn !== turn || turn.inputVersion !== version){ input.stop(); return; }
        turn.input = input; turn.source = 'mic';
        drawPianoTurn(); pianoMessage('Listening for your piano…');
      }catch(e){
        if(pianoTurn === turn && turn.inputVersion === version) pianoMessage('Microphone unavailable. Try Use mic again.');
      }
    }

    function finishGuide(turn, sing){
      turn.guiding = false; turn.guideTag = null; turn.guideMedia = false; turn.index = 0; turn.results = []; turn.tries = 0; turn.retry = null; turn.clock = null; turn.combo = 0;
      stopKidBeat(turn);
      drawPianoTurn();
      turn.heard = turn.heard || {};
      turn.heard[sing ? 'sing' : 'hear'] = true;
      const next = !turn.heard.sing ? 'sing' : 'play';
      if(kid()) spotlight(next);
      pianoMessage(turn.source === 'off' ? 'Tap Use mic when you’re ready.' : !kid() ? '' : next === 'sing' ? 'Now sing with me 🎤' : 'Your turn! 🎹');
      if(next === 'play') say('Your turn');
    }
    // 👂 on her page with a synced class recording: that bit of the recording, not the computer voice
    function hearRecording(turn){
      const first = turn.notes[0], last = turn.notes[turn.notes.length - 1];
      const from = Math.max(0, MC.beatToSec(take, first.t) - .15), to = MC.beatToSec(take, last.t + (last.d || 1)) + .3;
      const ac = d.audio(), spb = Math.max(.2, MC.beatToSec(take, first.t + 1) - MC.beatToSec(take, first.t));
      turn.guiding = true; turn.guideIndex = 0; turn.guideMedia = true;
      drawPianoTurn(); pianoMessage('Listen to your class 👂'); say('Listen');
      try{ media.pause(); media.playbackRate = 1; media.currentTime = from; }catch(e){}
      return media.play().then(() => {
        startKidBeat(turn, { t0: ac.currentTime + (MC.beatToSec(take, first.t) - from), spb });
        const follow = () => {
          if(pianoTurn !== turn || !turn.guideMedia) return;
          const ct = media.currentTime;
          if(ct >= to || media.paused || media.ended){ try{ media.pause(); }catch(e){} finishGuide(turn, false); return; }
          const beat = MC.secToBeat(take, ct);
          let index = 0;
          while(index + 1 < turn.notes.length && turn.notes[index + 1].t <= beat) index++;
          if(index !== turn.guideIndex){ turn.guideIndex = index; drawPianoTurn(); }
          turn.guideFrame = requestAnimationFrame(follow);
        };
        turn.guideFrame = requestAnimationFrame(follow);
        return true;
      }).catch(() => { turn.guiding = false; turn.guideMedia = false; return false; });   // couldn't start: the computer voice instead
    }
    async function hearPianoPhrase(sing){
      const turn = pianoTurn;
      if(!turn || turn.blocked || turn.guiding) return;
      endPianoInput();
      if(!sing && kid() && media && take?.sync?.beatTimes?.length > 1 && !take.rough && !take.recordingShift && await hearRecording(turn)) return;
      turn.guiding = true; turn.guideIndex = 0;
      drawPianoTurn(); pianoMessage(sing ? 'Sing with me!' : 'Listen to this part.'); say(sing ? 'Sing with me' : 'Listen');
      turn.heard = turn.heard || {};
      const ac = d.audio(), secondsPerBeat = 60 / bpm * (sing ? 1.25 : 1);
      const origin = turn.notes[0].t, tag = 'piano-guide' + (++runSeq);
      const start = ac.currentTime + .08;
      turn.guideTag = tag;
      startKidBeat(turn, { t0: start, spb: secondsPerBeat });
      for(const note of turn.notes){
        // sticky notes sound short, soft / loud ones at their level: Hear and Sing show what the sheet asks
        const len = note.art === 'staccato' ? Math.min(note.d, .5) * .5 : note.d, v = wantVol(note, {}) === 'soft' ? 50 : wantVol(note, {}) === 'loud' ? 115 : 85;
        d.playNote(ac, note.m, start + (note.t - origin) * secondsPerBeat, len * secondsPerBeat, { vel: v, tag });
      }
      const lastEnd = Math.max(...turn.notes.map(n => n.t - origin + n.d));
      const updateGuide = () => {
        const elapsed = ac.currentTime - start;
        if(elapsed < lastEnd * secondsPerBeat + .25){
          let index = 0;
          while(index + 1 < turn.notes.length && (turn.notes[index + 1].t - origin) * secondsPerBeat <= elapsed) index++;
          if(index !== turn.guideIndex){ turn.guideIndex = index; drawPianoTurn(); }
          turn.guideFrame = requestAnimationFrame(updateGuide);
          return;
        }
        finishGuide(turn, sing);
      };
      turn.guideFrame = requestAnimationFrame(updateGuide);
    }

    // ── Shelf ───────────────────────────────────────────────────────────
    function card(t, deletable){
      const st = readStickers()[t.id] || 0;
      const dots = MC.skyline(t.notes).slice(0, 14).map(n => `<i style="background:${MC.colorOf(n.m)}"></i>`).join('');
      return `<div class="sg-card" data-id="${esc(t.id)}">
        ${deletable ? '<span class="del" data-del="1" title="Delete">✕</span>' : ''}
        <span class="ic">${t.icon || ({ sing:'🎤', piano:'🎹', video:'🎬', 'audio-file':'🎵', 'midi-file':'📄', musicxml:'📄', 'beat-hive':'🥁' }[t.source] || '🎵')}</span>
        <span>${esc(t.title)}</span><span class="dots">${dots}</span>
        <span class="len">${lengthLabel(t)}</span>
        <span class="st">${st ? '⭐'.repeat(Math.min(st, 5)) + (st > 5 ? '+' : '') : ''}</span></div>`;
    }
    // "Exercise · 8× · 25 s" / "18 s": how long Listen and Play along last
    function lengthLabel(t){
      if(recId(t)) return '';
      const b = Math.round((t.bpm || 90) * (d.getLevel().id === 'sprout' ? 0.8 : 1)), a = arrangeFor(t, MC.skyline(t.notes), b);
      return (t.exercise ? 'Exercise · ' : '') + (a.reps > 1 ? `${a.reps}× · ` : '') + `${Math.round(a.sec)} s`;
    }
    let shelfTakes = new Map();
    async function renderShelf(){
      closePianoTurn();
      host.classList.remove('sg-open', 'sg-fallview');
      if(d.kbSettings) d.kbSettings(null);
      if(d.belowHost) d.belowHost.innerHTML = '';
      if(together){ together = false; const kb0 = d.getKb(); kb0 && kb0.setDad([]); d.onTogether && d.onTogether(false); }
      stopAll(); pulse(false); stopSing(); dropMedia(); take = null; d.onClose && d.onClose();
      onDone = null;                         // back on the shelf = the lesson path was left
      const builtin = MC.builtinTakes(), exercises = exerciseTakes();
      let mine = [];
      try{ mine = await MC.store.listTakes(); }catch(e){}
      shelfTakes = new Map([...exercises, ...builtin, ...mine].map(t => [t.id, t]));
      host.classList.remove('sg-kid-on');
      if(kid()){ kidHome(exercises); return; }
      const fromClass = mine.filter(t => t.tag === 'class'), own = mine.filter(t => t.tag !== 'class');
      const addCard = d.addSong ? `<div class="sg-card sg-add" id="sgAdd"><span class="ic">➕</span><span>Add a song</span>
        <span class="st" style="color:var(--text-2)">video · music · sheet</span></div>` : '';
      // her songs lead; the built-ins are just a starter set
      // 🌟 Today (daily path) and 🎤 Echo lead the shelf when wired in
      const listShelf = !!(d.shelfList && d.shelfList());     // Musicland list: plain Today row, no card to fill
      const practice = listShelf ? '' : (d.todayCard ? d.todayCard() : '') +
        (d.openEcho ? `<div class="sg-card" id="sgEcho"><span class="ic">🎤</span><span>Echo</span>
          <span class="st" style="color:var(--text-2)">sing it, then play it</span></div>` : '');
      // the row opens the song; delete is its own named button beside it (no button inside a button)
      const row = (t, del) => `<div class="sg-rowwrap"><button type="button" class="sg-card sg-song" data-id="${esc(t.id)}">${esc(t.title)}`
        + `<span class="go" aria-hidden="true">▶</span></button>`
        + (del ? `<button type="button" class="sg-delbtn" data-del-id="${esc(t.id)}" aria-label="Delete ${esc(t.title)}" title="Delete">✕</button>` : '') + '</div>';
      const folder = (label, body, open) => `<details${open ? ' open' : ''}><summary>${label}<span class="chev" aria-hidden="true">›</span></summary><div class="sg-songs">${body}</div></details>`;
      if(listShelf){
        host.innerHTML = `<div class="sg-list">
          ${d.todayCard ? '<button class="sg-row" id="sgToday">Today<span class="chev" aria-hidden="true">›</span></button>' : ''}
          ${d.openEcho ? '<button class="sg-row" id="sgEcho">Echo<span class="chev" aria-hidden="true">›</span></button>' : ''}
          ${folder('Starter songs', builtin.map(t => row(t, false)).join(''), true)}
          ${folder('Book exercises', exercises.map(t => row(t, false)).join(''), false)}
          ${folder('From class', (d.addSong ? '<button type="button" class="sg-card sg-song" id="sgAdd">Add a song<span class="go" aria-hidden="true">+</span></button>' : '') + fromClass.map(t => row(t, true)).join(''), false)}
          ${own.length ? folder('My songs', own.map(t => row(t, true)).join(''), false) : ''}
        </div>`;
      } else
      host.innerHTML = `<div class="sg-shelf">
        ${practice ? `<h3>🌟 Practice</h3><div class="sg-grid sg-practice">${practice}</div>` : ''}
        <h3>🎒 From class</h3>
        <div class="sg-grid">${addCard}${fromClass.map(t => card(t, true)).join('')}</div>
        <h3>📘 Her book — exercises</h3>
        <div class="sg-grid">${exerciseTakes().map(t => card(t, false)).join('')}</div>
        ${own.length ? `<h3>🎹 My songs</h3><div class="sg-grid">${own.map(t => card(t, true)).join('')}</div>` : ''}
        <h3>⭐ Starter songs</h3><div class="sg-grid">${builtin.map(t => card(t, false)).join('')}</div>
      </div>`;
      const ec = host.querySelector('#sgEcho');
      if(ec) ec.onclick = () => d.openEcho();
      const td = host.querySelector('#sgToday');
      if(td && d.openToday) td.onclick = () => d.openToday();
      const add = host.querySelector('#sgAdd');
      if(add) add.onclick = () => d.addSong(t => open(t));
      host.querySelectorAll('.sg-card[data-id]').forEach(el => el.addEventListener('click', async e => {
        const t = shelfTakes.get(el.dataset.id); if(!t) return;
        if(e.target.dataset.del){
          e.stopPropagation();
          el.style.opacity = .3;
          await deleteSong(t);
          renderShelf(); return;
        }
        open(t);
      }));
      host.querySelectorAll('.sg-delbtn').forEach(b => b.addEventListener('click', async () => {
        const t = shelfTakes.get(b.dataset.delId); if(!t) return;
        b.closest('.sg-rowwrap').style.opacity = .3;
        await deleteSong(t);
        renderShelf();
      }));
    }

    // Familiar subjects get picture covers. The opening phrase makes a cover for any imported song.
    const coverPictures = [
      [/cuckoo|clock/i, '🕰️'], [/carpet/i, '🪄'], [/bubble/i, '🫧'], [/bug/i, '🐞'],
      [/frog/i, '🐸'], [/elephant/i, '🐘'], [/hot cross/i, '🥐'], [/king/i, '👑'],
      [/shoemaker/i, '👞'], [/panda/i, '🐼'], [/tomorrow/i, '🌙'], [/tug of war/i, '🪢'],
      [/trot/i, '🐴'], [/spring/i, '🌷'], [/woodpecker/i, '🐦'], [/copying/i, '🦜'],
    ];
    const coverColors = ['#c7e8d5', '#f5c6b3', '#d9cef4', '#bcdff2', '#f8dfa9'];
    function kidCover(t){
      const picture = coverPictures.find(([pattern]) => pattern.test(t.title))?.[1] || t.icon;
      const hue = Array.from(t.title).reduce((sum, ch) => sum + ch.codePointAt(0), 0) % coverColors.length;
      const notes = MC.skyline(t.notes).slice(0, 4);
      const low = Math.min(...notes.map(n => n.m)), span = Math.max(5, ...notes.map(n => n.m - low));
      return `<span class="sg-cover" style="--cover:${coverColors[hue]}" aria-hidden="true">${picture
        ? `<span class="ic">${esc(picture)}</span>`
        : `<span class="melody">${notes.map((n, i) => `<i style="--x:${i * 26}%;--y:${12 + (n.m - low) / span * 68}%;--pitch:${MC.colorOf(n.m)}"></i>`).join('')}</span>`}</span>`;
    }
    function kidFolder(t){
      if(t.exercise || t.source === 'musicxml' || /\bbook\b/i.test(t.title)) return 'book';
      return t.tag === 'class' || recId(t) ? 'class' : 'own';
    }
    let testShelf = null;                  // tools/test-pack.py: every pack song on her home, for testing
    let kidShelfFolder = '';
    function kidHome(exercises){
      const week = shelfTakes.get(readWeek()) || exercises[0];
      const learned = testShelf ? testShelf.filter(id => id !== week.id && shelfTakes.has(id)).map(id => shelfTakes.get(id)).sort((a, b) => a.title.localeCompare(b.title))
        : readLearned().filter(id => id !== week.id && shelfTakes.has(id)).slice(0, 6).map(id => shelfTakes.get(id));
      const copy = kidCopy(), groups = { class: [], book: [], own: [] };
      learned.forEach(t => groups[kidFolder(t)].push(t));
      const folders = Object.keys(groups).filter(key => groups[key].length);
      if(!folders.includes(kidShelfFolder)) kidShelfFolder = folders[0];
      const icons = { class: '🎒', book: '📖', own: '♫' };
      host.innerHTML = `<div class="sg-kidhome">
        <section class="sg-feature" aria-labelledby="sgWeekHeading">
          <h2 id="sgWeekHeading">${copy.week}</h2>
          <button type="button" class="sg-week" data-id="${esc(week.id)}">
            ${kidCover(week)}<span class="nm">${esc(week.title)}</span><span class="go" aria-hidden="true"></span>
          </button>
        </section>
        ${folders.length ? `<div class="sg-kidfolders" role="group" aria-label="${copy.library}">${folders.map(key =>
          `<button type="button" data-folder="${key}" aria-pressed="${key === kidShelfFolder}" aria-controls="sgKidLibrary"><span aria-hidden="true">${icons[key]}</span>${copy[key]}</button>`).join('')}</div>
        <section class="sg-kidlibrary" id="sgKidLibrary" aria-label="${copy[kidShelfFolder]}">${folders.map(key =>
          `<div class="sg-learned" data-collection="${key}"${key === kidShelfFolder ? '' : ' hidden'}>${groups[key].map(t =>
            `<button type="button" class="sg-tile" data-id="${esc(t.id)}">${kidCover(t)}<span class="nm">${esc(t.title)}</span><span class="go" aria-hidden="true"></span></button>`).join('')}</div>`).join('')}</section>` : ''}
      </div>`;
      const library = host.querySelector('.sg-kidlibrary');
      const tabs = host.querySelectorAll('[data-folder]');
      const collections = host.querySelectorAll('[data-collection]');
      tabs.forEach(b => b.onclick = () => {
        kidShelfFolder = b.dataset.folder;
        tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab === b)));
        collections.forEach(list => { list.hidden = list.dataset.collection !== kidShelfFolder; });
        library.setAttribute('aria-label', copy[kidShelfFolder]);
      });
      host.querySelectorAll('[data-id]').forEach(b => b.onclick = () => open(shelfTakes.get(b.dataset.id)));
    }

    // ── Player ──────────────────────────────────────────────────────────
    function open(t){
      closePianoTurn();
      host.classList.remove('sg-kid-on');
      d.kbSettings?.(null);
      stopAll(); stopSing();             // a refresh mid-song must not leave the old clock, notes or media running
      take = t;
      const level = d.getLevel();
      // the Songs keyboard spans at least C2–C6 (d.songRange): a song keeps its real octave
      notes = fitToRange(MC.skyline(t.notes), d.songRange ? d.songRange() : level.range);
      // practice part set in ✏️ Fix notes: practise just that bit
      partOnly = !!(t.section && t.section.to != null);
      if(partOnly){
        const part = notes.filter(n => n.t >= t.section.from - 1e-6 && n.t < t.section.to);
        if(!part.length) partOnly = false;
        // no recording: the part starts at beat 0, so Play along doesn't sit
        // through empty bars first. With a recording the clock IS the media,
        // so beats stay absolute and the loop handles the part.
        else notes = (recId(t)) ? part : part.map(n => ({ ...n, t: n.t - t.section.from }));
      }
      // Sprout starts a little slower — rhythm is new
      if(together){ together = false; dadChords = []; dadAt = undefined; const kb0 = d.getKb(); kb0 && kb0.setDad([]); d.onTogether && d.onTogether(false); }
      const normal = Math.max(1, Math.round((t.bpm || 90) * (level.id === 'sprout' ? 0.8 : 1)));
      bpm = normal; idx = 0; wrong = 0; judged.clear();
      phrase = notes; arr = partOnly ? null : arrangeFor(t, phrase, bpm); shownRep = -1;
      mode = 'wait';
      host.classList.add('sg-open');
      d.onOpen && d.onOpen({ ...t, notes });
      host.innerHTML = `
        <div class="sg-top"><button class="sg-btn" id="sgBack" aria-label="Back to songs">←</button>
          <span class="t"><span class="sg-song-icon" aria-hidden="true">${esc(t.icon || '🎵')} </span>${esc(t.title)}</span>
          <button class="sg-btn sg-gear" id="sgGear" aria-expanded="false" aria-controls="sgOptions">Options</button>
          ${kid() ? `<div class="sg-kidbtns" role="group" aria-label="Hear, sing, play">
            <div class="sg-kidtools">
            <button type="button" data-piano-action="hear" aria-label="Hear" title="Hear">👂</button>
            <button type="button" data-piano-action="sing" aria-label="Sing" title="Sing">🎤</button>
            <button type="button" data-piano-action="play" aria-label="Play" title="Play">🎹</button></div>
            <div class="sg-kidtools">
            <button type="button" data-keys="names" aria-label="Note names on the keys" title="Note names on the keys">Do</button>
            <button type="button" data-keys="colors" aria-label="Colours on the keys" title="Colours on the keys">🎨</button>
            <button type="button" data-keys="light" aria-label="Light up the next key" title="Light up the next key">💡</button></div></div>` : ''}
          </div>
        <details class="sg-grown" id="sgOptions"><summary>Options</summary>
          <div class="sg-kid" role="group" aria-label="Song modes">
            <button class="sg-btn" id="sgDemo" title="Hear it and watch the notes">${modeLabel('hear', plain() ? 'Hear song' : 'Listen')}</button>
            <button class="sg-btn go" id="sgTimed" title="The music plays — tap each note as it reaches the line">${modeLabel('play', 'Play along')}</button>
            <button class="sg-btn" id="sgWait" title="The next key glows and waits for you">${modeLabel('step', 'Step by step')}</button>
          </div>
          <div class="sg-option-row">
            <button class="sg-btn" id="sgQuickSpeed" type="button">Speed: Normal</button>
            <div id="sgAppearance"></div>
          </div>
          <div class="sg-piano-options">
            <select class="sg-btn" id="sgPianoPart" aria-label="Practice part"></select>
            <div class="sg-piano-source">
              <span class="sg-piano-input" role="status"></span>
              ${d.connectPianoMidi ? '<button class="sg-btn" data-piano-action="midi">Connect MIDI</button>' : ''}
              ${d.startPianoInput ? '<button class="sg-btn" data-piano-action="mic">Use mic</button>' : ''}
            </div>
          </div>
          <details class="sg-advanced"><summary>Grown-ups</summary>
          ${t.rough ? '<p class="sg-rough">Rough notes: this piece was heard from the recording alone, and instrumental pieces come out rough that way. Add its sheet music (📷 Sheet music photo, or a .song.json made with the sheet) for exact notes.</p>' : ''}
          <button class="sg-btn" id="sgWeek">${readWeek() === t.id ? '⭐ This week’s song' : '⭐ Set as this week’s song'}</button>
          <div class="sg-piano-settings"><button class="sg-btn" id="sgPianoMode"${d.belowHost ? ' hidden' : ''}>Play on my piano</button>
            ${d.startPianoInput ? '<button class="sg-btn" id="sgPianoMic" aria-pressed="false">Start piano microphone</button>' : ''}</div>
          <div class="sg-ctrl">
            ${d.mic ? '<button class="sg-btn" id="sgSing">🎤 Sing it</button>' : ''}
            <button class="sg-btn" id="sgTogether" title="Her keyboard plays the tune — the screen keyboard is Dad's chords">👨‍👧 Together</button>
            <button class="sg-btn" id="sgJam" title="Open this song on Beat Hive's pads, at its tempo">🥁 Jam</button>
            ${window.SongFile && SongFile.writeMusicXML ? '<button class="sg-btn" id="sgExport" title="Save as sheet music (MusicXML → print from MuseScore) or MIDI">📄 Export</button>' : ''}
            <button class="sg-btn sel" id="sgGuide" title="Melody plays along in Play along">🔈</button>
            <button class="sg-btn" id="sgLoop" title="Loop a part: tap at the start, tap at the end, tap again to clear" style="display:none">🔁</button>
            <button class="sg-btn" id="sgBetter" title="Send the recording to your song analyzer for cleaner notes + chords" style="display:none">✨ Better notes</button>
            <button class="sg-btn" id="sgRestart" title="Start over">↺</button>
            ${window.Studio ? '<button class="sg-btn" id="sgEdit" title="Fix wrong notes, set the practice part">✏️ Fix</button>' : ''}
            <label>🐢<input type="range" id="sgTempo" min="${Math.max(1, Math.min(40, Math.round(normal * .75)))}" max="${Math.max(160, normal)}" value="${bpm}">🐇 <span id="sgBpm">${bpm}</span></label>
            <span class="sg-arr" id="sgArr" aria-live="polite"></span>
          </div>
          <div class="sg-views" role="group" aria-label="Practice view" style="margin-top:6px">
            <button class="sg-btn" data-view="fall" title="Notes fall onto their keys">⬇ Falling notes</button>
            <button class="sg-btn" data-view="lane" title="Notes slide to the line">〰 Rhythm lane</button>
            <button class="sg-btn" data-view="score" title="The notes on a staff">𝄞 Score</button></div>
          </details>
        </details>
        <div id="sgExRow" class="sg-ctrl" style="display:none">
          <button class="sg-btn" id="sgExXml" title="Open in MuseScore (free) to print the score">🎼 Sheet music (.musicxml)</button>
          <button class="sg-btn" id="sgExMid">🎹 MIDI (.mid)</button>
          <span style="font-size:.72rem;color:var(--text-2)">Print it from <b>MuseScore</b> (free): File → Open → Print / Export PDF</span></div>
        <div id="sgAnRow" class="sg-ctrl" style="display:none">
          <input id="sgAnUrl" type="text" placeholder="https://<you>-song-analyzer.hf.space" style="flex:1;min-width:220px;background:var(--stage);border:1px solid var(--line-strong);border-radius:8px;color:var(--text);padding:6px 8px">
          <button class="sg-btn go" id="sgAnGo">Analyze</button></div>
        ${partOnly ? `<div class="sg-ctrl" style="font-size:.75rem;color:var(--gold)">⟦ Practice part: bars ${Math.floor(t.section.from / bpbOf(t)) + 1}–${Math.ceil(t.section.to / bpbOf(t))} ⟧ <button class="sg-btn" id="sgWhole">Whole song</button></div>` : ''}
        <div class="sg-prog"><i id="sgProg"></i></div>
        <div id="sgMedia" class="sg-media"></div>
        <div class="sg-cue" aria-live="polite"><b id="sgCueTxt"></b><span class="sg-timing-slot"><span class="sg-timing" id="sgTiming"></span><span id="sgCountIn" class="sg-timing"></span></span><span class="pips" role="progressbar" aria-label="Song progress">${'<i></i>'.repeat(8)}</span></div>
        <section class="sg-piano-practice" aria-label="Play on my piano">
          ${kid() ? `<div class="sg-kidstage"><div class="sg-kidbeat" aria-hidden="true"></div><div class="sg-kidsheet" role="img" aria-label="Music sheet"></div><div class="sg-kidcredits" aria-hidden="true"></div></div><div class="sg-kidside"><div class="sg-kidcoach">` : `<div class="sg-piano-bar"><span class="sg-part-name"></span><div class="sg-piano-actions">
            <button class="sg-btn" data-piano-action="hear">Hear part</button>
          </div></div>`}
          <div class="sg-piano-message" role="status"></div>
          ${kid() ? `<div class="sg-kidnow" aria-hidden="true"><span class="big"></span>
            <b class="gauge" role="img" aria-label="Score 0%" data-score="0">
              <span class="track"><i></i><span class="shine"></span></span>
              <em style="left:${KID_GOAL * 100}%"><span class="spark"></span></em></b></div>
          <div class="sg-kidsum celebrate"><img class="bunny" src="assets/bunny.png" width="48" height="48" alt="" hidden>
            <span class="stars" role="img" hidden><span></span><span></span><span></span></span></div>
          <div class="sg-kidlatest" role="status"></div></div>
          <button type="button" class="sg-kidparent" aria-label="Grown-ups: press and hold for details" title="Hold for details">👪</button>
          <div class="sg-kidparent-panel">
          <div class="sg-kidgoals" role="group" aria-label="Play it">
            <button type="button" data-goal="vol" data-val="loud" title="Loud" aria-label="Play loud">🐘</button><button type="button" data-goal="vol" data-val="soft" title="Soft" aria-label="Play soft">🐭</button>
            <span class="sep" aria-hidden="true"></span>
            <button type="button" data-goal="touch" data-val="smooth" title="Smooth" aria-label="Play smooth">🫧</button><button type="button" data-goal="touch" data-val="sticky" title="Sticky" aria-label="Play sticky (short)">🐸</button></div>
          <div class="sg-kidsum detail"></div><ol class="sg-kidfb" aria-label="How it went"></ol></div>` : ''}
          <div class="sg-piano-count" role="progressbar" aria-label="Part progress" aria-valuemin="0"></div>
          <div class="sg-piano-targets" role="group" aria-label="Piano notes" tabindex="-1">
            <div class="sg-piano-cards" aria-live="polite"></div>
            <div class="sg-piano-result" hidden>
              <button class="sg-btn" data-piano-action="again" hidden>Repeat part</button>
              <button class="sg-btn sel" data-piano-action="next" hidden>Next part</button>
              ${kid() ? '<button class="sg-btn" data-piano-action="home" hidden aria-label="Home">🏠</button>' : ''}
            </div>
          </div>
          ${kid() ? '</div>' : ''}
        </section>
        <div class="sg-field" id="sgField"><canvas class="sg-canvas" id="sgCanvas"></canvas></div>`;
      modeControls = host.querySelector('.sg-kid');
      timingEl = host.querySelector('#sgTiming');
      countInEl = host.querySelector('#sgCountIn');
      speedButton = host.querySelector('#sgQuickSpeed');
      stopEl = null;
      if(d.belowHost){
        d.belowHost.innerHTML = `<button class="sg-btn sg-stop" id="sgStop">Stop</button>
          <button class="sg-btn sg-piano-entry" id="sgPianoQuick">${modeLabel('piano', 'Play on my piano')}</button>`;
        stopEl = d.belowHost.querySelector('#sgStop');
        modeBtn('#sgPianoQuick').onclick = startPianoTurn;
      }
      cueEl = host.querySelector('#sgCueTxt'); pipEl = [...host.querySelectorAll('.sg-cue .pips i')]; cueKey = ''; pipLit = -1;
      canvas = host.querySelector('#sgCanvas'); ctx2 = canvas.getContext('2d'); arrEl = host.querySelector('#sgArr');
      progEl = host.querySelector('#sgProg');
      host.querySelector('#sgBack').onclick = () => {
        if(!pianoTurn || kid()){ renderShelf(); return; }
        closeOptions(); startMode('wait');
        (modeBtn('#sgPianoQuick') || host.querySelector('#sgGear')).focus({preventScroll:true});
      };
      pianoPane = host.querySelector('.sg-piano-practice');
      const pianoModeButton = host.querySelector('#sgPianoMode');
      if(pianoModeButton) pianoModeButton.onclick = () => {
        if(!pianoTurn){ startPianoTurn(); return; }
        endPianoInput();
        pianoTurn.source = 'keys';
        host.querySelector('details.sg-grown').open = false;
        drawPianoTurn();
        if(!pianoTurn.blocked && !pianoTurn.guiding && pianoTurn.index < pianoTurn.notes.length){
          pianoMessage('Play the highlighted note on your piano.');
        }
        pianoPane.querySelector('.sg-piano-targets').focus({preventScroll:true});
      };
      const pianoMic = host.querySelector('#sgPianoMic');
      if(pianoMic) pianoMic.onclick = () => { startPianoTurn(); void startPianoMic(); };
      host.querySelector('[data-piano-action="hear"]').onclick = () => hearPianoPhrase();
      const singBtn = host.querySelector('[data-piano-action="sing"]');
      if(singBtn) singBtn.onclick = () => hearPianoPhrase(true);
      const playBtn = host.querySelector('[data-piano-action="play"]');
      if(playBtn) playBtn.onclick = () => { if(pianoTurn && !pianoTurn.guiding && !pianoTurn.blocked){ usePianoPart(pianoTurn.part); spotlight(null); pianoMessage('Ready… play on Go!'); startKidBeat(pianoTurn, { countIn: true, clicks: true }); } };
      host.querySelectorAll('[data-keys]').forEach(b => {
        const k = b.dataset.keys, on = () => k === 'light' ? d.kidKeys?.().light !== false : !!d.kidKeys?.()[k];
        b.setAttribute('aria-pressed', String(on()));
        b.onclick = () => { d.setKidKeys?.({ [k]: !on() }); b.setAttribute('aria-pressed', String(on())); if(pianoTurn) drawPianoTurn(); };
      });
      const pb = pianoPane.querySelector('.sg-kidparent');
      if(pb){
        let hold = 0;
        const done = () => clearTimeout(hold);
        pb.onpointerdown = e => { e.preventDefault(); hold = setTimeout(() => {
          try{ localStorage.setItem(PARENT_KEY, parentView() ? '0' : '1'); }catch(err){}
          if(pianoTurn) drawPianoTurn();
        }, 1500); };
        pb.onpointerup = pb.onpointerleave = pb.onpointercancel = done;
        pb.onkeydown = e => { if((e.key === 'Enter' || e.key === ' ') && !e.repeat){ e.preventDefault(); pb.onpointerdown(e); } };
        pb.onkeyup = done;
      }
      pianoPane.querySelectorAll('.sg-kidgoals button').forEach(b => b.onclick = () => { setGoal(b.dataset.goal, b.dataset.val); if(pianoTurn) drawPianoTurn(); });
      const homeBtn = pianoPane.querySelector('[data-piano-action="home"]');
      if(homeBtn) homeBtn.onclick = () => renderShelf();
      const weekBtn = host.querySelector('#sgWeek');
      weekBtn.onclick = () => { setWeek(t.id); weekBtn.textContent = '⭐ This week’s song'; };
      const partSelect = host.querySelector('#sgPianoPart');
      partSelect.onchange = () => {
        closeOptions(); usePianoPart(+partSelect.value);
      };
      pianoPane.querySelector('[data-piano-action="again"]').onclick = () => { usePianoPart(pianoTurn.part); if(kid()) playBtn?.onclick(); };
      pianoPane.querySelector('[data-piano-action="next"]').onclick = () => usePianoPart(pianoTurn.part + 1);
      const midi = host.querySelector('[data-piano-action="midi"]');
      if(midi) midi.onclick = d.connectPianoMidi;
      const mic = host.querySelector('[data-piano-action="mic"]');
      if(mic) mic.onclick = startPianoMic;
      // switching view keeps the song, place, tempo and results — only the
      // drawing changes; not mid-run (Stop first) so the performance stays put
      host.querySelectorAll('.sg-views .sg-btn').forEach(b => b.onclick = () => {
        if(timed || demo || viewOf() === b.dataset.view) return;
        d.setView && d.setView(b.dataset.view);
        setBtns(); sizeCanvas(); pulse(true);
      });
      host.querySelector('#sgRestart').onclick = () => startMode(mode);
      if(stopEl) stopEl.onclick = () => {
        startMode('wait');
        (modeBtn('#sgPianoQuick') || host.querySelector('#sgGear')).focus({preventScroll:true});
      };
      // Grown-ups: the ⚙︎ in the song header opens the same panel; while it is
      // open the keyboard settings (range, MIDI, ⚙︎ hold) live inside it
      const grown = host.querySelector('details.sg-grown'), gear = host.querySelector('#sgGear');
      gear.onclick = () => { grown.open = !grown.open; };
      grown.addEventListener('toggle', () => {
        if(!host.contains(grown)) return;
        gear.setAttribute('aria-expanded', String(grown.open));
        if(d.kbSettings) d.kbSettings(grown.open ? grown : null);
        if(viewOf() === 'fall') sizeCanvas();
      });
      // stopping Listen goes back to step-by-step from the top, guide key lit
      modeBtn('#sgDemo').onclick = () => {
        if(demo){ startMode('wait'); return; }
        exitPianoForSong();
        closeOptions();
        startDemo();
        stopEl?.focus({preventScroll:true});
      };
      modeBtn('#sgWait').onclick = () => {
        closeOptions(); startMode('wait');
        (modeBtn('#sgPianoQuick') || gear).focus({preventScroll:true});
      };
      const tb = modeBtn('#sgTimed');
      tb.onclick = () => {
        closeOptions(); startMode(timed ? 'wait' : 'timed');
        (timed ? stopEl : modeBtn('#sgPianoQuick'))?.focus({preventScroll:true});
      };
      const sb = host.querySelector('#sgSing'); if(sb) sb.onclick = toggleSing;
      const gb = host.querySelector('#sgGuide');
      gb.onclick = () => { guideOn = !guideOn; gb.classList.toggle('sel', guideOn); gb.textContent = guideOn ? '🔈' : '🔇'; };
      const tr = host.querySelector('#sgTempo');
      if(tr) tr.oninput = () => {
        if(media){ rate = +tr.value / 100; media.playbackRate = rate; host.querySelector('#sgBpm').textContent = tr.value + '%'; }
        else { bpm = +tr.value; host.querySelector('#sgBpm').textContent = bpm; if(!timed && !demo){ arr = partOnly ? null : arrangeFor(t, phrase, bpm); arrLabel(); } }
        updateSpeed();
      };
      const normalSpeed = () => media ? 100 : normal;
      const slowSpeed = () => Math.max(+tr.min, Math.round(normalSpeed() * .75));
      function updateSpeed(){
        const value = +tr.value;
        const label = value === normalSpeed() ? 'Normal' : value === slowSpeed() ? 'Slow' : media ? value + '%' : value + ' BPM';
        speedButton.textContent = 'Speed: ' + label;
        speedButton.disabled = slowSpeed() === normalSpeed();
      }
      speedButton.onclick = () => {
        tr.value = +tr.value === slowSpeed() ? normalSpeed() : slowSpeed();
        tr.oninput();
      };
      updateSpeed();
      host.querySelector('#sgLoop').onclick = setLoop;
      const wb = host.querySelector('#sgWhole'); if(wb) wb.onclick = () => open({ ...t, section: null });
      const eb = host.querySelector('#sgEdit'); if(eb) eb.onclick = () => openStudio();
      host.querySelector('#sgTogether').onclick = () => setTogether(!together);
      const xb = host.querySelector('#sgExport');
      if(xb){
        xb.onclick = () => { const r = host.querySelector('#sgExRow'); r.style.display = r.style.display === 'none' ? 'flex' : 'none'; };
        host.querySelector('#sgExXml').onclick = () => exportSong(t, 'xml');
        host.querySelector('#sgExMid').onclick = () => exportSong(t, 'mid');
      }
      // same origin → Beat Hive reads this song from the shared library
      host.querySelector('#sgJam').onclick = () => { stopAll(); window.open('../beat-hive/?song=' + encodeURIComponent(t.id), '_blank'); };
      host.querySelector('#sgBetter').onclick = betterNotes;
      host.querySelector('#sgAnGo').onclick = () => {
        const u = host.querySelector('#sgAnUrl').value.trim();
        if(!/^https:\/\//.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u)) { host.querySelector('#sgAnUrl').style.borderColor = '#e94560'; return; }
        try{ localStorage.setItem(AN_KEY, u); }catch(e){}
        host.querySelector('#sgAnRow').style.display = 'none';
        betterNotes();
      };
      canvas.onclick = seekTo;
      sizeCanvas(); pulse(true);
      startMode('wait');
      // Listen / Play along stay disabled until the recording is in: waiting
      // inside the tap would lose the user gesture and iOS blocks play().
      mediaLoading = true; setBtns();
      mediaReady = loadMedia(t).catch(() => {}).then(() => { if(take === t){ mediaLoading = false; setBtns(); } });
      if(kid()){ host.classList.add('sg-kid-on'); startPianoTurn(); spotlight('hear'); if(!pianoTurn.blocked) pianoMessage(kidCopy().ready); }
    }

    // ── Original recording (video / audio) ──────────────────────────────
    function dropMedia(){
      if(media){ try{ media.pause(); }catch(e){} media.removeAttribute('src'); media = null; }
      if(mediaUrl){ URL.revokeObjectURL(mediaUrl); mediaUrl = null; }
      loopAB = null; abStage = 0; rate = 1;
    }
    async function loadMedia(t){
      dropMedia();
      const id = recId(t);
      if(!id) return;
      let blob = null; try{ blob = await MC.store.getAudio(id); }catch(e){}
      if(!blob || take !== t) return;                       // gone, or user moved on
      const isVideo = (t.sync && t.sync.kind) === 'video' || /^video\//.test(blob.type);
      const el = document.createElement(isVideo ? 'video' : 'audio');
      mediaUrl = URL.createObjectURL(blob);
      el.src = mediaUrl; el.preload = 'auto'; el.playsInline = true;
      el.preservesPitch = true; el.webkitPreservesPitch = true;   // slow down, same pitch
      if(isVideo){ el.muted = false; host.querySelector('#sgMedia').appendChild(el); }
      media = el;
      // the slider becomes speed (50–100 %), the guide melody is the original itself
      const tr = host.querySelector('#sgTempo');
      if(tr){ tr.min = 50; tr.max = 100; tr.value = 100; tr.oninput(); }
      const gb = host.querySelector('#sgGuide'); if(gb) gb.style.display = 'none';
      host.querySelector('#sgLoop').style.display = '';
      if(partOnly){                                         // the saved part loops on the recording
        loopAB = { from: t.section.from, to: t.section.to }; abStage = 2;
        const lb = host.querySelector('#sgLoop'); lb.textContent = '🔁 Part'; lb.classList.add('sel');
      }
      if(window.Hear && Hear.analyzeRemote) host.querySelector('#sgBetter').style.display = '';
      if(t.analyzed){ const bb = host.querySelector('#sgBetter'); bb.textContent = '✨ Analyzed'; bb.title = 'Analyzed by the song analyzer — tap to run again'; }
      const dt = modeBtn('#sgDemo'); if(dt && !plain()) setModeLabel(dt, isVideo ? '▶ Watch' : '👂 Listen');
    }
    // ✨ Better notes: full-band separation + melody + beats + chords on the
    // user's own HF Space (~/song-analyzer). On-device notes stay if it fails.
    const AN_KEY = MC.adoptKey('musicEco_analyzerUrl');
    async function betterNotes(){
      const t = take, b = host.querySelector('#sgBetter');
      let url = ''; try{ url = localStorage.getItem(AN_KEY) || ''; }catch(e){}
      if(!url){ host.querySelector('#sgAnRow').style.display = 'flex'; host.querySelector('#sgAnUrl').focus(); return; }
      const id = recId(t);
      let blob = null; try{ blob = await MC.store.getAudio(id); }catch(e){}
      if(!blob){ b.textContent = '✨ No recording'; return; }
      stopAll();
      const label = { preparing: '✨ Preparing…', uploading: '✨ Uploading…', queued: '✨ Analyzing… (up to a minute)' };
      b.disabled = true; b.textContent = label.preparing;
      try{
        const res = await Hear.analyzeRemote(url, blob, { onPhase: ph => { if(take === t) b.textContent = label[ph] || b.textContent; } });
        const better = MC.songFromAnalysis(t, res);
        if(better.notes.length < 4) throw new Error('the analyzer found no clear tune');
        await MC.store.saveTake(better);
        if(take === t) open(better);
      }catch(e){
        b.disabled = false; b.textContent = '✨ Try again'; b.title = 'Last try: ' + e.message;
        if(/address|https/.test(e.message)) { try{ localStorage.removeItem(AN_KEY); }catch(_){} }
        console.warn('[songs] analyzer:', e.message);
      }
    }

    // ✏️ Fix notes (studio.js) takes over this panel; the keyboard stays below
    // song/notice: reopen on unsaved edits after a failed save (the shelf copy is still `take`)
    function openStudio(song, notice){
      const t = take;
      stopAll(); stopSing(); pulse(false); dropMedia();
      d.kbSettings?.(null);
      host.classList.remove('sg-open', 'sg-fallview');
      d.onClose && d.onClose();
      Studio.open(host, song || t, {
        notice,
        audio: d.audio,
        playNote: (m, when, dur, o) => d.playNote(d.audio(), m, when, dur, o),
        cancelNotes: d.cancelNotes,
        range: d.range,
        onSave: async edited => {
          // a starter song is saved as her own copy; the built-in stays as is
          if(edited.source === 'builtin') edited = MC.makeTake({ ...edited, id: null, createdAt: Date.now(),
            source: 'edited', title: edited.title + ' (my version)' });
          // a failed write (storage full / blocked) must not look saved: back to
          // the editor with the edits and say so — Save tries again
          try{ await MC.store.saveTake(edited); }
          catch(e){ console.warn('[songs] save failed:', e && e.message); openStudio(edited, '⚠️ Couldn’t save on this device (storage full or blocked) — your changes are still here. Free some space, then press Save again.'); return; }
          open(edited);
        },
        onClose: () => open(t),
      });
    }

    // 📄 Export: the whole song as written (not the practice part, not
    // transposed for a level), with chord symbols — analyzer's, else suggested
    function exportSong(t, kind){
      const song = { ...t, parts: { ...(t.parts || {}),
        chords: (t.parts && t.parts.chords && t.parts.chords.length) ? t.parts.chords : MC.autoChords(t) } };
      const name = (t.title || 'song').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'song';
      const blob = kind === 'xml'
        ? new Blob([SongFile.writeMusicXML(song)], { type: 'application/vnd.recordare.musicxml+xml' })
        : new Blob([SongFile.writeMidi(song, { chords: true })], { type: 'audio/midi' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name + (kind === 'xml' ? '.musicxml' : '.mid');
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }

    function setTogether(on){
      together = on;
      const b = host.querySelector('#sgTogether'); if(b) b.classList.toggle('sel', on);
      if(on){
        const given = take.parts && take.parts.chords && take.parts.chords.length ? take.parts.chords : null;
        dadChords = given
          ? given.map(c => ({ ...c, ms: c.ms || MC.chordTones(c.root, c.minor) }))
          : MC.autoChords({ ...take, notes });           // no chords in the song: harmonise the tune
      } else { dadChords = []; }
      dadAt = undefined;
      d.onTogether && d.onTogether(on);
      updateDad(curBeat()); draw();
    }
    // chords follow the practice arrangement: the phrase's chords, repeated on
    // each repeat (cached so chord identity — and dadAt — stays stable)
    let chordCache = { src: null, arr: null, out: [] };
    function chordsFor(src){
      if(!src || !src.length || !arr || arr.reps < 2 || notes !== arr.notes) return src;
      if(chordCache.src !== src || chordCache.arr !== arr){
        const out = [];
        for(let r = 0; r < arr.reps; r++) src.forEach(c => { if(c.t < arr.beats) out.push({ ...c, t: c.t + r * arr.beats }); });
        chordCache = { src, arr, out };
      }
      return chordCache.out;
    }
    function updateDad(beat){
      const kb = d.getKb(); if(!kb) return;
      const c = together ? MC.chordAt(chordsFor(dadChords), beat) : null;
      if(c === dadAt) return;
      dadAt = c; kb.setDad(c ? c.ms : []);
    }

    function curBeat(){
      const run = timed || demo;
      if(run) return nowBeat(run);
      return notes[Math.min(idx, notes.length - 1)] ? notes[Math.min(idx, notes.length - 1)].t : 0;
    }
    // 🔁: tap = loop starts here, tap = ends here, tap = clear
    function setLoop(){
      const b = host.querySelector('#sgLoop');
      if(abStage === 0){ loopAB = { from: Math.floor(curBeat()), to: null }; abStage = 1; b.textContent = '🔁 A…'; b.classList.add('sel'); }
      else if(abStage === 1){
        const to = Math.ceil(curBeat());
        if(to <= loopAB.from + 1){ return; }
        loopAB.to = to; abStage = 2; b.textContent = '🔁 A–B';
      } else { loopAB = null; abStage = 0; b.textContent = '🔁'; b.classList.remove('sel'); }
    }
    // tap the note strip: jump there (playing) or move the next step there (step mode)
    function seekTo(e){
      if(viewOf() === 'fall') return;
      if(!take) return;
      const x = e.clientX - canvas.getBoundingClientRect().left;   // offsetX is unreliable
      const beat = (x + camX - 70) / ppb();
      const run = timed || demo;
      if(run && run.media){
        run.media.currentTime = Math.max(0, MC.beatToSec(take, beat - 0.5));
        notes.forEach((n, i) => { if(n.t >= beat - 0.5) judged.delete(i); });
      } else if(!run){
        const i = notes.findIndex(n => n.t >= beat - 0.25);
        if(i >= 0){ idx = i; progress(); target(); animateTo(); }
      }
    }

    // practice view: 'lane' (rhythm lane) | 'score' (staff). Chosen in Songs
    // and saved by the app (d.getView); falls back to the level's own view.
    function viewOf(){
      const v = d.getView && d.getView();
      return v === 'fall' || v === 'lane' || v === 'score' ? v : d.getLevel().see === 'lane' ? 'lane' : 'score';
    }
    // canvas colours come from the theme tokens, read once per theme change
    const PAL0 = { stage: '#06050f', staff: '#2c2c52', line: '#3a3a66', line2: '#4a4a78', grid: '#2a2a50', text: '#ffffff', text2: '#9a9ac0', clef: '#6a6aa0', gold: '#ffd54f', fade: '#e6e6f0', now: '#7ec8ff', chord: 'rgba(255,213,79,.9)' };
    const pal = () => (d.palette && d.palette()) || PAL0;
    function sizeCanvas(){
      if(!canvas || pianoTurn) return;
      const v = viewOf(), lane = v === 'lane';
      // classes first: the shell compacts around Falling notes, then we measure
      const field = host.querySelector('#sgField'); field && field.classList.toggle('fall', v === 'fall');
      host.classList.toggle('sg-fallview', v === 'fall');
      // short landscape phones: keep the keyboard on screen
      const short = window.innerHeight < 500;
      const w = canvas.clientWidth || 360;
      let h = lane ? (short ? 92 : 150) : (short ? 120 : 170);
      // Falling notes: the field takes the room left above the keyboard, so
      // the hit line, the keys and Stop are on screen together
      if(v === 'fall'){
        const top = canvas.getBoundingClientRect().top + window.scrollY;
        const below = d.belowField ? d.belowField(canvas) : 220;
        h = Math.round(Math.max(short ? 110 : window.innerHeight < 720 ? 130 : 170, Math.min(460, window.innerHeight - top - below - 10)));
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.height = h + 'px';
      ctx2.setTransform(dpr, 0, 0, dpr, 0, 0);
      if(!timed && !demo && mode === 'wait' && notes[idx]){
        cancelAnimationFrame(raf); raf = 0;
        camX = xOf(notes[idx].t) - camLead();
      }
      draw();
    }

    function setBtns(){
      if(!canvas) return;
      const separateStop = !!stopEl;
      const play = modeBtn('#sgTimed'), hear = modeBtn('#sgDemo'), step = modeBtn('#sgWait');
      const piano = modeBtn('#sgPianoQuick');
      setModeLabel(hear, demo && !separateStop ? 'Stop' : plain() ? 'Hear song' : 'Listen');
      setModeLabel(play, timed && !separateStop ? 'Stop' : 'Play along');
      [[hear, !!demo], [play, !!timed],
        [step, mode === 'wait' && !demo && !pianoTurn], [piano, !!pianoTurn]].forEach(([button, active]) => {
        if(!button) return;
        button.classList.toggle('sel', active);
        button.setAttribute('aria-pressed', String(active));
      });
      [hear, play].forEach(b => { b.disabled = mediaLoading; b.style.opacity = mediaLoading ? '.5' : ''; });
      const v = viewOf(), busy = !!(timed || demo);
      host.querySelectorAll('.sg-views .sg-btn').forEach(b => {
        const on = b.dataset.view === v;
        b.classList.toggle('sel', on); b.setAttribute('aria-pressed', String(on)); b.disabled = busy && !on;
        b.title = busy && !on ? 'Stop first to change the view' : { fall:'Notes fall onto their keys', lane:'Notes slide to the line', score:'The notes on a staff' }[b.dataset.view];
      });
      if(speedButton) speedButton.hidden = busy || mediaLoading;
      if(stopEl){
        stopEl.classList.toggle('on', busy);
        modeBtn('#sgPianoQuick').hidden = busy;
      }
    }

    function stopAll(){
      timingCue('', '');
      if(countInEl) countInEl.textContent = '';
      lastOk = null;
      if(demo){
        // every demo note was scheduled up front — cancel them, don't let the
        // song play out under whatever comes next
        demo.stop = true; d.cancelNotes && d.cancelNotes(demo.tag);
        demo = null;
      }
      if(timed){
        timed.stop = true;
        d.cancelNotes && d.cancelNotes(timed.tag);
        try{ timed.bus.disconnect(); }catch(e){}     // silence a count-in still queued
        timed = null;
      }
      cancelAnimationFrame(raf); raf = 0;
      clearTimeout(finishT); finishT = 0;
      if(media){ try{ media.pause(); }catch(e){} }
      const kb = d.getKb(); kb && kb.setTarget(null);
    }

    // Listen + Play along use the practice arrangement; Step by step waits
    // for her, so it walks the phrase once
    const useArr = on => { notes = on && arr && !media ? arr.notes : phrase; };   // a recording is its own music: never repeated
    // runs every frame while playing: no DOM lookup, and a write only when
    // the repeat changes (arrEl is cached when the song screen is drawn)
    function arrLabel(beat){
      const running = !!(timed || demo) && arr && notes !== phrase;
      if(running){
        if(arr.reps < 2) return;
        const r = Math.max(0, Math.min(arr.reps - 1, Math.floor((beat || 0) / arr.beats)));
        if(r === shownRep) return;
        shownRep = r; if(arrEl) arrEl.textContent = `Repeat ${r + 1} of ${arr.reps}`;
        return;
      }
      const el = arrEl; if(!el) return;
      if(!arr || media){ el.textContent = ''; return; }
      {
        shownRep = -1;
        el.textContent = (arr.reps > 1 ? `🔁 ${arr.reps}× · ` : '') + `${Math.round(arr.sec)} s`;
        el.title = arr.reps > 1 ? `The ${take.exercise ? 'exercise' : 'song'} plays ${arr.reps} times in a row (${Math.round(arr.sec)} s at ${bpm} bpm)` : '';
      }
    }
    function exitPianoForSong(){
      if(!pianoTurn) return;
      closePianoTurn(); sizeCanvas(); pulse(true);
    }
    function startMode(m){
      exitPianoForSong();
      stopAll(); useArr(m === 'timed'); idx = 0; wrong = 0; judged.clear(); hits.clear(); runStart = performance.now();
      if(m === 'timed'){ mode = 'timed'; startTimed(); }
      else { mode = 'wait'; target(); }
      setBtns(); progress(); animateTo(); arrLabel();
    }

    function target(){
      const kb = d.getKb(); if(!kb) return;
      kb.setTarget(idx < notes.length ? notes[idx].m : null);
      if(together && notes[idx]) updateDad(notes[idx].t);
    }
    function progress(){
      const pct = (notes.length ? idx / notes.length * 100 : 0) + '%';
      if(progEl) progEl.style.width = pct;
      const lit = notes.length ? Math.floor(8 * idx / notes.length) : 0;
      if(pipEl && lit !== pipLit){ pipLit = lit; pipEl.forEach((p, k) => p.toggleAttribute('data-lit', k < lit)); }
      if(cueEl){
        const m = notes[idx] && notes[idx].m;
        const key = (demo ? 'L' : timed ? 'T' : mode) + ':' + (timed ? '' : m == null ? '' : m);
        if(key !== cueKey){
          cueKey = key;
          const oct = m == null ? '' : MC.octaveOf(m) <= 3 ? 'low' : MC.octaveOf(m) === 4 ? 'middle' : 'high';
          cueEl.innerHTML = m == null ? '' : demo ? 'LISTEN' : timed ? 'PLAY ALONG'
            : `PLAY <em>${esc(MC.label(m, 'solfege').toUpperCase())}</em><i class="sg-oct ${MC.shapeOf(m)}" style="--c:${MC.colorOf(m)}" role="img" aria-label="${oct}"></i>`;
        }
      }
    }

    // ── Input from the keyboard ─────────────────────────────────────────
    // key released: how long she held it (smooth / sticky)
    function onKeyUp(m){
      const turn = pianoTurn;
      if(!turn?.results || !kid()) return;
      for(let i = turn.results.length - 1; i >= 0; i--){
        const r = turn.results[i];
        if(r && turn.notes[i].m === m && r.hold == null){ r.hold = kidHold(turn, i, (performance.now() - r.pressAt) / 1000); drawKidFeedback(turn, turn.index >= turn.notes.length && turn.completed.size === turn.parts.length, turn.index); break; }
      }
    }
    function onKey(m, vel){
      if(pianoTurn){
        if(pianoTurn.source === 'keys') acceptPianoNote(m, vel);
        return;
      }
      if(!take || demo) return;
      const kb = d.getKb();
      if(mode === 'wait'){
        if(idx >= notes.length) return;
        if(m === notes[idx].m){
          kb && kb.flash(m); judged.set(idx, 'ok'); lastOk = { m, at: performance.now() };
          idx++; progress(); target(); animateTo();
          if(idx >= notes.length) later(finish, 450);
        } else { wrong++; kb && kb.wobble(m); }
        return;
      }
      if(mode === 'timed' && timed && timed.running){
        const beat = heardBeat(timed);
        let best = -1, bestDt = Infinity, near = Infinity, signed = 0;
        notes.forEach((n, i) => {
          if(n.m !== m) return;
          const offset = beat - n.t, dt = Math.abs(offset), result = judged.get(i);
          if(dt < near && (!result || result === 'miss')){ near = dt; signed = offset; }
          if(!result && dt < bestDt){ bestDt = dt; best = i; }
        });
        const W = timed.W, feedback = viewOf() === 'fall';
        if(best >= 0 && bestDt <= W[2]){
          const perfect = bestDt <= W[0], offset = beat - notes[best].t;
          judged.set(best, perfect ? 'tight' : bestDt <= W[1] ? 'loose' : 'ok');
          hits.set(best, { dtMs: Math.round(offset * 60 / timed.bpm * 1000), vel: vel == null ? null : vel });
          kb && kb.flash(m); lastOk = { m, at: performance.now(), star: feedback && perfect && plain() };
          if(feedback){
            if(perfect) timingCue('Perfect!', 'perfect');
            else timingCue(offset < 0 ? 'Play a little later' : 'Play a little sooner', 'adjust');
          }
        } else {
          kb && kb.wobble(m);
          if(feedback && near <= W[2] + 0.4){
            timingCue(signed < 0 ? 'Play a little later' : 'Play a little sooner', 'adjust');
          }
        }
      }
    }

    // ── Sing-along: her voice moves the song forward ────────────────────
    // Octave-agnostic and ±1 semitone: a 4-year-old rarely sings in the
    // written octave, and close counts. Hold ~200 ms to advance; a repeated
    // note (C C) needs a breath/dip in between so one long note can't skip two.
    async function toggleSing(){
      if(sing){ stopSing(); return; }
      if(mode !== 'wait') startMode('wait');
      try{ sing = await d.mic(onSung); }
      catch(e){ const b = host.querySelector('#sgSing'); b && (b.textContent = '🎤 ' + e.message.slice(0, 24)); return; }
      const b = host.querySelector('#sgSing'); b && (b.classList.add('sel'), b.textContent = '🎤 Singing…');
    }
    function stopSing(){
      if(sing){ try{ sing.stop(); }catch(e){} sing = null; }
      sungM = null; hold = 0;
      const b = host && host.querySelector('#sgSing'); b && (b.classList.remove('sel'), b.textContent = '🎤 Sing it');
    }
    function onSung(mf){
      sungM = mf;
      if(mode !== 'wait' || demo || idx >= notes.length){ return; }
      const now = performance.now();
      if(mf == null){ needGap = false; hold = 0; return; }
      if(needGap && now - gapT < 450) return;
      needGap = false;
      const diff = ((mf - notes[idx].m) % 12 + 18) % 12 - 6;
      if(Math.abs(diff) <= 1){
        hold += 30;
        if(hold >= 200){
          hold = 0; needGap = true; gapT = now;
          const kb = d.getKb(); kb && kb.flash(notes[idx].m);
          judged.set(idx, 'ok'); idx++; progress(); target(); animateTo();
          if(idx >= notes.length){ stopSing(); later(finish, 450); }
        }
      } else hold = Math.max(0, hold - 15);
      if(viewOf() !== 'lane') return;
    }

    // ── Clock: Listen and Play along both scroll with the music ─────────
    // Notes move right→left at tempo; the dotted line is "now". Everything
    // is scheduled on the AudioContext clock, the screen just follows it.
    function nowBeat(run){
      run = run || timed || demo;
      if(!run) return 0;
      if(run.media) return MC.secToBeat(take, run.media.currentTime);   // the recording is the clock
      return (d.audio().currentTime - run.t0) / (60 / run.bpm);
    }
    // What she HEARS lags the clock by the output latency (Bluetooth speakers:
    // 100–250 ms). Judge her presses against the heard beat, or a perfect
    // player looks late. Calibrated on the Progress page; else the browser's guess.
    function latencySec(){
      // a calibrated value must be a real number (a stray string or Infinity would freeze judging)
      try{ const v = localStorage.getItem(LATENCY_KEY); if(v != null && v !== '' && Number.isFinite(+v)) return Math.min(1000, Math.max(0, +v)) / 1000; }catch(e){}
      const ac = d.audio && d.audio();
      return ac ? (ac.outputLatency || ac.baseLatency || 0) : 0;
    }
    function heardBeat(run){ return nowBeat(run) - latencySec() / (60 / run.bpm); }
    // keep a loop going; returns true when it jumped
    function keepLoop(run, beat){
      // a lesson step (onDone) plays the part once and finishes — it never loops
      if(onDone || !run.media || !loopAB || loopAB.to == null || beat < loopAB.to) return false;
      run.media.currentTime = Math.max(0, MC.beatToSec(take, loopAB.from - 0.5));
      notes.forEach((n, i) => { if(n.t >= loopAB.from - 0.5 && n.t < loopAB.to){ judged.delete(i); hits.delete(i); } });
      return true;
    }
    function playMedia(fromBeat){
      media.playbackRate = rate;
      media.currentTime = Math.max(0, MC.beatToSec(take, fromBeat));
      const p = media.play();
      // the browser can refuse (autoplay rules, interrupted audio session):
      // don't sit there saying "Stop" over silence — reset and say so
      if(p && p.catch) p.catch(() => {
        startMode('wait');
        const b = modeBtn('#sgDemo'); if(b) setModeLabel(b, 'Tap again');
      });
    }

    function startDemo(){
      stopAll(); stopSing();               // the mic would hear the demo through the speaker
      const ac = d.audio(), spb = 60 / bpm, t0 = ac.currentTime + 0.4;
      useArr(true); idx = 0; judged.clear(); hits.clear();
      demo = { t0, bpm, tag: 'demo' + (++runSeq), stop: false, last: -1, media };
      if(media) playMedia(loopAB ? loopAB.from - 0.5 : -1);                 // her original video/song
      else notes.forEach(n => d.playNote(ac, n.m, t0 + n.t * spb, n.d * spb, { vel: 85, tag: demo.tag }));
      const len = arr && !media ? arr.totalBeats : MC.takeLength({ notes });   // ends after the final bar
      const run = demo;
      const tick = () => {
        if(run.stop) return;
        const beat = nowBeat(run);
        let i = -1; notes.forEach((n, k) => { if(n.t <= beat + 1e-3) i = k; });
        updateDad(beat);
        if(i !== run.last && i >= 0){
          run.last = i; idx = i; progress();
          // a blip (< 0.12 s, e.g. a sliver from a song recording) keeps the
          // key that's lit: the eye can't follow it, it just reads as flicker
          const kb = d.getKb();
          if(kb && notes[i].d * 60 / run.bpm >= 0.12){ kb.setTarget(notes[i].m); kb.flash(notes[i].m); }
        }
        if(keepLoop(run, beat)) run.last = -1;
        camX = xOf(Math.max(-1, beat)) - camLead();
        draw(beat); arrLabel(beat);
        if(beat > len + 0.5 || (run.media && run.media.ended)){ stopAll(); startMode('wait'); return; }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      setBtns();
    }

    function startTimed(){
      stopSing();
      const ac = d.audio(), spb = 60 / bpm, lv = d.getLevel().id, W = WINDOWS[lv] || WINDOWS.bloom;
      const bar = (take.timeSig ? take.timeSig[0] * 4 / take.timeSig[1] : 4);
      const t0 = ac.currentTime + 0.3 + bar * spb;           // one-bar count-in
      const bus = ac.createGain(); bus.connect(ac.destination);
      timed = { t0, bpm, running: true, stop: false, bus, tag: 'play' + (++runSeq), W, media };
      if(media){
        // the original IS the music; its own intro is the count-in
        playMedia((loopAB ? loopAB.from : (notes[0] ? notes[0].t : 0)) - bar);
      } else {
        for(let b = 0; b < bar; b++) d.click(ac, t0 - (bar - b) * spb, b === 0, bus);
        // the "music": melody softly underneath so she hears what to play
        if(guideOn) notes.forEach(n => d.playNote(ac, n.m, t0 + n.t * spb, n.d * spb, { vel: 90, tag: timed.tag, soft: true }));
      }
      const len = arr && !media ? arr.totalBeats : MC.takeLength({ notes });   // one result, after the final bar
      const run = timed;
      const tick = () => {
        if(run.stop) return;
        const beat = nowBeat(run);
        keepLoop(run, beat);
        updateDad(beat);
        const hb = beat - latencySec() / spb;
        if(!run.media && countInEl){
          const count = hb < 0 ? String(Math.min(Math.ceil(bar), Math.ceil(-hb))) : '';
          if(countInEl.textContent !== count) countInEl.textContent = count;
        }
        notes.forEach((n, i) => { if(!judged.has(i) && hb > n.t + W[2]) judged.set(i, 'miss'); });
        const next = notes.findIndex((n, i) => !judged.has(i));
        idx = next < 0 ? notes.length : next; progress();
        const kb = d.getKb();
        // Sprout always sees the next key; others only as it arrives
        const lead = lv === 'sprout' ? 99 : 1;
        if(kb) kb.setTarget(notes[idx] && notes[idx].t - beat < lead ? notes[idx].m : null);
        camX = xOf(Math.max(-bar, beat)) - camLead();
        draw(viewOf() === 'fall' ? hb : beat); arrLabel(beat);
        const looping = loopAB && loopAB.to != null && !onDone;
        const partEnd = onDone && loopAB && loopAB.to != null && beat > loopAB.to + 0.6;
        if((beat > len + 0.6 || partEnd || (run.media && run.media.ended)) && !looping){ run.running = false; finish(); return; }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }

    // ── Timing strip: one dot per note, above the line = early, below = late
    // A child sees dots and one kind sentence; numbers only at 🌳 Grow.
    function timingStrip(per, st, level){
      const W = 280, H = 64, mid = H / 2, win = (WINDOWS[level.id] || WINDOWS.bloom)[2] * 60 / bpm * 1000;
      const col = { tight:'#43a047', loose:'#fdd835', ok:'#fb8c00' };
      const n = per.length, x = i => 10 + (n > 1 ? i / (n - 1) : 0.5) * (W - 20);
      const r = Math.max(1.8, Math.min(4.5, (W - 20) / Math.max(1, n - 1) / 2.4));   // long songs: smaller dots
      const dots = per.map(p => p.dtMs == null
        ? `<circle cx="${x(p.i).toFixed(1)}" cy="${mid}" r="${(r * 0.8).toFixed(1)}" fill="none" stroke="var(--text-3)" stroke-width="1.2"/>`
        : `<circle cx="${x(p.i).toFixed(1)}" cy="${(mid + Math.max(-1, Math.min(1, p.dtMs / win)) * (mid - 7)).toFixed(1)}" r="${r.toFixed(1)}" fill="${col[p.res] || '#fb8c00'}"/>`).join('');
      const say = st.hit < 2 ? 'Keep going — you\'ll find the beat! 🎵'
        : Math.abs(st.biasMs) <= 40 && st.evennessMs <= 60 ? 'Right on the beat! 🎯'
        : st.biasMs < -40 ? 'A little quick — wait for the beat 🐢'
        : st.biasMs > 40 ? 'A little late — get ready early 🐇'
        : 'Nice — now make it extra steady 🐘';
      const nums = level.id === 'grow' ? `<br><small style="color:var(--text-2)">avg ${st.meanAbsMs} ms · ${st.biasMs < 0 ? 'rushing' : 'dragging'} ${Math.abs(st.biasMs)} ms · spread ${st.evennessMs} ms</small>` : '';
      return `<div class="sg-strip"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-label="timing">
          <text x="2" y="10" font-size="8" fill="var(--text-2)">early</text><text x="2" y="${H - 3}" font-size="8" fill="var(--text-2)">late</text>
          <line x1="8" y1="${mid}" x2="${W - 8}" y2="${mid}" stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="4 3"/>${dots}</svg>
        <div class="msg" style="font-size:.9rem">${say}${nums}</div></div>`;
    }

    // ── Finish + reward ─────────────────────────────────────────────────
    function finish(){
      if(!take) return;
      const level = d.getLevel();
      let stars = 3;
      if(level.id !== 'sprout'){
        if(mode === 'timed'){
          const pts = notes.reduce((s, n, i) => s + ({ tight:1, loose:.8, ok:.5 }[judged.get(i)] || 0), 0);
          const pct = notes.length ? pts / notes.length : 0;
          stars = pct >= .9 ? 3 : pct >= .65 ? 2 : 1;
        } else stars = wrong <= 1 ? 3 : wrong <= 4 ? 2 : 1;
      }
      const wasTimed = mode === 'timed';
      const onBeat = notes.reduce((c, _, i) => c + (/tight|loose|ok/.test(judged.get(i) || '') ? 1 : 0), 0);
      const perNote = notes.map((n, i) => { const h = hits.get(i); return { i, m: n.m, res: judged.get(i) || null, dtMs: h ? h.dtMs : null, vel: h ? h.vel : null }; });
      const stats = wasTimed ? MC.timingStats(perNote) : null;
      const result = { kind: 'song', songId: take.id, title: take.title, mode, level: level.id, stars,
                       durMs: Math.round(performance.now() - runStart), wrong,
                       section: partOnly && take.section ? { ...take.section } : null,
                       notes: wasTimed ? perNote : [], stats };
      if(MC.log) MC.log.add(result).catch(() => {});
      stopAll(); setBtns();
      const n = addSticker(take.id);
      if(onDone){ const f = onDone; onDone = null; f(result); return; }   // a lesson path shows its own Next ▶
      const av = d.avatar && d.avatar();
      const ov = document.createElement('div'); ov.className = 'sg-done';
      ov.innerHTML = `<div class="emo">🦀</div>
        <div class="stars">${'⭐'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
        <div class="msg">You played ${esc(take.title)}!${wasTimed ? `<br><small style="color:#9fe8b0">🎯 ${onBeat} of ${notes.length} notes on the beat</small>` : ''}${n > 1 ? `<br><small style="color:#ffd54f">${n} times now 🏅</small>` : ''}</div>
        ${wasTimed ? timingStrip(perNote, stats, level) : ''}
        <div class="sg-ctrl"><button class="sg-btn go" data-a="again">↺ Again</button>
        <button class="sg-btn" data-a="shelf">🎵 Songs</button></div>`;
      // stored data goes in as a property, never as markup
      if(av && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(av)){
        const img = document.createElement('img'); img.alt = ''; img.src = av;
        ov.querySelector('.emo').replaceWith(img);
      }
      document.body.appendChild(ov);
      const conf = ['🎉','⭐','🎵','🌈','✨','🎈'];
      for(let i = 0; i < 26; i++){
        const c = document.createElement('span'); c.className = 'sg-conf';
        c.textContent = conf[i % conf.length];
        c.style.left = Math.random() * 100 + 'vw';
        c.style.animationDuration = (1.6 + Math.random() * 1.6) + 's';
        c.style.animationDelay = (Math.random() * .6) + 's';
        document.body.appendChild(c); setTimeout(() => c.remove(), 4000);
      }
      ov.addEventListener('click', e => {
        const a = e.target.dataset.a; if(!a) return;
        ov.remove();
        if(a === 'again') startMode(mode); else renderShelf();
      });
    }

    // ── Drawing ─────────────────────────────────────────────────────────
    function ppb(){ const w = canvas ? canvas.clientWidth : 360; return Math.max(46, Math.min(96, w / 7)); }
    function camLead(){ return (canvas ? canvas.clientWidth : 360) * 0.3; }
    function xOf(beat){ return 70 + beat * ppb(); }
    function animateTo(){
      if(timed || demo) return;                  // the clock drives the camera
      const want = xOf(notes[Math.min(idx, notes.length - 1)] ? notes[Math.min(idx, notes.length - 1)].t : 0) - camLead();
      cancelAnimationFrame(raf);
      draw();                                     // immediate frame even if rAF is throttled
      const step = () => {
        camX += (want - camX) * 0.18;
        draw();
        if(Math.abs(want - camX) > 0.5) raf = requestAnimationFrame(step); else { camX = want; draw(); }
      };
      raf = requestAnimationFrame(step);
    }

    function draw(beat){
      if(!canvas || !ctx2) return;
      const W = canvas.clientWidth, H = parseFloat(canvas.style.height) || 160, g = ctx2;
      g.clearRect(0, 0, W, H);
      const level = d.getLevel();
      const v = viewOf();
      if(v === 'fall'){ drawFall(g, W, H, beat); return; }
      if(v === 'lane') drawLane(g, W, H, beat); else drawStaff(g, W, H, level, beat);
      const chords = chordsFor(together ? dadChords : (take && take.parts && take.parts.chords));
      if(chords && chords.length){
        g.font = 'bold 12px sans-serif'; g.textAlign = 'left';
        chords.forEach(c => {
          const x = xOf(c.t) - camX; if(x < 44 || x > W) return;
          const now = together && c === dadAt;
          g.fillStyle = now ? pal().now : pal().chord;
          g.fillText((now ? '👨 ' : '') + c.label, x, 13);
        });
      }
    }

    function shapePath(g, shape, x, y, r){
      g.beginPath();
      if(shape === 'circle') g.arc(x, y, r, 0, Math.PI * 2);
      else if(shape === 'square'){ const s = r * 0.9; g.roundRect ? g.roundRect(x - s, y - s, s * 2, s * 2, 4) : g.rect(x - s, y - s, s * 2, s * 2); }
      else { g.moveTo(x, y - r * 1.1); g.lineTo(x + r * 1.05, y + r * 0.8); g.lineTo(x - r * 1.05, y + r * 0.8); g.closePath(); }
    }

    // Sprout: big colour shapes on a contour lane — higher notes sit higher.
    function drawLane(g, W, H, beat){
      const hitX = camLead(), P = ppb(), mid = H / 2;
      g.strokeStyle = pal().grid; g.setLineDash([4, 6]); g.lineWidth = 2;
      g.beginPath(); g.moveTo(hitX, 8); g.lineTo(hitX, H - 8); g.stroke(); g.setLineDash([]);
      const ms = notes.map(n => n.m), lo = Math.min(...ms), hi = Math.max(...ms);
      const span = Math.min(34, H / 2 - 26);
      const yOf = m => hi === lo ? mid : mid + span - (m - lo) / (hi - lo) * span * 2;
      const pulse = 1 + 0.08 * Math.sin(performance.now() / 160);
      notes.forEach((n, i) => {
        const x = xOf(n.t) - camX; if(x < -60 || x > W + 60) return;
        // Play along: done = judged (✓ on a hit; a miss just fades — no red ✗
        // for a pre-schooler). Listen/step: done = already played.
        const verdict = timed ? judged.get(i) : null;
        const done = timed ? judged.has(i) : demo ? i < idx : i < idx;
        const hit = done && verdict !== 'miss', cur = i === idx;
        const y = yOf(n.m), col = MC.colorOf(n.m);
        g.globalAlpha = done ? 0.22 : 0.35;
        g.fillStyle = col;
        g.beginPath(); (g.roundRect ? g.roundRect(x, y - 7, Math.max(0, n.d * P - 22), 14, 7) : g.rect(x, y - 7, Math.max(0, n.d * P - 22), 14)); g.fill();
        g.globalAlpha = done ? 0.25 : 1;
        const r = (cur ? 25 * pulse : 19) * Math.min(1, H / 140);
        if(cur){ g.shadowColor = col; g.shadowBlur = 24; }
        shapePath(g, MC.shapeOf(n.m), x, y, r); g.fill();
        g.shadowBlur = 0;
        if(done && hit){ g.globalAlpha = .8; g.fillStyle = '#fff'; g.font = 'bold 16px sans-serif'; g.textAlign = 'center'; g.fillText('✓', x, y + 6); }
      });
      g.globalAlpha = 1;
      if(sing && sungM != null && notes[idx]){
        const t = notes[idx].m, diff = ((sungM - t) % 12 + 18) % 12 - 6;
        const close = Math.abs(diff) <= 1, vy = yOf(t) - diff * 6;
        g.fillStyle = close ? '#2FAE5A' : pal().text;
        g.shadowColor = g.fillStyle; g.shadowBlur = 14;
        g.beginPath(); g.arc(hitX - 34, vy, 7 + Math.min(6, hold / 40), 0, Math.PI * 2); g.fill();
        g.shadowBlur = 0;
        g.font = '15px sans-serif'; g.textAlign = 'center'; g.fillText('🎤', hitX - 34, vy - 14);
      }
    }
    // Falling notes: each note drops down its key's column onto a fixed hit
    // line just above the keyboard. Columns come from the real key geometry
    // (d.keyRects), so the note, the key, its colour and its octave agree
    // whatever the range, zoom or scroll. Same clock as the rhythm lane:
    // Listen / Play along pass the beat; Step by step holds the current note
    // on the line (the camera's beat) until she plays it.
    let lastOk = null;
    function pixelSpark(g, x, y, size){
      const p = Math.max(1, Math.round(size / 5));
      x = Math.round(x) - p / 2; y = Math.round(y) - p / 2;
      g.fillRect(x - 2*p, y, 5*p, p);
      g.fillRect(x, y - 2*p, p, 5*p);
      g.fillRect(x - p, y - p, 3*p, 3*p);
    }

    function perfectBurst(g, x, y, age){
      const motion = !reducedMotion?.matches;
      const t = motion ? age / 620 : 0;
      const spread = 12 + 24*t;
      g.globalAlpha = motion ? Math.min(1, (1 - t) * 2.5) : 1;
      g.fillStyle = pal().gold;
      pixelSpark(g, x, y - 12 - 34*t, 18 + 10*t);
      pixelSpark(g, x - spread, y - 5 - 25*t, 10);
      pixelSpark(g, x + spread, y - 5 - 25*t, 10);
      g.fillStyle = pal().text;
      pixelSpark(g, x, y - 12 - 34*t, 6);
      g.globalAlpha = 1;
    }

    function fallBeat(beat){ return beat != null ? beat : (camX + camLead() - 70) / ppb(); }
    function pixelTile(g, x, top, w, h){
      const left = x - w / 2, right = x + w / 2, bottom = top + h, cut = 4;
      g.moveTo(left + cut, top);
      g.lineTo(right - cut, top);
      g.lineTo(right, top + cut);
      g.lineTo(right, bottom - cut);
      g.lineTo(right - cut, bottom);
      g.lineTo(left + cut, bottom);
      g.lineTo(left, bottom - cut);
      g.lineTo(left, top + cut);
      g.closePath();
    }

    function drawFall(g, W, H, beat){
      const arcade = plain();
      const hitY = H - Math.min(72, Math.max(34, Math.round(H * .22)));
      const P = Math.max(56, Math.min(120, H / 4.2)), b = fallBeat(beat);
      // key columns, cached by the app (no per-frame layout reads)
      const geo = d.keyRects ? d.keyRects(canvas) : null;
      const col = geo ? geo.map : new Map(), lo = geo ? geo.lo : 0;
      // lane guides at the white-key edges
      g.strokeStyle = pal().grid; g.lineWidth = 1; g.globalAlpha = .55;
      if(geo) geo.edges.forEach(e => { const x = Math.round(e) + .5; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, arcade ? H : hitY); g.stroke(); });
      g.globalAlpha = 1;
      const pulseK = 1 + 0.06 * Math.sin(performance.now() / 160);
      const labels = d.getLabels ? d.getLabels() : d.getLevel().labels;
      const waiting = mode === 'wait' && !demo;
      notes.forEach((n, i) => {
        if(waiting && i > idx + 1) return;
        const bottom = hitY - (n.t - b) * P, hgt = Math.max(26, n.d * P - 6), top = bottom - hgt;
        if(bottom < -10 || top > H) return;
        const verdict = timed ? judged.get(i) : null;
        const done = timed ? judged.has(i) : i < idx;
        const cur = i === idx && !done;
        const c = col.get(n.m), off = !c;
        // a note whose key is scrolled away: a small pill at that edge
        const x = off ? (n.m < lo ? 22 : W - 22) : c.x;
        const w = off ? 34 : Math.max(26, Math.min(c.w - 6, 96)) * (cur ? pulseK : 1);
        const fill = MC.colorOf(n.m);
        g.globalAlpha = done ? (verdict === 'miss' ? .18 : .3) : waiting && !cur ? .48 : 1;
        if(cur && !arcade){ g.shadowColor = fill; g.shadowBlur = 22; }
        g.fillStyle = fill; g.beginPath();
        if(arcade) pixelTile(g, x, top, w, hgt);
        else if(g.roundRect) g.roundRect(x - w / 2, top, w, hgt, 9);
        else g.rect(x - w / 2, top, w, hgt);
        g.fill();
        g.shadowBlur = 0;
        g.lineWidth = cur ? (arcade ? 2 : 4) : 2.5;
        g.strokeStyle = cur ? '#ffffff' : 'rgba(20,18,30,.85)'; g.stroke();
        if(cur && !arcade){ g.lineWidth = 2; g.strokeStyle = 'rgba(20,18,30,.9)'; g.beginPath();
          g.roundRect ? g.roundRect(x - w / 2 - 4, top - 4, w + 8, hgt + 8, 12) : g.rect(x - w / 2 - 4, top - 4, w + 8, hgt + 8); g.stroke(); }
        // octave shape + name, never colour alone
        if(!off && hgt >= 26){
          const dark = [0, 7, 9, 11, 10, 8].includes(MC.pc(n.m));
          g.fillStyle = dark ? '#ffffff' : '#14121e';
          const showName = labels !== 'none' && (arcade || hgt >= 44);
          shapePath(g, MC.shapeOf(n.m), x, bottom - (arcade ? 7 : 13), arcade ? 4 : 6); g.fill();
          if(showName){
            g.font = arcade ? 'bold 16px Pixelify, monospace' : 'bold 14px sans-serif';
            g.textAlign = 'center';
            g.fillText(MC.label(n.m, labels === 'letter' ? 'letter' : 'solfege'), x,
              arcade ? top + (hgt + 4) / 2 : bottom - 26, w - 4);
          }
        }
        if(off){ g.fillStyle = '#14121e'; g.font = 'bold 16px sans-serif'; g.textAlign = 'center'; g.fillText(n.m < lo ? '◀' : '▶', x, top + hgt / 2 + 6); }
        g.globalAlpha = 1;
      });
      // the hit line
      g.strokeStyle = pal().now; g.lineWidth = arcade ? 3 : 5; g.shadowColor = pal().now; g.shadowBlur = arcade ? 4 : 12;
      g.beginPath(); g.moveTo(4, hitY); g.lineTo(W - 4, hitY); g.stroke(); g.shadowBlur = 0;
      // gentle confirmation at the key she just got right
      if(lastOk){
        const c = col.get(lastOk.m), age = performance.now() - lastOk.at;
        if(c && lastOk.star && age < 620){
          perfectBurst(g, Math.min(W - 28, Math.max(28, c.x)), hitY, age);
        } else if(c && !lastOk.star && age < 450){
          g.globalAlpha = 1 - age / 450;
          g.fillStyle = pal().now; g.beginPath(); g.arc(c.x, hitY, 16, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
        }
      }
      // the target's key is scrolled away: say which way (the cue row names the note)
      if(mode === 'wait' && !demo && notes[idx] && !col.get(notes[idx].m)){
        const m = notes[idx].m; g.fillStyle = pal().text; g.font = 'bold 14px sans-serif';
        g.textAlign = m < lo ? 'left' : 'right'; g.fillText(m < lo ? '◀ slide the keys' : 'slide the keys ▶', m < lo ? 12 : W - 12, 24);
      }
    }

    // Keep the Sprout lane's current-note pulse breathing (cheap redraw).
    let pulseT = 0;
    function pulse(on){
      clearInterval(pulseT); pulseT = 0;
      if(on && viewOf() !== 'score') pulseT = setInterval(() => { if(take && !timed && !demo) draw(); }, 70);
    }

    // Bloom / Grow: treble staff, colour noteheads fading by level.
    function drawStaff(g, W, H, level, beat){
      const LS = 12, base = Math.round(H * 0.6) + 2, P = ppb(), amt = level.colorAmt;
      const yOf = step => base - step * LS / 2;
      const flats = FLAT_KEYS.has(take && take.key);
      const labels = d.getLabels ? d.getLabels() : level.labels;
      // bar lines
      const bpb = take && take.timeSig ? take.timeSig[0] * 4 / take.timeSig[1] : 4;
      const len = MC.takeLength({ notes });
      g.strokeStyle = pal().staff; g.lineWidth = 1.4;
      for(let b = bpb; b < len + 0.01; b += bpb){
        const x = xOf(b) - camX - P * 0.32; if(x < 40 || x > W) continue;
        g.beginPath(); g.moveTo(x, yOf(8)); g.lineTo(x, yOf(0)); g.stroke();
      }
      // current-note glow column
      const cur = notes[idx];
      if(cur && (mode === 'wait' || demo)){
        const x = xOf(cur.t) - camX;
        g.fillStyle = mix(MC.colorOf(cur.m), pal().stage, 0.28);
        g.beginPath(); (g.roundRect ? g.roundRect(x - 20, 10, 40, H - 20, 10) : g.rect(x - 20, 10, 40, H - 20)); g.fill();
      }
      if(mode === 'timed' && timed){
        const x = xOf(beat) - camX;
        g.strokeStyle = pal().gold; g.lineWidth = 2;
        g.beginPath(); g.moveTo(x, 12); g.lineTo(x, H - 12); g.stroke();
      }
      notes.forEach((n, i) => {
        const x = xOf(n.t) - camX; if(x < 40 || x > W + 30) return;
        const [letter, acc] = (flats ? FLAT_SPELL : SHARP_SPELL)[MC.pc(n.m)];
        const oct = MC.octaveOf(n.m) + (flats && acc === '♭' && letter === 'C' ? 1 : 0);
        const step = (oct - 4) * 7 + DIATONIC[letter] - 2, y = yOf(step);
        const done = i < idx || judged.has(i);
        const verdict = judged.get(i);
        let col = mix(MC.colorOf(n.m), pal().fade, amt);
        g.globalAlpha = done && mode === 'wait' ? 0.45 : 1;
        // ledger lines
        g.strokeStyle = pal().line2; g.lineWidth = 1.4;
        for(let s = -2; s >= step; s -= 2){ g.beginPath(); g.moveTo(x - 12, yOf(s)); g.lineTo(x + 12, yOf(s)); g.stroke(); }
        for(let s = 10; s <= step; s += 2){ g.beginPath(); g.moveTo(x - 12, yOf(s)); g.lineTo(x + 12, yOf(s)); g.stroke(); }
        // head
        const hollow = n.d >= 2;
        g.save(); g.translate(x, y); g.rotate(-0.33);
        g.beginPath(); g.ellipse(0, 0, 7.6, 5.4, 0, 0, Math.PI * 2);
        if(hollow){ g.strokeStyle = col; g.lineWidth = 2.4; g.stroke(); }
        else { g.fillStyle = col; g.fill(); }
        g.restore();
        // stem + flags
        if(n.d < 4){
          const up = step < 4, sx = up ? x + 6.8 : x - 6.8, sy2 = up ? y - 32 : y + 32;
          g.strokeStyle = col; g.lineWidth = 1.8;
          g.beginPath(); g.moveTo(sx, y); g.lineTo(sx, sy2); g.stroke();
          const flags = n.d <= 0.25 ? 2 : n.d <= 0.5 ? 1 : 0;
          for(let f = 0; f < flags; f++){
            const fy = sy2 + (up ? f * 7 : -f * 7);
            g.beginPath(); g.moveTo(sx, fy); g.quadraticCurveTo(sx + 10, fy + (up ? 8 : -8), sx + 8, fy + (up ? 16 : -16)); g.stroke();
          }
        }
        if([0.75, 1.5, 3].includes(n.d)){ g.fillStyle = col; g.beginPath(); g.arc(x + 12, y - 2, 1.8, 0, Math.PI * 2); g.fill(); }
        if(acc){ g.fillStyle = col; g.font = '16px serif'; g.textAlign = 'center'; g.fillText(acc, x - 15, y + 5); }
        // label under the staff
        if(labels === 'solfege' || labels === 'letter' || labels === 'color'){
          const txt = labels === 'letter' ? letter + (acc || '') : labels === 'solfege' ? MC.label(n.m, 'solfege') : '';
          if(labels === 'color'){ g.fillStyle = MC.colorOf(n.m); shapePath(g, MC.shapeOf(n.m), x, H - 18, 6); g.fill(); }
          else { g.fillStyle = mix(MC.colorOf(n.m), pal().text2, Math.max(amt, .5)); g.font = 'bold 11px sans-serif'; g.textAlign = 'center'; g.fillText(txt, x, H - 12); }
        }
        if(verdict && mode === 'timed'){
          g.fillStyle = { tight:'#22c55e', loose:pal().gold, ok:pal().gold, miss:'#ef4444' }[verdict];
          g.beginPath(); g.arc(x, yOf(-5), 4, 0, Math.PI * 2); g.fill();
        }
        g.globalAlpha = 1;
      });
      // staff lines + clef on top, clef panel masks notes scrolling under it
      g.fillStyle = pal().stage; g.fillRect(0, 0, 42, H);
      g.strokeStyle = pal().line; g.lineWidth = 1.3;
      for(let s = 0; s <= 8; s += 2){ g.beginPath(); g.moveTo(4, yOf(s)); g.lineTo(W - 4, yOf(s)); g.stroke(); }
      g.fillStyle = pal().clef; g.font = '58px "Times New Roman",serif'; g.textAlign = 'left';
      g.fillText('𝄞', 2, base + 9);
    }

    window.addEventListener('resize', () => { if(take) sizeCanvas(); });

    return {
      show(){ host.style.display = 'flex'; if(d.busy && d.busy()) return; if(!take) renderShelf(); else { sizeCanvas(); pulse(true); setBtns(); progress(); target(); } },
      hide(){
        closePianoTurn();
        stopAll(); pulse(false); stopSing(); host.style.display = 'none';
        if(d.kbSettings) d.kbSettings(null);
        if(take && notes !== phrase){ useArr(false); idx = 0; judged.clear(); hits.clear(); }   // back to the phrase for Step by step
        if(window.Studio) Studio.pause();
        if(mode === 'timed'){ mode = 'wait'; idx = 0; judged.clear(); }   // timed can't resume mid-song
      },
      refresh(){ if(d.busy && d.busy()) return; if(take) open(take); else renderShelf(); },
      appearance(){
        if(d.busy && d.busy()) return;
        if(!take){ renderShelf(); return; }
        if(!host.classList.contains('sg-open')) return;
          sizeCanvas(); setBtns();
      },
      redraw(){ if(take && canvas){ setBtns(); draw(); } },
      updatePianoInput: drawPianoInput,
      retarget(){ if(pianoTurn){ drawPianoTurn(); return; } if(take && canvas && !demo){ target(); draw(); } },
      get view(){ return viewOf(); },
      get running(){ return !!(timed || demo); },
      shelf(){ take = null; renderShelf(); },
      // a lesson step: open the song in a mode; onDone(result) replaces the
      // sticker screen. Play along waits for her recording to load first.
      play(t, o){
        o = o || {};
        open(t); onDone = o.onDone || null;
        // her recording loads asynchronously, and Safari won't start it outside a tap: with a
        // recording, Play along waits for her tap (the button pulses); without one it starts now
        if(o.mode === 'timed'){ const me = take; mediaReady.then(() => {
          if(take !== me) return;
          const b = media && host.querySelector('#sgTimed');
          if(b){ b.classList.add('sg-nudge'); b.focus(); b.addEventListener('click', () => b.classList.remove('sg-nudge'), { once: true }); }
          else startMode('timed');
        }); }
      },
      // drop the open song without drawing the shelf (the path draws next)
      release(){ closePianoTurn(); stopAll(); pulse(false); stopSing(); dropMedia(); take = null; onDone = null; d.onClose && d.onClose(); },
      sticker: addSticker,
      onKey, onKeyUp,
      setTestShelf: ids => { testShelf = ids && ids.length ? ids : null; },
      get pianoMicActive(){ return !!pianoTurn && pianoTurn.source !== 'keys'; },
      get open(){ return !!take; },
      get media(){ return media; },
      get together(){ return together; },                 // the original recording (tests, Studio)
      openTake: open,
      // test hook: the running Play-along clock
      get _run(){ return timed ? { t0: timed.t0, bpm: timed.bpm, notes, latency: latencySec(), ac: d.audio() } : null; },
    };
  }

  window.Songs = { create, fitToRange, arrangeFor, exerciseTakes };
})();
