#!/usr/bin/env python3
"""Produce deterministic offline native plugin candidate ZIPs, without publishing.

Only the reviewed plugin runtime/documentation files and the verified public
Zod 4.2.1 distribution are included. No user profiles, secrets or test data.
"""
import argparse
import hashlib
import json
import os
import tempfile
from pathlib import Path, PurePosixPath
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
# Explicitly enumerate the current runtime files instead of packaging everything
# placed in (or ignored by Git inside) the plugin's working directory.
PLUGIN_FILES = {
    'dsh-agentbridge-workbench': (
        'README.md', 'client.js', 'cordis.patch.yml', 'index.mjs',
        'lib/workbench.mjs', 'package.json',
    ),
    'opendesk-agentbridge-workbench': (
        'README.md', 'index.mjs', 'lib/transport.mjs', 'lib/workbench.mjs',
        'opendesk.plugin.json', 'package.json',
    ),
}
# Canonical full tree digests for exact public Zod 4.2.1. The file names and
# file hashes independently match the previously verified preview.5 package.
# Refuse a changed tree before reading any unexpected file's contents.
ZOD_VERSION = '4.2.1'
ZOD_FILES = 681
ZOD_NAMES_SHA256 = 'b794feec3e56449fc663a7a18fd5f399415024ed30dec9d649e16e053a79a7e0'
ZOD_CONTENT_SHA256 = '94c0437953a09808967585bd8ba95678d4955366142052c8324bfd148a912940'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def canonical(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()


def regular(root, relative):
    path = root / relative
    # Reject symlink escapes in any component, not just the final file.
    if path.resolve() != root.resolve() / relative or not path.is_file():
        raise ValueError('Not a regular in-tree package file: ' + str(relative))
    if path.is_symlink():
        raise ValueError('Symlink package file: ' + str(relative))
    # Resolve equality also catches parent links to a different tree; reject
    # same-path aliases explicitly as well.
    for prefix in path.relative_to(root).parents:
        if prefix != Path('.') and (root / prefix).is_symlink():
            raise ValueError('Symlink package directory: ' + str(prefix))
    return path


def validate_zod(root):
    if not root.is_dir() or root.is_symlink():
        raise ValueError('Expected a real installed Zod directory')
    entries = sorted(root.rglob('*'), key=lambda p: p.relative_to(root).as_posix())
    if any(p.is_symlink() or not (p.is_file() or p.is_dir()) for p in entries):
        raise ValueError('Unexpected symlink or special file in Zod distribution')
    files = [(p.relative_to(root).as_posix(), p) for p in entries if p.is_file()]
    names = [name for name, _ in files]
    if len(names) != ZOD_FILES or digest(canonical(names)) != ZOD_NAMES_SHA256:
        raise ValueError('Zod file inventory differs from pinned public package; no unexpected file has been read')
    vendor = json.loads((root / 'package.json').read_text())
    if vendor.get('name') != 'zod' or vendor.get('version') != ZOD_VERSION:
        raise ValueError('Expected exact Zod 4.2.1 dependency')
    verified = [(name, p.read_bytes()) for name, p in files]
    hashes = [(name, digest(data)) for name, data in verified]
    if digest(canonical(hashes)) != ZOD_CONTENT_SHA256:
        raise ValueError('Zod file contents differ from pinned public package')
    # Preserve the previous verified ZIP's POSIX component ordering.
    return sorted(verified, key=lambda item: PurePosixPath(item[0]))


def add(z, data, dest):
    info = ZipInfo(str(dest).replace('\\', '/'), date_time=(1980, 1, 1, 0, 0, 0))
    info.compress_type = ZIP_DEFLATED
    info.external_attr = 0o100644 << 16
    z.writestr(info, data)


def build(name, out, zod=None):
    source = ROOT / 'plugins' / name
    files = [(rel, regular(source, Path(rel)).read_bytes()) for rel in sorted(PLUGIN_FILES[name])]
    license_bytes = regular(ROOT, Path('LICENSE')).read_bytes()
    package = json.loads(dict(files)['package.json'])
    version = package['version']
    if package.get('name') != name or not isinstance(version, str) or not version or any(
        c not in '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.-+' for c in version
    ):
        raise ValueError('Invalid native plugin package identity')
    target = out / f'{name}-{version}-offline.zip'
    prefix = Path(name)
    vendor = []
    if name == 'opendesk-agentbridge-workbench':
        if zod is None or package.get('dependencies', {}).get('zod') != ZOD_VERSION:
            raise ValueError('OpenDesk offline pack requires the pinned Zod distribution')
        vendor = validate_zod(zod)
    elif zod is not None:
        raise ValueError('Unexpected dependency directory for DSH')
    out.mkdir(parents=True, exist_ok=True)
    # Publish the finished file atomically in the requested output directory;
    # a rejected vendor input never truncates an existing verified artifact.
    fd, temporary = tempfile.mkstemp(prefix='.' + target.name, suffix='.tmp', dir=out)
    os.close(fd)
    try:
        with ZipFile(temporary, 'w', ZIP_DEFLATED) as archive:
            for rel, data in files:
                add(archive, data, prefix / rel)
            add(archive, license_bytes, prefix / 'LICENSE')
            for rel, data in vendor:
                add(archive, data, prefix / 'node_modules' / 'zod' / rel)
        os.replace(temporary, target)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    return target


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--zod-dir', type=Path, required=True)
    a = parser.parse_args()
    try:
        # Preflight vendor before writing either output.
        validate_zod(a.zod_dir)
        targets = [build('dsh-agentbridge-workbench', a.output), build('opendesk-agentbridge-workbench', a.output, a.zod_dir)]
    except (ValueError, OSError, KeyError) as error:
        parser.exit(2, 'Packaging refused: ' + str(error) + '\n')
    for p in targets:
        print(f'{digest(p.read_bytes())}  {p}')


if __name__ == '__main__':
    main()
