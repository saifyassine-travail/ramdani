from django.urls import path

from . import views

urlpatterns = [
    path("health", views.health),
    path("send-now", views.send_now),
    # Read-only views the Settings page is built on.
    path("status", views.status),
    path("preview", views.preview),
    # Writes to the clinic's WhatsApp Business Account; explicit action only.
    path("template/submit", views.submit_template),
]
