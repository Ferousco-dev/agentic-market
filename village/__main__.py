"""Owner commands: python3 -m village status | migrate"""

import sys

from village import config, db


def status() -> int:
    settings = config.load()
    ready = settings.providers_ready()
    print(f"Database: {settings.db_path}")
    print(f"Providers ready: {len(ready)} of {len(config.PROVIDERS)}")
    for name, names in config.PROVIDERS.items():
        if name in ready:
            shown = ", ".join(config.mask(settings.keys[n]) for n in names)
            print(f"  ready    {name}  {shown}")
        else:
            print(f"  missing  {name}")
    return 0


def migrate() -> int:
    settings = config.load()
    conn = db.connect(settings.db_path)
    applied = db.migrate(conn)
    conn.close()
    print("Applied: " + ", ".join(applied) if applied else "Database is up to date.")
    return 0


def main(argv: list[str]) -> int:
    commands = {"status": status, "migrate": migrate}
    if len(argv) != 1 or argv[0] not in commands:
        print("Use: python3 -m village status | migrate")
        return 2
    try:
        return commands[argv[0]]()
    except config.ConfigError as problem:
        print(problem)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
