import unittest

from receipt import receipt


class ReceiptTests(unittest.TestCase):
    def test_count(self):
        self.assertEqual(receipt(3), "收到 3 件")
