"""Settings and provider keys. The only module that reads .env (STACK-4)."""

import os
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

PROVIDERS: dict[str, tuple[str, ...]] = {
    "groq": ("GROQ_API_KEY",),
    "gemini": ("GEMINI_API_KEY",),
    "openrouter": ("OPENROUTER_API_KEY",),
    "huggingface": ("HF_TOKEN",),
    "cerebras": ("CEREBRAS_API_KEY",),
    "mistral": ("MISTRAL_API_KEY",),
    "github": ("GITHUB_MODELS_TOKEN",),
    "cloudflare": ("CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"),
    "sambanova": ("SAMBANOVA_API_KEY",),
    "nvidia": ("NVIDIA_API_KEY",),
    "cohere": ("COHERE_API_KEY",),
    "deepinfra": ("DEEPINFRA_API_KEY",),
    "agentrouter": ("AGENTROUTER_API_KEY",),
}


class ConfigError(Exception):
    """A settings problem, with a message safe to show the owner."""


@dataclass(frozen=True)
class Settings:
    db_path: Path
    keys: dict[str, str] = field(repr=False)

    def providers_ready(self) -> list[str]:
        return [
            name
            for name, names in PROVIDERS.items()
            if all(self.keys.get(n) for n in names)
        ]


def mask(secret: str) -> str:
    if len(secret) < 12:
        return "****"
    return "****" + secret[-4:]


def read_env_file(path: Path) -> dict[str, str]:
    if not path.exists():
        return {}
    if path.stat().st_mode & 0o077:
        raise ConfigError(
            f"{path.name} can be read by other users. Run: chmod 600 {path.name}"
        )
    values: dict[str, str] = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, _, value = line.partition("=")
        values[name.strip()] = value.strip().strip("'\"")
    return values


def load(env_file: Path | None = None, environ: dict[str, str] | None = None) -> Settings:
    file_values = read_env_file(env_file if env_file is not None else ROOT / ".env")
    merged = {**file_values, **(os.environ if environ is None else environ)}
    wanted = {n for names in PROVIDERS.values() for n in names}
    keys = {n: merged[n] for n in wanted if merged.get(n)}
    db_path = Path(merged.get("VILLAGE_DB_PATH") or "data/village.db")
    if not db_path.is_absolute():
        db_path = ROOT / db_path
    return Settings(db_path=db_path, keys=keys)
