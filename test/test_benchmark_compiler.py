import contextlib
import io
from pathlib import Path
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import benchmark_compiler as bench

class ProjectionBenchmarkTest(unittest.TestCase):
    def test_successful_compiler_must_report_exact_projection_workload(self):
        for output in (b"",b".benchmark-result {--points-count: 99;}",
                       b".benchmark-result {--points-count: 100;--points-count: 100;}"):
            with self.subTest(output=output),patch.object(bench,"PROJECTION_BENCHMARKS",[("Synthetic","mercator")]), \
                 patch.object(bench.subprocess,"run",return_value=SimpleNamespace(returncode=0,stdout=output,stderr=b"")), \
                 contextlib.redirect_stdout(io.StringIO()):
                with self.assertRaisesRegex(ValueError,"100 projected points"):
                    bench.benchmark_projections()

    def test_valid_marker_reports_rate(self):
        with patch.object(bench,"PROJECTION_BENCHMARKS",[("Synthetic","mercator")]), \
             patch.object(bench.subprocess,"run",return_value=SimpleNamespace(returncode=0,stdout=b".benchmark-result { --points-count: 100; }",stderr=b"")), \
             contextlib.redirect_stdout(io.StringIO()):
            rows=bench.benchmark_projections()
        self.assertEqual(len(rows),1)
        self.assertGreater(rows[0]["points_per_sec"],0)

if __name__=="__main__":
    unittest.main()
