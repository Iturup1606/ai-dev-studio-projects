#!/usr/bin/env python3
"""Generate and install battle arena backgrounds (flat ground, WebP + JPG)."""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'frontend' / 'public' / 'images' / 'battle-bg'
GENERATOR = ROOT / 'scripts' / 'generate-battle-backgrounds.py'


def main():
    subprocess.check_call([sys.executable, str(GENERATOR)])
    print(f'Installed → {OUT}')


if __name__ == '__main__':
    main()
