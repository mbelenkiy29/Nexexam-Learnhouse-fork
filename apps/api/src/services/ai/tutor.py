"""Spoken AI-tutor helpers shared by activity chat and the tutor speak endpoint.

The existing Ask AI surface is a text chat. The video-call tutor reuses that
pipeline with a different system prompt (short spoken answers, no markdown) and
an ephemeral TTS step. Keeping the chat prompt construction in one function
stops the four start/send paths from drifting.
"""

from __future__ import annotations

import re

_CHAT_PROMPT = (
    "You are a helpful Education Assistant, and you are helping a student with the associated Course. "
    "Use the course content provided to answer questions about the course material."
    "For context, this is the Course name: "
    "{course_name}"
    " and this is the Lecture name: "
    "{activity_name}"
    "."
    "Use your knowledge to help the student if the context is not enough."
)

_TUTOR_PROMPT = (
    "You are a live video tutor on a 1:1 call with a student. "
    "Speak as if you are talking out loud: short, clear spoken sentences (2 to 6 sentences). "
    "Do not use markdown, bullet lists, numbered lists, headings, code fences, tables, or URLs. "
    "Ask at most one short follow-up question. "
    "Ground answers in the course content; if it is not enough, say so briefly. "
    "Course name: {course_name}. Lesson name: {activity_name}."
)

# Fences first so inner markdown is not partially unwrapped into speech.
_FENCE_RE = re.compile(r"```.*?```", re.DOTALL)
_IMAGE_RE = re.compile(r"!\[[^\]]*\]\([^)]+\)")
_LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_INLINE_CODE_RE = re.compile(r"`([^`]+)`")
_HEADING_RE = re.compile(r"^#{1,6}\s*", re.MULTILINE)
_EMPHASIS_RE = re.compile(r"[*_~]+")
_WHITESPACE_RE = re.compile(r"\s+")


def activity_assistant_prompt(
    course_name: str,
    activity_name: str,
    mode: str = "chat",
) -> str:
    """Return the system prompt for activity-scoped AI chat.

    ``mode="chat"`` preserves the historical Ask AI wording byte-for-byte.
    ``mode="tutor"`` steers the model toward short spoken replies. Unknown
    modes fall back to chat so a bad client value cannot change Ask AI.
    """
    template = _TUTOR_PROMPT if mode == "tutor" else _CHAT_PROMPT
    return template.format(course_name=course_name, activity_name=activity_name)


def spoken_text_from_markdown(text: str) -> str:
    """Strip markdown so Gemini TTS does not read asterisks and fence markers."""
    if not text:
        return ""
    spoken = _FENCE_RE.sub(" ", text)
    spoken = _IMAGE_RE.sub(" ", spoken)
    spoken = _LINK_RE.sub(r"\1", spoken)
    spoken = _INLINE_CODE_RE.sub(r"\1", spoken)
    spoken = _HEADING_RE.sub("", spoken)
    spoken = _EMPHASIS_RE.sub("", spoken)
    return _WHITESPACE_RE.sub(" ", spoken).strip()
