"""Offline packaging safety and determinism tests. No network or user profile."""
import hashlib
import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location(
    'native_pack', Path(__file__).resolve().parents[1] / 'scripts/package-native-workbenches.py')
pack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pack)


class PackagingTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / 'repo'
        self.output = Path(self.temp.name) / 'output'
        self.root.mkdir()
        (self.root / 'LICENSE').write_text('isolated fixture license')
        for name, files in pack.PLUGIN_FILES.items():
            for rel in files:
                item = self.root / 'plugins' / name / rel
                item.parent.mkdir(parents=True, exist_ok=True)
                item.write_text('public fixture ' + rel)
            package = {'name': name, 'version': '0.1.0-test'}
            if name.startswith('opendesk'):
                package['dependencies'] = {'zod': pack.ZOD_VERSION}
            (self.root / 'plugins' / name / 'package.json').write_text(json.dumps(package))
        self.root_patch = patch.object(pack, 'ROOT', self.root)
        self.root_patch.start()
        self.addCleanup(self.root_patch.stop)

    def vendor(self):
        zod = Path(self.temp.name) / 'zod'
        zod.mkdir()
        (zod / 'package.json').write_text(json.dumps({'name': 'zod', 'version': pack.ZOD_VERSION}))
        (zod / 'LICENSE').write_text('fixture')
        (zod / 'index.js').write_text('export const value = 1')
        entries = sorted((p.relative_to(zod).as_posix(), p) for p in zod.rglob('*') if p.is_file())
        names = [n for n, _ in entries]
        content = [(n, pack.digest(p.read_bytes())) for n, p in entries]
        for key, value in [
            ('ZOD_FILES', len(entries)),
            ('ZOD_NAMES_SHA256', pack.digest(pack.canonical(names))),
            ('ZOD_CONTENT_SHA256', pack.digest(pack.canonical(content))),
        ]:
            fixture_pin = patch.object(pack, key, value)
            fixture_pin.start()
            self.addCleanup(fixture_pin.stop)
        return zod

    def test_allowlisted_plugin_is_deterministic_and_excludes_local_files(self):
        plugin = self.root / 'plugins/dsh-agentbridge-workbench'
        (plugin / '.env').write_text('MUST_NOT_PACKAGE')
        (plugin / 'local.txt').write_text('MUST_NOT_PACKAGE')
        (plugin / 'test').mkdir()
        (plugin / 'test/fixture.json').write_text('MUST_NOT_PACKAGE')
        (plugin / 'lib/extra.mjs').write_text('MUST_NOT_PACKAGE')
        output = pack.build('dsh-agentbridge-workbench', self.output)
        before = output.read_bytes()
        self.assertEqual(pack.build('dsh-agentbridge-workbench', self.output).read_bytes(), before)
        with ZipFile(output) as archive:
            self.assertEqual(
                set(archive.namelist()),
                {'dsh-agentbridge-workbench/' + n for n in pack.PLUGIN_FILES['dsh-agentbridge-workbench'] + ('LICENSE',)})
            self.assertFalse(any(b'MUST_NOT_PACKAGE' in archive.read(n) for n in archive.namelist()))

    def test_symlink_runtime_file_refused(self):
        plugin = self.root / 'plugins/dsh-agentbridge-workbench'
        source = self.root / 'outside.txt'
        source.write_text('fixture')
        target = plugin / 'client.js'
        target.unlink()
        try:
            target.symlink_to(source)
        except OSError:
            self.skipTest('Symlinks unavailable')
        with self.assertRaises(ValueError):
            pack.build('dsh-agentbridge-workbench', self.output)

    def test_exact_vendor_inventory_before_content_and_no_bad_overwrite(self):
        vendor = self.vendor()
        output = pack.build('opendesk-agentbridge-workbench', self.output, vendor)
        before = output.read_bytes()
        (vendor / '.env').write_text('fixture unexpected secret')
        with self.assertRaisesRegex(ValueError, 'inventory differs'):
            pack.build('opendesk-agentbridge-workbench', self.output, vendor)
        self.assertEqual(output.read_bytes(), before)
        (vendor / '.env').unlink()
        (vendor / 'index.js').write_text('changed bytes')
        with self.assertRaisesRegex(ValueError, 'contents differ'):
            pack.build('opendesk-agentbridge-workbench', self.output, vendor)
        self.assertEqual(output.read_bytes(), before)
        with ZipFile(output) as archive:
            self.assertIn('opendesk-agentbridge-workbench/node_modules/zod/LICENSE', archive.namelist())
            self.assertIn('opendesk-agentbridge-workbench/node_modules/zod/index.js', archive.namelist())

    def test_atomic_write_failure_does_not_replace_previous_zip(self):
        output = pack.build('dsh-agentbridge-workbench', self.output)
        before = output.read_bytes()
        with patch.object(pack, 'add', side_effect=OSError('fixture write failure')):
            with self.assertRaises(OSError):
                pack.build('dsh-agentbridge-workbench', self.output)
        self.assertEqual(output.read_bytes(), before)
        self.assertEqual(list(self.output.iterdir()), [output])


if __name__ == '__main__':
    unittest.main(verbosity=2)
