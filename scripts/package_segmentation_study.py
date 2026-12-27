#!/usr/bin/env python3
"""Deterministic isolated exact segmentation source archive."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
import sys

HERE = Path(__file__).resolve()
ROOT = HERE.parents[1]
FILES = (
    "docs/exact-scalar-segmentation-study.md",
    "scss/study/_exact_segmentation.scss",
    "scss/study/_segmentation_verify.scss",
    "test/study/exact_segmentation_test.scss",
    "test/study/acceptance.scss",
    "scripts/package_segmentation_study.py",
)

if len(sys.argv) != 2:
    raise SystemExit("usage: package_segmentation_study.py OUTPUT.zip")
with ZipFile(sys.argv[1], "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
    for name in sorted(FILES):
        info = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        info.compress_type = ZIP_DEFLATED
        archive.writestr(info, (ROOT / name).read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
