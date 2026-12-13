"""In-process poller: every POLL_MINUTES, check the clinic's configured
reminder time (Settings -> Rappels, default 11:00) against the current wall
clock in TIME_ZONE. Once we've reached that time, run the reminder batch —
SentReminder's uniqueness per (appointment, kind) means repeated polls after
the target hour just no-op for anyone already reminded, so there's no separate
"did we already run today" state to track, and it survives restarts and
same-day bookings made after the target hour cleanly.

The batch covers both windows — today's appointments and tomorrow's — so a
patient booked this morning for this afternoon still gets a reminder.
"""
import logging
import os

from apscheduler.schedulers.background import BackgroundScheduler
from django.utils import timezone

logger = logging.getLogger(__name__)

POLL_MINUTES = int(os.environ.get("WHATSAPP_REMINDER_POLL_MINUTES", "5"))

_scheduler = None


def _poll():
    from . import source_db
    from .reminder_job import run_reminder_batch

    configured_hour, configured_minute = source_db.get_reminder_time()
    now = timezone.localtime()

    # Compare as (hour, minute) so a precise time like 11:30 is honoured, not
    # just the top of the hour. Still "at or after", not "exactly at": that is
    # what keeps the job correct across restarts and same-day bookings.
    if (now.hour, now.minute) < (configured_hour, configured_minute):
        return

    try:
        result = run_reminder_batch()
        logger.info("reminder batch: %s", result)
    except Exception:
        logger.exception("reminder batch failed")


def start_scheduler():
    global _scheduler
    if _scheduler is not None:
        return
    _scheduler = BackgroundScheduler(timezone=str(timezone.get_current_timezone()))
    _scheduler.add_job(
        _poll, "interval", minutes=POLL_MINUTES, next_run_time=timezone.localtime()
    )
    _scheduler.start()
    logger.info("reminder scheduler started, polling every %s minutes", POLL_MINUTES)
