import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from benchmark_report import write_report


class BenchmarkTest(unittest.TestCase):
    @patch('benchmark_report.subprocess.check_output', return_value='GNOME Shell 50')
    def test_report(self, version):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'samples.tsv'
            with path.open('w') as stream:
                stream.write('phase\tprocess\telapsed_s\tcpu_percent\trss_kib\tpss_kib\tthreads\tfds\n')
                for phase in ('idle', 'closed', 'open'):
                    offset = 0 if phase == 'idle' else 1
                    for process in ('core', 'shell'):
                        for t, cpu in [(0, ''), (2, 2 - offset), (3, 5 - offset)]:
                            pss = '' if phase == 'open' and t == 2 else 512
                            rss = (1 + t + offset) * 1024
                            stream.write(f'{phase}\t{process}\t{t}\t{cpu}\t{rss}\t{pss}\t1\t1\n')
            write_report(path, 3, 2)
            report = path.with_suffix('.md').read_text()
            self.assertIn('| idle | core | 3.000 | 2.667 | 3.000 | 0.500 | 0.000 |', report)
            self.assertIn('| closed | shell − idle | -1.000 | +1.000 | — | +0.000 | — |', report)
            self.assertIn('| open | shell − idle | -1.000 | +1.000 | — | N/A | — |', report)


if __name__ == '__main__':
    unittest.main()
