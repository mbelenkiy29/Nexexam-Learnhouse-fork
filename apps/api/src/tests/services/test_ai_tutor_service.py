"""Unit tests for src/services/ai/tutor.py (prompt + spoken-text helpers)."""

from src.services.ai.tutor import (
    activity_assistant_prompt,
    spoken_text_from_markdown,
)


def test_chat_mode_prompt_matches_legacy_string():
    expected = (
        "You are a helpful Education Assistant, and you are helping a student with the associated Course. "
        "Use the course content provided to answer questions about the course material."
        "For context, this is the Course name: "
        "Intro to Biology"
        " and this is the Lecture name: "
        "Photosynthesis"
        "."
        "Use your knowledge to help the student if the context is not enough."
    )
    assert activity_assistant_prompt("Intro to Biology", "Photosynthesis", "chat") == expected


def test_chat_mode_is_the_default():
    assert activity_assistant_prompt("C", "L") == activity_assistant_prompt("C", "L", "chat")


def test_tutor_mode_prompt_is_spoken_and_grounded():
    prompt = activity_assistant_prompt("Intro to Biology", "Photosynthesis", "tutor")
    assert "video tutor" in prompt.lower()
    assert "Intro to Biology" in prompt
    assert "Photosynthesis" in prompt
    assert "markdown" in prompt.lower()
    assert "2 to 6 sentences" in prompt


def test_unknown_mode_falls_back_to_chat():
    assert activity_assistant_prompt("C", "L", "nope") == activity_assistant_prompt("C", "L", "chat")


def test_spoken_text_strips_markdown():
    raw = (
        "# Heading\n\n"
        "This is **bold** and *italic* with a [link](https://example.com).\n"
        "```python\nprint('hi')\n```\n"
        "Inline `code` and ~~strike~~."
    )
    spoken = spoken_text_from_markdown(raw)
    assert "Heading" in spoken
    assert "bold" in spoken
    assert "italic" in spoken
    assert "link" in spoken
    assert "https://" not in spoken
    assert "print" not in spoken
    assert "`" not in spoken
    assert "*" not in spoken
    assert "#" not in spoken


def test_spoken_text_empty_and_whitespace():
    assert spoken_text_from_markdown("   ") == ""
    assert spoken_text_from_markdown("") == ""


def test_spoken_text_collapses_whitespace():
    assert spoken_text_from_markdown("Hello,\n\n  world!") == "Hello, world!"
