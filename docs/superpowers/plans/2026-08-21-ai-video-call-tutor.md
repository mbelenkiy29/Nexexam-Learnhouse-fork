# AI Video-Call Tutor Implementation Plan

> **For agentic workers:** Implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give students a 1:1 video-call-style session with an AI tutor, grounded in the current activity, with optional voice (browser speech-to-text + Gemini TTS) and a webcam tile.

**Architecture:** Reuse the existing activity AI chat stream (SSE) with a spoken-tutor system prompt. Add a new ephemeral TTS endpoint that returns WAV bytes without creating an editor audio block. The web UI is a fullscreen call overlay launched from the activity page.

**Tech Stack:** FastAPI, existing Gemini TTS (`generate_speech`), Next.js/React, Web Speech API, `getUserMedia`, existing AI credit metering.

## Global Constraints

- Do not add WebRTC, LiveKit, Zoom, or any SFU. There is no human teacher in the room.
- Reuse activity-chat authorization (`org member` + MFA + course `READ`) so students can join.
- Do not change Ask AI behavior: `mode` defaults to `"chat"`.
- Ephemeral tutor TTS must not create course audio blocks (unlike `/ai/audio/generate`).
- Tutor TTS costs 1 AI credit per spoken reply; chat turns still cost 1 credit each.
- If Gemini TTS is unconfigured, the call still works as captions-only.
- Preserve the exact existing chat system-prompt string for `mode="chat"`.

---

## Files

- Create: `apps/api/src/services/ai/tutor.py` — prompt + spoken-text helpers
- Create: `apps/api/src/services/ai/schemas/tutor.py` — speak request schema
- Create: `apps/api/src/routers/ai/tutor.py` — `POST /ai/tutor/speak`
- Create: `apps/api/src/tests/services/test_ai_tutor_service.py`
- Create: `apps/api/src/tests/routers/test_ai_tutor_router.py`
- Create: `apps/api/src/tests/services/test_ai_tutor_mode.py`
- Modify: `apps/api/src/services/ai/schemas/ai.py` — optional `mode`
- Modify: `apps/api/src/services/ai/ai.py` — use prompt helper
- Modify: `apps/api/src/router.py` — mount tutor router
- Create: `apps/web/components/Objects/Activities/AI/AITutorAsk.tsx`
- Create: `apps/web/components/Objects/Activities/AI/AITutorCall.tsx`
- Modify: `apps/web/services/ai/ai.ts` — `mode` + `speakTutorReply`
- Modify: activity page to render the Tutor button
- Modify: `apps/web/locales/en.json` and student AI docs

---

### Task 1: Tutor prompt + spoken-text helpers

**Files:**
- Create: `apps/api/src/services/ai/tutor.py`
- Test: `apps/api/src/tests/services/test_ai_tutor_service.py`

- [ ] Chat-mode prompt must match today's concatenated string exactly
- [ ] Tutor-mode prompt forbids markdown and asks for short spoken answers
- [ ] `spoken_text_from_markdown` strips fences, links, and emphasis

### Task 2: Chat `mode` field

**Files:**
- Modify: `apps/api/src/services/ai/schemas/ai.py`
- Modify: `apps/api/src/services/ai/ai.py`
- Test: `apps/api/src/tests/services/test_ai_tutor_mode.py`

- [ ] `StartActivityAIChatSession` and `SendActivityAIChatMessage` accept `mode: Literal["chat", "tutor"] = "chat"`
- [ ] Stream and non-stream start/send use `activity_assistant_prompt(...)`

### Task 3: Ephemeral speak endpoint

**Files:**
- Create: `apps/api/src/routers/ai/tutor.py`
- Create: `apps/api/src/services/ai/schemas/tutor.py`
- Modify: `apps/api/src/router.py`
- Test: `apps/api/src/tests/routers/test_ai_tutor_router.py`

- [ ] Guard order: activity exists → org member + MFA + course READ → rate limit → reserve 1 credit → TTS → refund on failure
- [ ] Return `audio/wav` bytes; never persist a block
- [ ] Empty/overlong text → 400; missing activity → 404; non-member → 403 with no spend

### Task 4: Call UI

**Files:**
- Create: `apps/web/components/Objects/Activities/AI/AITutorAsk.tsx`
- Create: `apps/web/components/Objects/Activities/AI/AITutorCall.tsx`
- Modify: `apps/web/services/ai/ai.ts`
- Modify: activity page
- Modify: `apps/web/locales/en.json`
- Modify: `docs/content/platform/ai/for-students.mdx`

- [ ] Desktop activity header gains a Tutor button next to Ask AI
- [ ] Overlay: tutor avatar pane, student camera PiP, mic/camera/text/end controls, live transcript
- [ ] Student speech via Web Speech API; fallback to text input
- [ ] After each streamed tutor reply, call `/ai/tutor/speak` and play audio; captions remain if TTS fails
