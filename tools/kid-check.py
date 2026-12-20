#!/usr/bin/env python3
"""Her page, checked the way she uses it — fails loudly on a behaviour regression.

  python3 tools/kid-check.py [--url URL] [--out DIR] [--compare DIR] [--offline] [--engines chrome,webkit]

Serves this checkout on 127.0.0.1 (or tests --url, e.g. https://piano.nueava.com)
with the built-in Do Re Do song, in Chrome and WebKit (Safari's engine):
  1. home and song page load with no page errors and no failed same-origin files
  2. beat lights move while she hasn't started (song is alive on open)
  3. the grand-piano samples (fetched from her first touch, the song card) are
     ready before her first key, and that key uses no stand-in synth voice (skipped with --offline)
  4. Play: the count-in shows numbers then Go! and the sheet moves
  5. right notes leave a mark on the sheet; a wrong key says higher/lower and
     leaves a red mark; the finished screen keeps the marks and shows stars
  6. at 1024x768, 768x1024, 430x932 and 390x844: no page scroll, screenshots
     written to --out; with --compare (an earlier --out) each screenshot's
     changed-pixel share is printed so layout drift is seen, not guessed
Needs: pip install playwright pillow; playwright install webkit; Google Chrome.
Exit 1 on any failed check.
"""
import argparse, asyncio, functools, http.server, os, socketserver, sys, threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SIZES = (('ipad-land', 1024, 768), ('ipad-port', 768, 1024), ('iphone-430', 430, 932), ('iphone-390', 390, 844))

# Count stand-in synth voices: the fallback piano is built from oscillators;
# metronome clicks are oscillators too, at 900/1200 Hz, and are left out.
COUNT_OSC = """window.__synth = 0;
const P = (window.AudioContext || window.webkitAudioContext).prototype, make = P.createOscillator;
P.createOscillator = function(){ const o = make.call(this), start = o.start.bind(o);
  o.start = function(t){ const f = Math.round(o.frequency.value); if(f !== 900 && f !== 1200) window.__synth++; return start(t); };
  return o; };"""

def press(offset=0):
    return """(() => { const t = document.querySelector('#pianoHost .target'); if(!t) return false;
      const k = document.querySelector('#pianoHost .pv2-k[data-m="' + (+t.dataset.m + %d) + '"]') || t;
      const r = k.getBoundingClientRect(), o = { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height * .85, pointerId: 1, isPrimary: true };
      k.dispatchEvent(new PointerEvent('pointerdown', o)); setTimeout(() => k.dispatchEvent(new PointerEvent('pointerup', o)), 150); return true; })()""" % offset


class Run:
    def __init__(self): self.fails = []
    def check(self, ok, what):
        print(('  ok    ' if ok else '  FAIL  ') + what)
        if not ok: self.fails.append(what)


async def one(run, pw, engine, url, size, out, offline):
    name, w, h = size
    tag = f'{engine} {name}'
    b = await (pw.chromium.launch(channel='chrome', args=['--autoplay-policy=no-user-gesture-required'])
               if engine == 'chrome' else pw.webkit.launch())
    c = await b.new_context(viewport={'width': w, 'height': h})
    pg = await c.new_page(); errs = []
    origin = url.split('/?')[0].rstrip('/')
    pg.on('pageerror', lambda e: errs.append('page error: ' + str(e)[:160]))
    pg.on('response', lambda r: r.status >= 400 and r.url.startswith(origin) and errs.append(f'{r.status} {r.url}'))
    await pg.add_init_script(COUNT_OSC)
    try:
        await pg.goto(url, wait_until='load')
        await pg.wait_for_selector('.sg-week', timeout=15000)
        if out: await pg.screenshot(path=os.path.join(out, f'{engine}-{name}-1-home.png'))
        await pg.click('.sg-week'); await pg.wait_for_selector('.sg-kidbeat i', timeout=10000)
        if not offline:
            ready = False
            for _ in range(60):
                if await pg.evaluate('!!(window.Sound && Sound.sampled)'): ready = True; break
                await pg.wait_for_timeout(250)
            run.check(ready, f'{tag}: grand piano ready before her first key (after the home tap)')
        lit = set()
        for _ in range(10):
            lit.add(await pg.evaluate("[...document.querySelectorAll('.sg-kidbeat i')].findIndex(i => i.hasAttribute('data-on') || i.hasAttribute('data-idle'))"))
            await pg.wait_for_timeout(150)
        run.check(len(lit) > 1, f'{tag}: beat lights move before Play')
        if out: await pg.screenshot(path=os.path.join(out, f'{engine}-{name}-2-idle.png'))
        scroll = await pg.evaluate('document.documentElement.scrollWidth > innerWidth + 1 || document.documentElement.scrollHeight > innerHeight + 1')
        run.check(not scroll, f'{tag}: song page fits without page scroll')
        if not offline:
            await pg.evaluate('window.__synth = 0')
            k = pg.locator('#pianoHost .pv2-k[data-m="64"]').first; bb = await k.bounding_box()
            await pg.mouse.click(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] * .85); await pg.wait_for_timeout(250)
            run.check(await pg.evaluate('window.__synth') == 0, f'{tag}: first tap plays the sampled piano, not the stand-in synth')
        roll = "document.querySelector('.sg-kidsheet svg')?.style.transform || ''"
        await pg.click('[data-piano-action="play"]', force=True)
        counts, rolls = set(), set()
        for _ in range(60):
            counts.add((await pg.evaluate("document.querySelector('.sg-kidbeat .n')?.textContent || ''")).strip())
            rolls.add(await pg.evaluate(roll))
            if 'Go!' in counts: break
            await pg.wait_for_timeout(100)
        run.check(any(x.isdigit() for x in counts) and 'Go!' in counts, f'{tag}: first Play counts in and says Go!')
        run.check(len(rolls) > 2, f'{tag}: sheet rolls during the count-in')
        if out: await pg.screenshot(path=os.path.join(out, f'{engine}-{name}-3-go.png'))
        await pg.evaluate(press()); await pg.wait_for_timeout(500)
        await pg.evaluate(press(2)); await pg.wait_for_timeout(350)
        msg = await pg.evaluate("document.querySelector('.sg-kidside, .sg-piano-message')?.closest('section, div')?.innerText || document.body.innerText")
        run.check('Play lower' in msg or 'Play higher' in msg, f'{tag}: wrong key says Play higher / lower')
        marks = "[...document.querySelectorAll('.sg-kidsheet .sg-sheet-mark')].map(m => m.dataset.match)"
        during = await pg.evaluate(marks)
        run.check(len(during) >= 2 and any(m in ('higher', 'lower', 'wrong', 'miss') for m in during),
                  f'{tag}: notes carry marks while playing, the wrong one marked ({during})')
        if out: await pg.screenshot(path=os.path.join(out, f'{engine}-{name}-4-play.png'))
        for _ in range(6):
            if not await pg.evaluate(press()): break
            await pg.wait_for_timeout(500)
        await pg.wait_for_selector('[data-piano-action="again"]', timeout=10000)
        await pg.wait_for_timeout(400)
        after = await pg.evaluate(marks)
        stars = await pg.locator('.sg-kidstars *, [class*=star]').count()
        run.check(len(after) >= 3, f'{tag}: finished screen keeps a mark on every note ({after})')
        run.check(stars > 0, f'{tag}: finished screen shows stars')
        if out: await pg.screenshot(path=os.path.join(out, f'{engine}-{name}-5-done.png'))
    except Exception as e:
        run.check(False, f'{tag}: flow broke: {str(e).splitlines()[0][:200]}')
    run.check(not errs, f'{tag}: no page errors or missing files {errs[:3] if errs else ""}')
    await b.close()


def compare(out, prev):
    from PIL import Image, ImageChops
    print('\nScreens vs', prev)
    for f in sorted(os.listdir(out)):
        p = os.path.join(prev, f)
        if not f.endswith('.png') or not os.path.exists(p): continue
        a, b = Image.open(os.path.join(out, f)).convert('L'), Image.open(p).convert('L')
        if a.size != b.size: print(f'  {f}: size {b.size} → {a.size}'); continue
        d = ImageChops.difference(a, b).point(lambda v: 255 if v > 24 else 0)
        share = sum(d.histogram()[255:]) / (a.size[0] * a.size[1])
        print(f'  {f}: {share:.1%} changed')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url'); ap.add_argument('--out'); ap.add_argument('--compare')
    ap.add_argument('--offline', action='store_true', help='skip the sampled-piano checks (no internet)')
    ap.add_argument('--engines', default='chrome,webkit')
    a = ap.parse_args()
    url = a.url
    if not url:
        class Quiet(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *x): pass
        handler = functools.partial(Quiet, directory=ROOT)
        srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), handler); srv.daemon_threads = True
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{srv.server_address[1]}/'
    url += ('&' if '?' in url else '?') + 'env=test'
    if a.out: os.makedirs(a.out, exist_ok=True)
    from playwright.async_api import async_playwright
    run = Run()

    async def go():
        async with async_playwright() as pw:
            for engine in a.engines.split(','):
                for size in SIZES:
                    print(f'{engine} {size[0]}')
                    await one(run, pw, engine, url, size, a.out, a.offline)
    asyncio.run(go())
    if a.out and a.compare: compare(a.out, a.compare)
    print(f'\nKID CHECK {"PASS" if not run.fails else "FAIL"} ({len(run.fails)} failed)')
    sys.exit(1 if run.fails else 0)


if __name__ == '__main__':
    main()
