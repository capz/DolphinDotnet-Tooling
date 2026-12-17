"""Allocate one immutable 0.update.bugfix tag per merged PR, including retries."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

# The initial checkout shipped as a 0.1.1 development build.
BASELINE = (0, 1, 1)
VERSION = re.compile(r'0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)')
FEATURE = re.compile(r'^(?:feat|feature|add|adds|implement|introduce|enable|support|new|enhance|redesign)\b', re.I)


def is_update(pr):
    labels = {item['name'].strip().lower() for item in pr['labels']}
    if labels & {'feature', 'enhancement', 'breaking change', 'release:update'}:
        return True
    if labels & {'bug', 'bugfix', 'release:bugfix'}:
        return False
    title = pr['title'].strip()
    return bool(FEATURE.match(title) or re.match(r'^\w+(?:\([^)]*\))?!:', title))


def choose(tags, pr):
    current = BASELINE
    for tag in tags:
        name = tag['name']
        if not VERSION.fullmatch(name):
            continue
        if tag['commit']['sha'] == pr['merge_commit_sha']:
            return name, True
        current = max(current, tuple(map(int, name.split('.'))))
    _, update, fix = current
    return (f'0.{update + 1}.0' if is_update(pr) else f'0.{update}.{fix + 1}'), False


def api(*args):
    return json.loads(subprocess.check_output(['gh', 'api', *args]))


def merged_pr_for_push(repo, sha):
    # GitHub reports the resulting commit for merge, squash and rebase merges.
    # Association alone is insufficient: a direct push can be part of a PR.
    # Allow for a short delay while GitHub indexes the merge.
    for delay in (0, 2, 4, 8, 16):
        if delay:
            time.sleep(delay)
        for candidate in api(f'repos/{repo}/commits/{sha}/pulls?per_page=100'):
            if (candidate['base']['ref'] == 'main' and candidate['merged_at']
                    and candidate['merge_commit_sha'] == sha):
                pr = api(f"repos/{repo}/pulls/{candidate['number']}")
                if pr['merged'] and pr['merge_commit_sha'] == sha:
                    return pr
    return None


def reserve(repo, pr):
    if not (pr.get('merged') and pr['base']['ref'] == 'main' and
            pr['base']['repo']['full_name'] == repo and
            re.fullmatch('[a-f0-9]{40}', pr['merge_commit_sha'])):
        raise ValueError('Only a PR merged into this repository’s main branch can be released.')
    # GitHub rejects an existing ref atomically. Concurrent merges can race
    # without cancelling a queued build or moving an existing release tag.
    for attempt in range(5):
        pages = api(f'repos/{repo}/tags?per_page=100', '--paginate', '--slurp')
        version, claimed = choose((tag for page in pages for tag in page), pr)
        if claimed:
            return version
        try:
            api(f'repos/{repo}/git/refs', '-X', 'POST', '-f', 'ref=refs/tags/' + version,
                '-f', 'sha=' + pr['merge_commit_sha'])
            return version
        except subprocess.CalledProcessError:
            if attempt == 4:
                raise
            time.sleep(2 ** attempt)


if __name__ == '__main__':
    repo = os.environ['GITHUB_REPOSITORY']
    event = json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_bytes())
    if os.environ['GITHUB_EVENT_NAME'] == 'workflow_dispatch':
        number = int(event['inputs']['pr'])
        pr = api(f'repos/{repo}/pulls/{number}')
    else:
        pr = merged_pr_for_push(repo, os.environ['GITHUB_SHA'])
        if pr is None:
            print('No matching merged PR for this push to main. Skipping release.')
            sys.exit(0)
    version = reserve(repo, pr)
    print(f"PR #{pr['number']} → TexelDolphin {version}")
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as out:
        print(f"version={version}\nsha={pr['merge_commit_sha']}\npr={pr['number']}", file=out)
