#!/usr/bin/env python3
"""Read-only local intake inventory. Emits metadata and counts, never source values/users."""
import argparse
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path


def inventory(root):
    files = []
    for path in sorted(root.rglob('*')):
        if not path.is_file() or path.suffix not in ('.csv', '.json'):
            continue
        data = path.read_bytes()
        entry = {'path': path.relative_to(root).as_posix(), 'sha256': hashlib.sha256(data).hexdigest(),
                 'bytes': len(data), 'status': 'local-input-only', 'rights': 'not-established-by-file'}
        if path.suffix == '.csv':
            with path.open(encoding='utf-8-sig', newline='') as stream:
                reader = csv.reader(stream)
                headers = next(reader, [])
                entry['columns'] = headers
                entry['duplicateHeaders'] = sorted(key for key, count in Counter(headers).items() if count > 1)
                entry['records'] = 0
                entry['malformedRows'] = 0
                for row in reader:
                    entry['records'] += 1
                    entry['malformedRows'] += len(row) != len(headers)
        else:
            rows = json.loads(data)
            entry['records'] = len(rows) if isinstance(rows, list) else None
            entry['shape'] = 'array' if isinstance(rows, list) else 'object'
        files.append(entry)
    return {'schemaVersion': 1, 'activation': 'blocked-pending-rights-and-review', 'files': files,
            'requirements': ['Written permission scoped to dataset/edition and file digest',
                             'Confirmed nutrition basis, units, preparation and review',
                             'Separate permissions and explicit ID mappings for recipes and retail prices',
                             'Ratings origin and privacy review before using user identifiers']}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[2] / 'database' / 'data')
    args = parser.parse_args()
    if not args.root.is_dir():
        parser.error('Database input directory does not exist')
    print(json.dumps(inventory(args.root), ensure_ascii=False, indent=2))
