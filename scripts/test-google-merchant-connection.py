import importlib.util
import pathlib
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("verify", pathlib.Path(__file__).with_name("verify-google-merchant-connection.py"))
verify = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)


class TestMerchant(unittest.TestCase):
    def setUp(self):
        self.data = [("1", ("compatible", "toner", "ads-set", "oem-canon-crg075", "free")),
                     ("2", ("compatible", "toner", "ads-premium", "oem-canon-crg729", "free")),
                     ("3", ("compatible", "toner", "ads-standard", "oem-canon-crg731", "free")),
                     ("4", ("original", "toner", "organic-only", "oem-organic", "paid"))]
        self.xml = self.make_xml(self.data)
        self.source = {"name": verify.SOURCE, "dataSourceId": verify.SOURCE_ID,
                       "primaryProductDataSource": {"contentLanguage": "sk", "feedLabel": "SK", "countries": ["SK"]},
                       "fileInput": {"fileInputType": "FETCH", "fetchSettings": {"fetchUri": verify.FEED}}}
        self.upload = {"dataSourceId": verify.SOURCE_ID, "processingState": "SUCCEEDED", "itemsTotal": "4", "uploadTime": "2026-12-20T13:04:00Z"}
        self.rows = [self.product(sku, labels) for sku, labels in self.data]

    def make_xml(self, data):
        items = "".join("<item><g:id>" + sku + "</g:id>" + "".join(f"<g:custom_label_{i}>{label}</g:custom_label_{i}>" for i, label in enumerate(labels)) + "</item>" for sku, labels in data)
        return ('<rss xmlns:g="http://base.google.com/ns/1.0"><channel>' + items + '</channel></rss>').encode()

    def product(self, sku, labels, source=verify.SOURCE):
        return {"contentLanguage": "sk", "feedLabel": "SK", "offerId": sku, "dataSource": source,
                "productAttributes": {f"customLabel{i}": value for i, value in enumerate(labels)}}

    def get(self, path):
        if path.endswith("/fileUploads/latest"):
            return self.upload
        if path.endswith("/" + verify.SOURCE_ID):
            return self.source
        if "/dataSources?" in path:
            return {"dataSources": [self.source]}
        if "pageToken=next" in path:
            return {"products": self.rows[2:]}
        if "/products?" in path:
            return {"products": self.rows[:2], "nextPageToken": "next"}
        raise AssertionError(path)

    def report(self):
        return verify.reconcile(self.get, self.xml, lambda: self.xml)

    def test_exact_pagination_and_no_ads_claim(self):
        r = self.report()
        self.assertTrue(r["merchantSyncVerified"])
        self.assertEqual(r["xmlPaid"], 3)
        self.assertEqual(r["merchantAllProducts"], 4)
        self.assertFalse(r["adsSyncVerified"])
        self.assertFalse(r["oemPilotActivated"])

    def test_label_mismatch(self):
        self.rows[1]["productAttributes"].pop("customLabel3")
        r = self.report()
        self.assertEqual(r["mismatchByLabel"], [0, 0, 0, 1, 0])
        self.assertFalse(r["merchantSyncVerified"])

    def test_missing_extra(self):
        self.rows[1]["offerId"] = "55"
        r = self.report()
        self.assertEqual((r["missingSample"], r["extraSample"]), (["2"], ["55"]))
        self.assertFalse(r["merchantSyncVerified"])

    def test_duplicate(self):
        self.rows.append(self.rows[1])
        with self.assertRaises(verify.GuardError):
            self.report()

    def test_other_sources_and_limit(self):
        self.rows.append(self.product("55", self.data[0][1], "accounts/9068319/dataSources/123"))
        self.assertIn("unexpected_source_or_overlap", self.report()["blocks"])
        with patch.object(verify, "CAP", 3):
            self.assertIn("custom_label_cap", self.report()["blocks"])

    def test_wrong_source(self):
        self.source["fileInput"]["fetchSettings"]["fetchUri"] = "https://different.example/feed"
        with self.assertRaises(verify.GuardError):
            self.report()

    def test_still_processing(self):
        self.upload["processingState"] = "IN_PROGRESS"
        self.assertIn("upload_not_confirmed", self.report()["blocks"])

    def test_upload_error(self):
        self.upload["issues"] = [{"severity": "ERROR"}]
        self.assertIn("upload_errors", self.report()["blocks"])

    def test_feed_changed(self):
        with self.assertRaises(verify.GuardError):
            verify.reconcile(self.get, self.xml, lambda: self.xml + b"\n")

    def test_repeated_token(self):
        with self.assertRaises(verify.GuardError):
            list(verify.page_all(lambda _: {"nextPageToken": "same"}, "/test", "products", 250))

    def test_invalid_xml(self):
        with self.assertRaises(verify.GuardError):
            verify.labels_xml(self.make_xml(self.data + [self.data[0]]))
        with self.assertRaises(verify.GuardError):
            verify.labels_xml(b'<!DOCTYPE rss><rss/>')

    def test_token_not_sent_to_public_or_other_host(self):
        with self.assertRaises(verify.GuardError):
            verify.read_url(verify.FEED, "SECRET")
        with self.assertRaises(verify.GuardError):
            verify.read_url("https://merchantapi.googleapis.com.example/abc", "SECRET")


if __name__ == "__main__":
    unittest.main(verbosity=2)
