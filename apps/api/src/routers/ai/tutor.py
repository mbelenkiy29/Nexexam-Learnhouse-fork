"""Ephemeral AI-tutor speech. Returns WAV bytes; does not create an audio block.

The editor's ``/ai/audio/generate`` path stores a course block and requires
UPDATE. Students on a tutoring call only need READ, and the audio is played
once then discarded.
"""

import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from sqlmodel.ext.asyncio.session import AsyncSession

from src.core.events.database import get_db_session
from src.db.users import PublicUser
from src.security.auth import get_authenticated_user, resolve_acting_user_id
from src.security.features_utils.usage import refund_ai_credit, reserve_ai_credit
from src.services.ai.ai import _get_activity_and_course_info
from src.services.ai.audio.generator import generate_speech
from src.services.ai.llm import AINotConfiguredError
from src.services.ai.schemas.tutor import TutorSpeakRequest
from src.services.ai.tutor import spoken_text_from_markdown
from src.services.security.rate_limiting import enforce_ai_rate_limit

logger = logging.getLogger(__name__)

router = APIRouter()

# One short spoken reply. Cheaper than editor audio generation (which persists
# a course block and costs 3 credits).
TUTOR_SPEAK_CREDIT_COST = 1

# Tutor replies are meant to be 2–6 sentences. Cap well under the TTS budget so
# a pasted essay cannot spend a credit on a doomed/huge synthesis.
MAX_SPEAK_CHARS = 2500

DEFAULT_TUTOR_VOICE = "Achird"
DEFAULT_TUTOR_STYLE = "Warm, clear tutoring voice. Speak at a natural conversational pace."


@router.post(
    "/tutor/speak",
    summary="Speak an AI tutor reply (ephemeral WAV)",
    description=(
        "Synthesize one tutor reply as WAV audio. Does not store an activity "
        "audio block. Consumes AI credits. Requires course READ."
    ),
    responses={
        200: {
            "description": "WAV audio of the spoken reply.",
            "content": {"audio/wav": {}},
        },
        400: {"description": "Empty or overlong text"},
        401: {"description": "Authentication required"},
        403: {"description": "Not an org member, AI disabled, or TTS unconfigured"},
        404: {"description": "Activity not found"},
    },
)
async def api_tutor_speak(
    request: Request,
    body: TutorSpeakRequest,
    current_user: PublicUser = Depends(get_authenticated_user),
    db_session: AsyncSession = Depends(get_db_session),
) -> Response:
    spoken = spoken_text_from_markdown(body.text)
    if not spoken:
        raise HTTPException(status_code=400, detail="Some text is required to generate speech.")
    if len(spoken) > MAX_SPEAK_CHARS:
        raise HTTPException(
            status_code=400,
            detail=f"Text is too long ({len(spoken)} chars). Keep it under {MAX_SPEAK_CHARS} characters.",
        )

    # Authorize (org member + MFA + course READ) before rate limit / credit spend.
    _activity, _course, org, _ai_model, _ai_friendly_text = await _get_activity_and_course_info(
        body.activity_uuid, db_session, request, current_user
    )
    org_id = org.id
    if org_id is None:
        raise HTTPException(status_code=404, detail="Organization not found")

    enforce_ai_rate_limit(resolve_acting_user_id(current_user), org_id)
    await reserve_ai_credit(org_id, db_session, amount=TUTOR_SPEAK_CREDIT_COST)

    try:
        wav_bytes = await generate_speech(
            spoken,
            voice=body.voice or DEFAULT_TUTOR_VOICE,
            style=DEFAULT_TUTOR_STYLE,
            language=body.language,
        )
    except AINotConfiguredError as e:
        refund_ai_credit(org_id, TUTOR_SPEAK_CREDIT_COST)
        raise HTTPException(status_code=403, detail=str(e))
    except ValueError as e:
        refund_ai_credit(org_id, TUTOR_SPEAK_CREDIT_COST)
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        refund_ai_credit(org_id, TUTOR_SPEAK_CREDIT_COST)
        logger.error("Tutor speech generation failed")
        raise HTTPException(
            status_code=502,
            detail="Speech generation failed. You can keep using the tutor with captions.",
        )

    return Response(
        content=wav_bytes,
        media_type="audio/wav",
        headers={"Cache-Control": "no-store"},
    )
