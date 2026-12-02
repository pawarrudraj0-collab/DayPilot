from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "DayPilot API"
    app_env: str = "development"
    debug: bool = False
    api_v1_prefix: str = "/v1"
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_jwt_secret: str = "dev-insecure-jwt-secret-change-in-prod"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    ai_rate_limit_per_minute: int = 20

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()
