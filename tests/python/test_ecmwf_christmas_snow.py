"""Offline tests for the ECMWF reader and the Christmas snow grid builder."""
import datetime as dt
import importlib.util
import sys
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location("build_ecmwf_christmas_snow", ROOT / "scripts/build_ecmwf_christmas_snow.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)
eod = build.eod
UTC = dt.timezone.utc

try:
    import numpy  # noqa: F401
    HAVE_NUMPY = True
except ImportError:
    HAVE_NUMPY = False


class RunSelectionTests(unittest.TestCase):
    def test_first_run_reaching_christmas_is_12z_december_10(self):
        target = dt.datetime(2026, 12, 25, 12, tzinfo=UTC)
        status, runs = build.candidate_runs(dt.datetime(2026, 12, 10, 6, tzinfo=UTC), target)
        self.assertEqual(status, "out_of_range")
        status, runs = build.candidate_runs(dt.datetime(2026, 12, 10, 21, tzinfo=UTC), target)
        self.assertEqual(status, "ok")
        self.assertEqual(runs, [(dt.datetime(2026, 12, 10, 12, tzinfo=UTC), 360)])

    def test_later_runs_fall_back_to_older_ones_newest_first(self):
        target = dt.datetime(2026, 12, 25, 12, tzinfo=UTC)
        status, runs = build.candidate_runs(dt.datetime(2026, 12, 18, 9, tzinfo=UTC), target)
        self.assertEqual(status, "ok")
        self.assertEqual([s for _, s in runs], [180, 192, 204, 216])

    def test_season_over_after_christmas_morning(self):
        now = dt.datetime(2026, 12, 25, 13, tzinfo=UTC)
        self.assertEqual(build.christmas_target(now), dt.datetime(2026, 12, 25, 12, tzinfo=UTC))
        self.assertEqual(build.candidate_runs(now, build.christmas_target(now))[0], "season_over")
        self.assertEqual(build.christmas_target(dt.datetime(2026, 12, 26, 1, tzinfo=UTC)).year, 2027)

    def test_ens_step_schedule(self):
        self.assertTrue(eod.ens_step_is_published(141))
        self.assertFalse(eod.ens_step_is_published(147))
        self.assertTrue(eod.ens_step_is_published(360))
        self.assertFalse(eod.ens_step_is_published(366))
        self.assertEqual(eod.ens_path(dt.datetime(2026, 12, 10, 12, tzinfo=UTC), 360, "index"),
                         "20261210/12z/ifs/0p25/enfo/20261210120000-360h-enfo-ef.index")

    def test_index_parsing_and_member_selection(self):
        text = "\n".join([
            '{"type": "pf", "levtype": "sfc", "number": "2", "param": "sd", "_offset": 10, "_length": 5}',
            '{"type": "pf", "levtype": "sfc", "number": "1", "param": "sd", "_offset": 0, "_length": 5}',
            '{"type": "pf", "levtype": "sol", "number": "1", "param": "sd", "_offset": 20, "_length": 5}',
            '{"type": "cf", "levtype": "sfc", "param": "sd", "_offset": 30, "_length": 5}',
            "",
        ])
        rows = eod.parse_index(text)
        picked = eod.select(rows, "sd", [1, 2])
        self.assertEqual([r["number"] for r in picked], ["1", "2"])


class MirrorFallbackTests(unittest.TestCase):
    def test_throttled_mirror_falls_through_and_all_missing_is_not_published(self):
        import urllib.error
        run = dt.datetime(2026, 12, 10, 12, tzinfo=UTC)
        index = "\n".join(
            '{"type": "pf", "levtype": "sfc", "number": "%d", "param": "sd", "_offset": %d, "_length": 8}' % (n, n * 8)
            for n in (1, 2))
        calls = []

        def fake_get(url, headers=None, **_):
            calls.append(url)
            if url.startswith("https://a.test"):
                raise urllib.error.HTTPError(url, 503, "SlowDown", None, None)
            if url.endswith(".index"):
                return index.encode()
            return b"GRIB" + b"x" * 4

        original = eod._get
        eod._get = fake_get
        try:
            mirror, fields = eod.fetch_ens_messages(run, 360, [("sd", [1, 2])],
                                                    mirrors=(("a", "https://a.test"), ("b", "https://b.test")))
            self.assertEqual(mirror, "b")
            self.assertEqual(len(fields["sd"]), 2)

            def missing(url, headers=None, **_):
                raise urllib.error.HTTPError(url, 404, "Not Found", None, None)
            eod._get = missing
            with self.assertRaises(eod.NotPublished):
                eod.fetch_ens_messages(run, 360, [("sd", [1, 2])],
                                       mirrors=(("a", "https://a.test"), ("b", "https://b.test")))
        finally:
            eod._get = original


class BuilderFallbackTests(unittest.TestCase):
    """Dec 11 2026: AWS answered HTTP 503 for the unpublished newest run and the job crashed
    instead of using the older run that was ready."""

    def _main(self, outcomes):
        import contextlib, io, tempfile
        newest = dt.datetime(2026, 12, 11, 0, tzinfo=UTC)
        older = dt.datetime(2026, 12, 10, 12, tzinfo=UTC)
        runs = [(newest, 348), (older, 360)]

        def fake_build(run, step, target, now):
            kind = outcomes[runs.index((run, step))]
            if kind == "error":
                raise RuntimeError("aws: HTTP 503")
            if kind == "missing":
                raise eod.NotPublished("not published yet")
            return {"run": run.strftime("%Y-%m-%dT%H:%M:%SZ"), "valid": target.isoformat(), "mirror": "google"}

        saved = build.build, build.candidate_runs
        build.build = fake_build
        build.candidate_runs = lambda now, target: ("ok", runs)
        out = io.StringIO()
        try:
            with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(out):
                path = Path(tmp) / "ens.json.gz"
                code = build.main([str(path), "--now", "2026-12-11T01:15:00Z"])
                written = path.exists()
        finally:
            build.build, build.candidate_runs = saved
        return code, out.getvalue(), written

    def test_mirror_error_on_newest_run_falls_back_to_the_older_run(self):
        code, text, written = self._main(["error", "ok"])
        self.assertEqual(code, 0)
        self.assertIn('"status": "run_error", "run": "2026-12-11T00:00:00+00:00"', text)
        self.assertIn('"status": "ok", "run": "2026-12-10T12:00:00Z"', text)
        self.assertTrue(written)

    def test_errors_that_leave_nothing_to_publish_fail_the_job(self):
        code, text, written = self._main(["error", "missing"])
        self.assertEqual(code, 1)
        self.assertIn('"run_errors": 1', text)
        self.assertFalse(written)

    def test_nothing_published_yet_stays_a_quiet_success(self):
        code, text, written = self._main(["missing", "missing"])
        self.assertEqual(code, 0)
        self.assertIn('"run_errors": 0', text)

    def test_schedule_runs_every_three_hours_in_december(self):
        wf = (ROOT / ".github/workflows/ecmwf-christmas-forecast.yml").read_text()
        self.assertIn('cron: "23 */3 1-25 12 *"', wf)
        self.assertIn("shell: bash", wf)


class EncodingTests(unittest.TestCase):
    def test_round_trip_null_and_cap(self):
        values = [0, 1, 50, None, 89, 200, -3]
        self.assertEqual(build.decode(build.encode(values)), [0, 1, 50, None, 89, 89, 0])
        self.assertNotIn('"', build.ALPHABET)
        self.assertNotIn("\\", build.ALPHABET)


@unittest.skipUnless(HAVE_NUMPY, "numpy not installed")
class GridStatsTests(unittest.TestCase):
    def test_counts_members_at_one_inch_of_actual_depth(self):
        import numpy as np
        # 1 inch = 0.0254 m of snow. At density 100 kg/m3 that is 0.00254 m of water.
        sd = np.zeros((50, 1, 2))
        rsn = np.full((50, 1, 2), 100.0)
        sd[:20, 0, 0] = 0.00254   # exactly 1 inch in 20 members
        sd[20:, 0, 0] = 0.0025    # just under 1 inch
        sd[:, 0, 1] = 0.01        # about 3.9 inches everywhere, but marked as water
        stats = build.grid_stats(sd, rsn, np.array([[True, False]]))
        self.assertEqual(stats["white"], [20, None])
        self.assertEqual(stats["p50"], [1, None])
        self.assertLessEqual(stats["p10"][0], stats["p50"][0])
        self.assertLessEqual(stats["p50"][0], stats["p90"][0])


if __name__ == "__main__":
    unittest.main()
