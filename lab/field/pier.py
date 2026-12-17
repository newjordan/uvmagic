# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2", "pillow>=11", "meshoptimizer==0.2.30a0", "scipy>=1.14"]
# ///
"""Additional chart for the existing arch at actual marble height, not a new model."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'study'))
from prepare import extract, OUT

if __name__ == '__main__':
    if not (OUT/'dawn.bin').exists():
        raise SystemExit('Run lab/study/prepare.py first')
    list(extract('dawn', [('pier', 'Gate · ground level', 'Pier', [.31, .10, .142], [.166, .15, .072])]))
