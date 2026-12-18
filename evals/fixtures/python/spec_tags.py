import unittest

from tags import add_tag, import_tags


class Tags(unittest.TestCase):
    def test_add(self):
        tags = []
        self.assertTrue(add_tag(tags, " Rock "))
        self.assertFalse(add_tag(tags, "Rock"))
        self.assertEqual(tags, ["Rock"])

    def test_import(self):
        tags = ["Rock"]
        self.assertEqual(import_tags(tags, ["Jazz", " ", "Jazz", "Pop"]), 2)
        self.assertEqual(tags, ["Rock", "Jazz", "Pop"])
