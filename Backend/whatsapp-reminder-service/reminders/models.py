from django.db import models


class SentReminder(models.Model):
    """One row per reminder we've attempted for an appointment.

    The key is (appointment_id, kind), not appointment_id alone: an
    appointment gets a reminder the day before AND one on the morning itself,
    and those must not deduplicate against each other. Within a single kind it
    stays idempotent, which is what lets the scheduler poll every few minutes
    and survive restarts without re-sending.
    """

    KIND_DAY_BEFORE = "day_before"
    KIND_SAME_DAY = "same_day"
    KIND_CHOICES = [
        (KIND_DAY_BEFORE, "La veille"),
        (KIND_SAME_DAY, "Le jour même"),
    ]

    STATUS_SENT = "sent"
    STATUS_FAILED = "failed"

    appointment_id = models.BigIntegerField()
    kind = models.CharField(max_length=16, choices=KIND_CHOICES, default=KIND_DAY_BEFORE)
    patient_id = models.BigIntegerField()
    appointment_date = models.DateField()
    phone_e164 = models.CharField(max_length=32)
    status = models.CharField(max_length=16)  # "sent" or "failed"
    error = models.TextField(blank=True, default="")
    sent_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "sent_reminders"
        constraints = [
            models.UniqueConstraint(
                fields=["appointment_id", "kind"],
                name="uniq_sent_reminder_appointment_kind",
            )
        ]

    def __str__(self):
        return f"appointment {self.appointment_id} [{self.kind}] -> {self.status}"
