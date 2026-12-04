import logging
from typing import Any, Dict

from firebase_admin import firestore
from db.firebase import firebase_db
from models.schemas import ProfileCreate, PreferencesCreate

logger = logging.getLogger(__name__)


async def create_user_profile(uid: str, email: str, profile_data: ProfileCreate, pref_data: PreferencesCreate):
    """Store user profile in Firestore"""
    try:
        user_ref = firebase_db.collection("users").document(uid)
        
        user_ref.set({
            "email": email,
            "profile": {
                "name": profile_data.name,
                "profession": profile_data.profession,
                "working_hours": {
                    "start": profile_data.working_hours_start,
                    "end": profile_data.working_hours_end
                },
                "productive_hours": profile_data.productive_hours,
                "preferred_session_duration": profile_data.preferred_session_duration,
                "timezone": profile_data.timezone
            },
            "preferences": {
                "email_reminders": pref_data.email_reminders,
                "push_notifications": pref_data.push_notifications,
                "daily_summary": pref_data.daily_summary
            },
            "created_at": firestore.SERVER_TIMESTAMP
        })
        
        return {"uid": uid, "message": "Profile created"}
    
    except Exception as e:
        raise Exception(f"Error creating profile: {str(e)}")

async def get_user_profile(uid: str):
    #fetch user profile
    try:
        user_doc = firebase_db.collection("users").document(uid).get()
        if user_doc.exists:
            return user_doc.to_dict()
        else:
            raise Exception("User not found")
    except Exception as e:
        raise Exception(f"Error fetching profile: {str(e)}")


async def get_planning_context(uid: str) -> Dict[str, Any]:
    """Return only existing profile fields relevant to task planning."""
    try:
        user_data = await get_user_profile(uid)
    except Exception:
        logger.warning("Could not load planning preferences for user %s.", uid, exc_info=True)
        return {}

    profile = user_data.get("profile")
    if not isinstance(profile, dict):
        return {}
    working_hours = profile.get("working_hours")
    if not isinstance(working_hours, dict):
        working_hours = {
            "start": profile.get("working_hours_start"),
            "end": profile.get("working_hours_end"),
        }

    context = {
        "profession": profile.get("profession"),
        "working_hours": {
            key: value
            for key, value in working_hours.items()
            if key in {"start", "end"} and value is not None
        },
        "productive_hours": profile.get("productive_hours"),
        "preferred_session_duration": profile.get("preferred_session_duration"),
        "timezone": profile.get("timezone"),
    }
    return {
        key: value
        for key, value in context.items()
        if value is not None and value != {}
    }