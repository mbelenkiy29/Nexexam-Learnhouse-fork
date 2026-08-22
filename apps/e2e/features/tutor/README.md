# Tutor e2e

Zoom-style live AI tutor meetings: lobby → join → mute/video/gallery/chat/leave.

Recording is not allowed. The `chromium-tutor` Playwright project sets
`video: 'off'`, grants fake camera/mic devices, and the specs assert there is
no Record control and that `MediaRecorder` is never constructed.

## Run

Nightly still pulls the published self-host image, which may not include the
Tutor button yet. Specs skip in that case. Point at a branch-built instance to
exercise the meeting UI:

```bash
# From the repo root, in one terminal:
learnhouse dev

# Then:
cd apps/e2e
E2E_BASE_URL=http://localhost:3000 bunx playwright test --project=chromium-tutor
```

| Spec | What it proves |
| --- | --- |
| `01-join-and-controls` | Lobby preview, mute badge, Join, speaker/gallery, Leave |
| `02-chat-and-leave` | In-meeting chat (LLM/TTS mocked) then Leave |
| `03-no-recording` | No Record UI, no MediaRecorder, Playwright video off |
