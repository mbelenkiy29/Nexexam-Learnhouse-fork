from typing import Optional

from pydantic import BaseModel, Field


class TutorSpeakRequest(BaseModel):
    """Ephemeral TTS for one tutor reply. Does not create an activity audio block."""

    activity_uuid: str
    text: str = Field(..., min_length=1)
    voice: Optional[str] = None
    language: Optional[str] = None
