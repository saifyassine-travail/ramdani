"""Reminders are now sent twice per appointment — the day before and on the
morning itself — so the dedup key becomes (appointment_id, kind).

Existing rows were all day-before reminders, which is exactly the field
default, so they need no data migration.
"""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("reminders", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="sentreminder",
            name="kind",
            field=models.CharField(
                choices=[("day_before", "La veille"), ("same_day", "Le jour même")],
                default="day_before",
                max_length=16,
            ),
        ),
        # Drop the single-column uniqueness before adding the composite one,
        # or an appointment could never carry both kinds.
        migrations.AlterField(
            model_name="sentreminder",
            name="appointment_id",
            field=models.BigIntegerField(),
        ),
        migrations.AddConstraint(
            model_name="sentreminder",
            constraint=models.UniqueConstraint(
                fields=("appointment_id", "kind"),
                name="uniq_sent_reminder_appointment_kind",
            ),
        ),
    ]
