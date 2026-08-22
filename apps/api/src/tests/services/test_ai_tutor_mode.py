"""Behavioral tests that activity chat start/send honor the tutor mode prompt."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from src.services.ai import ai as ai_service
from src.services.ai.schemas.ai import (
    SendActivityAIChatMessage,
    StartActivityAIChatSession,
)
from src.services.ai.tutor import activity_assistant_prompt


def _activity_course_org(org_id=10):
    activity = SimpleNamespace(activity_uuid="act_1", name="Lesson")
    course = SimpleNamespace(org_id=org_id, name="Course")
    org = SimpleNamespace(id=org_id)
    return activity, course, org, "gemini-2.5-flash", "friendly text"


def _start_patches():
    return [
        patch.object(
            ai_service,
            "_get_activity_and_course_info",
            new_callable=AsyncMock,
            return_value=_activity_course_org(),
        ),
        patch.object(ai_service, "reserve_ai_credit", new_callable=AsyncMock),
        patch.object(ai_service, "resolve_acting_user_id", return_value=1),
        patch("src.services.security.rate_limiting.enforce_ai_rate_limit"),
        patch.object(
            ai_service,
            "get_chat_session_history",
            return_value={"aichat_uuid": "c1", "message_history": []},
        ),
    ]


class TestStreamStartMode:
    async def test_default_mode_is_chat_prompt(self):
        chat_obj = StartActivityAIChatSession(activity_uuid="act_1", message="hi")
        with _start_patches()[0], _start_patches()[1], _start_patches()[2], \
             _start_patches()[3], _start_patches()[4]:
            context = await ai_service.ai_start_activity_chat_session_stream(
                MagicMock(), chat_obj, MagicMock(), AsyncMock()
            )
        assert context["message"] == activity_assistant_prompt("Course", "Lesson", "chat")

    async def test_tutor_mode_uses_spoken_prompt(self):
        chat_obj = StartActivityAIChatSession(
            activity_uuid="act_1", message="hi", mode="tutor"
        )
        patches = _start_patches()
        with patches[0], patches[1], patches[2], patches[3], patches[4]:
            context = await ai_service.ai_start_activity_chat_session_stream(
                MagicMock(), chat_obj, MagicMock(), AsyncMock()
            )
        assert context["message"] == activity_assistant_prompt("Course", "Lesson", "tutor")
        assert "video tutor" in context["message"].lower()


class TestStreamSendMode:
    async def test_tutor_mode_uses_spoken_prompt(self):
        chat_obj = SendActivityAIChatMessage(
            aichat_uuid="c1", activity_uuid="act_1", message="hi", mode="tutor"
        )
        patches = _start_patches()
        with patches[0], patches[1], patches[2], patches[3], patches[4]:
            context = await ai_service.ai_send_activity_chat_message_stream(
                MagicMock(), chat_obj, MagicMock(), AsyncMock()
            )
        assert context["message"] == activity_assistant_prompt("Course", "Lesson", "tutor")
