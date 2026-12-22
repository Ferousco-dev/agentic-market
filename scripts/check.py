#!/usr/bin/env python3
"""Project checks: syntax, secrets, banned patterns, tests. Runs before every push."""

import compileall
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CODE_DIRS = ("village", "tests", "scripts")

SECRET_PATTERNS = {
    "OpenAI-style key": r"\bsk-[A-Za-z0-9_-]{20,}",
    "Groq key": r"\bgsk_[A-Za-z0-9]{20,}",
    "Hugging Face token": r"\bhf_[A-Za-z0-9]{20,}",
    "Google key": r"\bAIza[0-9A-Za-z_-]{30,}",
    "NVIDIA key": r"\bnvapi-[A-Za-z0-9_-]{20,}",
    "Cerebras key": r"\bcsk-[A-Za-z0-9]{20,}",
    "GitHub token": r"\b(ghp|gho|github_pat)_[A-Za-z0-9_]{20,}",
    "private key block": r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
}
EM_DASH = "\u2014"
UNFINISHED = re.compile(r"\b(TO" + r"DO|FIX" + r"ME)\b")
THIRD_PARTY = re.compile(r"^\s*(import|from)\s+(requests|httpx|pytest|numpy|pandas)\b", re.M)


def tracked_files() -> list[Path]:
    out = subprocess.run(
        ["git", "ls-files", "-co", "--exclude-standard", "-z"],
        cwd=ROOT, capture_output=True, check=True,
    ).stdout.decode()
    return [ROOT / name for name in out.split("\0") if name]


def read_text(path: Path) -> str | None:
    try:
        return path.read_text(encoding="utf-8")
    except (UnicodeDecodeError, OSError):
        return None


def check_syntax() -> list[str]:
    ok = all(
        compileall.compile_dir(str(ROOT / d), quiet=1, force=True) for d in CODE_DIRS
    )
    return [] if ok else ["A Python file does not compile (see above)."]


def check_files() -> list[str]:
    problems = []
    for path in tracked_files():
        rel = path.relative_to(ROOT)
        if rel.name == ".env" or (rel.name.startswith(".env.") and rel.name != ".env.example"):
            problems.append(f"{rel}: env files must never be in git.")
            continue
        text = read_text(path)
        if text is None:
            continue
        for label, pattern in SECRET_PATTERNS.items():
            if re.search(pattern, text):
                problems.append(f"{rel}: looks like a {label}. Remove it and rotate the key.")
        in_research = rel.parts[0] == "research"
        if EM_DASH in text and not in_research:
            line = text[: text.index(EM_DASH)].count("\n") + 1
            problems.append(f"{rel}:{line}: em dash. Use a comma, colon or full stop.")
        if rel.suffix == ".py":
            if rel.parts[0] in CODE_DIRS and UNFINISHED.search(text):
                problems.append(f"{rel}: unfinished marker. Finish it or remove it (ARCH-6).")
            if THIRD_PARTY.search(text):
                problems.append(f"{rel}: third-party import. Standard library only (STACK-1).")
            if rel.parts[0] == "village" and rel.name != "config.py" and re.search(
                r"os\.environ|getenv|\.env\b", text
            ):
                problems.append(f"{rel}: only village/config.py may read settings (STACK-4).")
    return problems


def check_env_mode() -> list[str]:
    env = ROOT / ".env"
    if env.exists() and env.stat().st_mode & 0o077:
        return [".env can be read by other users. Run: chmod 600 .env"]
    return []


def check_tests() -> list[str]:
    result = subprocess.run(
        [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-t", "."],
        cwd=ROOT, capture_output=True, text=True,
    )
    if result.returncode == 0:
        return []
    print(result.stderr[-3000:])
    return ["Tests did not pass (see above)."]


def main() -> int:
    problems = []
    for step in (check_syntax, check_files, check_env_mode, check_tests):
        problems += step()
    if problems:
        print("Checks found problems:")
        for problem in problems:
            print("  - " + problem)
        return 1
    print("All checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
