import subprocess
import unittest
from unittest.mock import patch

from tools.release_version import choose, merged_pr_for_push, reserve

REPO = 'capz/DolphinDotnet-Tooling'


def merged(title, *labels):
    return {'title': title, 'labels': [{'name': item} for item in labels],
            'merged': True, 'merge_commit_sha': 'a' * 40,
            'base': {'ref': 'main', 'repo': {'full_name': REPO}}}


def tag(version, commit='b'):
    return {'name': version, 'commit': {'sha': commit * 40}}


class VersionTests(unittest.TestCase):
    @patch('tools.release_version.time.sleep')
    @patch('tools.release_version.api')
    def test_push_resolves_the_exact_merged_pr_after_indexing(self, api, sleep):
        pr = dict(merged('Add camera'), number=17, merged_at='2026-01-01')
        api.side_effect = [[], [dict(pr, merged_at=None), pr], pr]
        self.assertEqual(merged_pr_for_push(REPO, 'a' * 40), pr)
        api.assert_called_with('repos/capz/DolphinDotnet-Tooling/pulls/17')
        sleep.assert_called_once()

    @patch('tools.release_version.time.sleep')
    @patch('tools.release_version.api')
    def test_direct_push_or_unrelated_merge_is_skipped(self, api, sleep):
        pr = dict(merged('Fix camera'), number=17, merged_at='2026-01-01')
        api.return_value = [dict(pr, merged_at=None), dict(pr, base={'ref': 'dev'}),
                            dict(pr, merge_commit_sha='b' * 40)]
        self.assertIsNone(merged_pr_for_push(REPO, 'a' * 40))

    def test_feature_releases_reset_fixes(self):
        self.assertEqual(choose([], merged('Add Texel GX for Windows')), ('0.2.0', False))
        for title in ['feat(uv): rotate', 'Support another file format', 'refactor!: change API']:
            self.assertEqual(choose([tag('0.4.12')], merged(title)), ('0.5.0', False))

    def test_numeric_order_and_maintenance(self):
        tags = [tag('0.9.9'), tag('0.9.10'), tag('0.9.33-beta'), tag('1.0.0'), tag('test')]
        for title in ['Fix UV rotation', 'chore: update compiler', 'docs: explain LODs']:
            self.assertEqual(choose(tags, merged(title)), ('0.9.11', False))
        self.assertEqual(choose([tag('0.10.0'), *tags], merged('Fix')), ('0.10.1', False))

    def test_labels_take_precedence(self):
        self.assertEqual(choose([], merged('Add a regression test', 'bug')), ('0.1.2', False))
        self.assertEqual(choose([], merged('UV tools', 'Enhancement')), ('0.2.0', False))

    @patch('tools.release_version.api')
    def test_only_merged_main_prs_can_claim_tags(self, api):
        for pr in [dict(merged('Add'), merged=False), dict(merged('Fix'), base={'ref': 'dev'})]:
            with self.assertRaises(ValueError):
                reserve(REPO, pr)
        api.assert_not_called()

    @patch('tools.release_version.api', return_value=[[tag('0.6.1')], [tag('0.3.0', 'a')]])
    def test_rerun_reuses_original_version_even_after_later_releases(self, api):
        self.assertEqual(reserve(REPO, merged('Fix something')), '0.3.0')
        api.assert_called_once()

    @patch('tools.release_version.time.sleep')
    @patch('tools.release_version.api')
    def test_simultaneous_merges_retry_the_next_version(self, api, sleep):
        api.side_effect = [[[]], subprocess.CalledProcessError(1, 'gh'), [[tag('0.2.0')]], {}]
        self.assertEqual(reserve(REPO, merged('feat: new format')), '0.3.0')
        self.assertIn('ref=refs/tags/0.3.0', api.call_args.args)
        self.assertIn('sha=' + 'a' * 40, api.call_args.args)
