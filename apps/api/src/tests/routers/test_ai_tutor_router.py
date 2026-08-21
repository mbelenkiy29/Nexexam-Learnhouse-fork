"""Behavioral tests for src/routers/ai/tutor.py (ephemeral tutor TTS)."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

from src.routers.ai import tutor as tutor_router
from src.services.ai.llm import AINotConfiguredError
from src.services.ai.schemas.tutor import TutorSpeakRequest

pytestmark = pytest.mark.asyncio


def _user(id=1):
    return SimpleNamespace(id=id)


def _body(**kw):
    base = dict(activity_uuid="act_1", text="Let's walk through photosynthesis.")
    base.update(kw)
    return TutorSpeakRequest(**base)


def _activity_course_org(org_id=5):
    activity = SimpleNamespace(activity_uuid="act_1", name="Lesson")
    course = SimpleNamespace(org_id=org_id, name="Course", course_uuid="course_1")
    org = SimpleNamespace(id=org_id)
    return activity, course, org, "model", "friendly text"


def _happy_patches(org_id=5):
    return [
        patch.object(
            tutor_router,
            "_get_activity_and_course_info",
            new_callable=AsyncMock,
            return_value=_activity_course_org(org_id),
        ),
        patch.object(tutor_router, "resolve_acting_user_id", return_value=1),
        patch.object(tutor_router, "enforce_ai_rate_limit"),
        patch.object(tutor_router, "reserve_ai_credit", new_callable=AsyncMock),
    ]


async def test_empty_text_400_no_lookup():
    with patch.object(
        tutor_router, "_get_activity_and_course_info", new_callable=AsyncMock
    ) as lookup:
        with pytest.raises(HTTPException) as e:
            await tutor_router.api_tutor_speak(
                MagicMock(), _body(text="   **  **  "), _user(), AsyncMock()
            )
    assert e.value.status_code == 400
    lookup.assert_not_called()


async def test_overlong_text_400_no_spend():
    huge = "word " * 2000
    with patch.object(
        tutor_router, "reserve_ai_credit", new_callable=AsyncMock
    ) as reserve:
        with pytest.raises(HTTPException) as e:
            await tutor_router.api_tutor_speak(
                MagicMock(), _body(text=huge), _user(), AsyncMock()
            )
    assert e.value.status_code == 400
    reserve.assert_not_called()


async def test_activity_not_found_404_no_spend():
    with patch.object(
        tutor_router,
        "_get_activity_and_course_info",
        new_callable=AsyncMock,
        side_effect=HTTPException(status_code=404, detail="Activity not found"),
    ), patch.object(tutor_router, "reserve_ai_credit", new_callable=AsyncMock) as reserve:
        with pytest.raises(HTTPException) as e:
            await tutor_router.api_tutor_speak(
                MagicMock(), _body(), _user(), AsyncMock()
            )
    assert e.value.status_code == 404
    reserve.assert_not_called()


async def test_non_member_403_no_spend():
    with patch.object(
        tutor_router,
        "_get_activity_and_course_info",
        new_callable=AsyncMock,
        side_effect=HTTPException(
            status_code=403, detail="You are not a member of this organization"
        ),
    ), patch.object(tutor_router, "reserve_ai_credit", new_callable=AsyncMock) as reserve:
        with pytest.raises(HTTPException) as e:
            await tutor_router.api_tutor_speak(
                MagicMock(), _body(), _user(), AsyncMock()
            )
    assert e.value.status_code == 403
    reserve.assert_not_called()


async def test_tts_unconfigured_refunds():
    patches = _happy_patches()
    with patches[0], patches[1], patches[2], patches[3], patch.object(
        tutor_router,
        "generate_speech",
        new_callable=AsyncMock,
        side_effect=AINotConfiguredError("no key"),
    ), patch.object(tutor_router, "refund_ai_credit") as refund:
        with pytest.raises(HTTPException) as e:
            await tutor_router.api_tutor_speak(
                MagicMock(), _body(), _user(), AsyncMock()
            )
    assert e.value.status_code == 403
    refund.assert_called_once_with(5, tutor_router.TUTOR_SPEAK_CREDIT_COST)


async def test_tts_failure_refunds():
    patches = _happy_patches()
    with patches[0], patches[1], patches[2], patches[3], patch.object(
        tutor_router,
        "generate_speech",
        new_callable=AsyncMock,
        side_effect=RuntimeError("upstream"),
    ), patch.object(tutor_router, "refund_ai_credit") as refund:
        with pytest.raises(HTTPException) as e:
            await tutor_router.api_tutor_speak(
                MagicMock(), _body(), _user(), AsyncMock()
            )
    assert e.value.status_code == 502
    refund.assert_called_once_with(5, tutor_router.TUTOR_SPEAK_CREDIT_COST)


async def test_success_returns_wav_and_does_not_refund():
    wav = b"RIFF....WAVE"
    patches = _happy_patches()
    with patches[0], patches[1], patches[2], patches[3], patch.object(
        tutor_router,
        "generate_speech",
        new_callable=AsyncMock,
        return_value=wav,
    ), patch.object(tutor_router, "refund_ai_credit") as refund:
        response = await tutor_router.api_tutor_speak(
            MagicMock(), _body(), _user(), AsyncMock()
        )
    assert response.media_type == "audio/wav"
    assert response.body == wav
    refund.assert_not_called()
