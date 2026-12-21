import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parents[1]
ENV_PATH = BASE_DIR / ".env"
load_dotenv(dotenv_path=ENV_PATH)


def _as_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _as_int(value: str | None, default: int) -> int:
    try:
        return int(value) if value is not None else default
    except ValueError:
        return default


class Settings:
    # Core
    APP_NAME: str = os.getenv("APP_NAME", "Autosite AI Service")
    APP_VERSION: str = os.getenv("APP_VERSION", "2.0.0")
    ENVIRONMENT: str = os.getenv("ENVIRONMENT", "development")

    # Gemini AI
    GEMINI_API_KEY: str | None = os.getenv("GEMINI_API_KEY")
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

    # Database (SQLite by default)
    DATABASE_URL: str = os.getenv(
        "DATABASE_URL",
        f"sqlite:///{(BASE_DIR / 'autosite.db').as_posix()}",
    )

    # CORS
    CORS_ORIGINS: list[str] = [
        origin.strip()
        for origin in os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173",
        ).split(",")
        if origin.strip()
    ]

    # Email Messaging (smtp | resend | sendgrid | simulated)
    EMAIL_PROVIDER: str = os.getenv("EMAIL_PROVIDER", "simulated").lower()
    EMAIL_FROM: str = os.getenv("EMAIL_FROM", "noreply@autosite.local")
    SMTP_HOST: str | None = os.getenv("SMTP_HOST")
    SMTP_PORT: int = _as_int(os.getenv("SMTP_PORT"), 587)
    SMTP_USER: str | None = os.getenv("SMTP_USER")
    SMTP_PASSWORD: str | None = os.getenv("SMTP_PASSWORD")
    SMTP_USE_TLS: bool = _as_bool(os.getenv("SMTP_USE_TLS"), True)
    RESEND_API_KEY: str | None = os.getenv("RESEND_API_KEY")
    SENDGRID_API_KEY: str | None = os.getenv("SENDGRID_API_KEY")

    # WhatsApp Messaging (meta | twilio | simulated)
    WHATSAPP_PROVIDER: str = os.getenv("WHATSAPP_PROVIDER", "simulated").lower()
    WHATSAPP_API_VERSION: str = os.getenv("WHATSAPP_API_VERSION", "v21.0")
    WHATSAPP_TOKEN: str | None = os.getenv("WHATSAPP_TOKEN")
    WHATSAPP_PHONE_NUMBER_ID: str | None = os.getenv("WHATSAPP_PHONE_NUMBER_ID")
    TWILIO_ACCOUNT_SID: str | None = os.getenv("TWILIO_ACCOUNT_SID")
    TWILIO_AUTH_TOKEN: str | None = os.getenv("TWILIO_AUTH_TOKEN")
    TWILIO_WHATSAPP_FROM: str | None = os.getenv("TWILIO_WHATSAPP_FROM")

    # Webhooks & External API Actions
    DEFAULT_WEBHOOK_SECRET: str = os.getenv("WEBHOOK_SECRET", "autosite-dev-secret-change-me")
    WEBHOOK_TIMEOUT_SECONDS: float = float(os.getenv("WEBHOOK_TIMEOUT_SECONDS", "10.0"))
    WEBHOOK_MAX_RETRIES: int = _as_int(os.getenv("WEBHOOK_MAX_RETRIES"), 3)

    # Kafka / Redpanda Event Backbone
    KAFKA_ENABLED: bool = _as_bool(os.getenv("KAFKA_ENABLED"), False)
    KAFKA_BOOTSTRAP_SERVERS: str = os.getenv("KAFKA_BOOTSTRAP_SERVERS", "localhost:19092")
    KAFKA_CLIENT_ID: str = os.getenv("KAFKA_CLIENT_ID", "autosite-backend")
    KAFKA_CONSUMER_GROUP: str = os.getenv("KAFKA_CONSUMER_GROUP", "autosite-workers")
    EVENT_MAX_RETRIES: int = _as_int(os.getenv("EVENT_MAX_RETRIES"), 3)


settings = Settings()
