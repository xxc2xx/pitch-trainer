# Musicland piano practice integration

Start from the Codex frontend branch. Run the static app and open **Musicland → Songs → Twinkle Twinkle → Grown-ups → Play on my piano**. The first four notes form the preview phrase. The app uses the original MIDI pitches of those notes and an existing practice section when one is set. It prompts for a different phrase or level if the notes fall outside the selected level.

## Next Claude task

Connect a real acoustic-piano adapter to the `Songs.create` options in `index.html`:

```js
startPianoInput({ onNote, onSilence }) // returns Promise<{ stop() }>
```

Emit `onNote({ midi, onsetMs })` once per confidently identified attack. Supply the exact integer MIDI pitch with octave and a monotonic attack timestamp in the `performance.now()` timebase. Emit `onSilence()` when input becomes quiet or uncertain. Release microphone tracks and detector work in `stop()`, including after a late permission result. Reject the promise on startup failure and clean up any partially opened input.

The existing UI exposes **Start piano microphone** once the adapter is provided. The current matcher uses `midi` only. Timed grading needs a separately verified clock and input-latency calibration. Start with single-note practice and keep the existing `Hear.pitchStream` and singing tolerance for their current callers. The piano mode stops the microphone session before the guide phrase and asks the adult to re-arm it in Grown-ups when playback ends. This keeps laptop guide audio out of the first acoustic practice pass.

Nueava Listen supplies the song chart through `song.json`. Keep its original recording timestamps and use that existing import path. Use a checked chart to calibrate the real piano before testing a new transcription. Production download, recording sync, full-song replay, advanced timing and progress handling belong to Claude's application-logic pass.

## Acceptance

- On the actual piano, confirm middle Do advances and high Do gives a retry. Hold the first Do through the next target, then strike it again. Expect one advance per attack.
- Check a wrong note, silence, background speech, guide playback and a denied microphone permission. The target should wait for a reliable attack. Verify exiting and navigating away both release the microphone.
- Compare the same Musicland Songs state at phone, tablet and laptop sizes. Verify the existing Songs views, Zoom, MIDI, and Replay. Run the repo checks and review the integrated diff before staging.
