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
    gemini_fallback_api_key: str = ""
    gemini_fallback_model: str = "gemini-2.0-flash"
    gemini_architect_model: str = "gemini-3.5-flash-lite"
    gemini_architect_fallback_model: str = "gemini-3.8-flash"
    ai_rate_limit_per_minute: int = 20
    enable_push_dispatch_loop: bool = False
    cron_secret: str = ""
    cors_origins: str = "http://localhost:8081,http://localhost:19006"

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    def validate_production_safety(self) -> None:
        if self.app_env.lower() != "production":
            return
        if self.debug:
            raise RuntimeError("Refusing to start in production with DEBUG=true")
        if (
            not self.supabase_jwt_secret
            or self.supabase_jwt_secret == "dev-insecure-jwt-secret-change-in-prod"
            or len(self.supabase_jwt_secret) < 16
        ):
            raise RuntimeError(
                "Refusing to start in production with missing or insecure SUPABASE_JWT_SECRET"
            )
        if "*" in self.cors_origins_list:
            raise RuntimeError(
                "Refusing to start in production with wildcard CORS_ORIGINS='*'"
            )

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()
