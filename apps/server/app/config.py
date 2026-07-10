from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Set GROQ_API_KEY in the environment / apps/server/.env — never hardcode it.
    groq_api_key: str = ""
    groq_tts_model: str = "canopylabs/orpheus-v1-english"
    groq_tts_voice: str = "autumn"  # one of: autumn diana hannah austin daniel troy
    groq_stt_model: str = "whisper-large-v3"  # full model: more accurate for accents/noise
    # Fast model for live interview turns (low, consistent latency).
    groq_chat_model: str = "llama-3.1-8b-instant"
    # Stronger model for the post-interview report (quality over latency).
    groq_report_model: str = "llama-3.3-70b-versatile"

    # --- Accounts & persistence ---------------------------------------------
    # SQLAlchemy URL. Production uses Postgres, e.g.
    #   postgresql+psycopg://user:pass@host:5432/interview_agent
    # The default is a local SQLite file so the server runs with zero setup in
    # dev; set DATABASE_URL in the environment / .env to point at Postgres.
    database_url: str = "sqlite:///./interview_agent.db"
    # Secret used to sign JWT auth tokens. MUST be overridden in production.
    jwt_secret: str = "dev-insecure-secret-change-me-please-set-JWT_SECRET-in-env"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60 * 24 * 14  # 14 days

    # --- Subscription / billing (credit-based) ------------------------------
    # Your receiving UPI id — set UPI_ID in the environment / .env.
    upi_id: str = ""
    upi_payee: str = "Interview Coach"
    free_session_limit: int = 1  # one free practice session, then buy credits

    # Admin account (seeded on startup; verifies UPI payments, grants credits).
    # Set ADMIN_EMAIL / ADMIN_PASSWORD in the environment / .env.
    admin_email: str = ""
    admin_password: str = ""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
