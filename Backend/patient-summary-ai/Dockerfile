FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DJANGO_SETTINGS_MODULE=config.settings.prod

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 8002

# --timeout: gunicorn kills any worker that has not answered within 30s
# (its default). A local CPU-only LLM needs far longer, so the worker was
# aborted mid-generation and the caller saw a bare connection reset instead
# of a timeout, hiding the real cause. Keep this above LLM_TIMEOUT_SECONDS
# so the provider's own timeout is what fires.
CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8002", "--workers", "3", "--timeout", "300", "--graceful-timeout", "30"]
