"""Read-only Merchant API v1 reconciliation. Never changes products or sources."""
import collections
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

ACCOUNT = "9068319"
SOURCE_ID = "184359826"
SOURCE = f"accounts/{ACCOUNT}/dataSources/{SOURCE_ID}"
API = "https://merchantapi.googleapis.com"
FEED = "https://www.tonerymaxim.sk/merchant-feed.xml"
NS = "{http://base.google.com/ns/1.0}"
CAP = 800
PAID = {"ads-set", "ads-premium", "ads-standard"}
KNOWN_OTHER = {f"accounts/{ACCOUNT}/dataSources/10430205350"}
LIMIT = 48 * 1024 * 1024


class GuardError(Exception):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def read_url(url, token=None):
    if token and not url.startswith(API + "/"):
        raise GuardError("Unexpected authenticated endpoint.")
    if not token and url != FEED:
        raise GuardError("Unexpected public endpoint.")
    headers = {"Accept": "application/json" if token else "application/xml",
               "Cache-Control": "no-cache", "User-Agent": "ToneryMAXIM-Merchant-Verify/1.0"}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=45) as res:
            data = res.read(LIMIT + 1)
            if res.status != 200 or len(data) > LIMIT:
                raise GuardError("Invalid response status or size.")
            return data
    except urllib.error.HTTPError as error:
        # Never print an upstream response body, URL query, token or headers.
        raise GuardError(f"HTTP {error.code} from {'Merchant API' if token else 'XML feed'}.") from None
    except (OSError, urllib.error.URLError):
        raise GuardError("Network error or timeout.") from None


def labels_xml(data):
    if b"<!DOCTYPE" in data.upper() or b"<!ENTITY" in data.upper():
        raise GuardError("Unexpected XML declarations.")
    root = ET.fromstring(data)
    result = {}
    for item in root.findall("./channel/item"):
        sku = item.findtext(NS + "id", "").strip()
        if not sku or sku in result:
            raise GuardError("Missing or repeated XML ID.")
        labels = tuple(item.findtext(NS + f"custom_label_{i}", "").strip() for i in range(5))
        if not all(labels) or labels[2] not in PAID | {"organic-only"}:
            raise GuardError("Missing or unknown XML custom label.")
        result[sku] = labels
    if not result or set(v[2] for v in result.values() if v[2] in PAID) != PAID:
        raise GuardError("XML does not contain expected paid selection.")
    return result


def page_all(get, path, key, page_size):
    seen = set()
    token = ""
    for _ in range(100):
        params = {"pageSize": page_size}
        if token:
            params["pageToken"] = token
        page = get(path + "?" + urllib.parse.urlencode(params))
        items = page.get(key, [])
        if not isinstance(items, list):
            raise GuardError("Invalid list response.")
        yield from items
        token = page.get("nextPageToken", "")
        if not token:
            return
        if not isinstance(token, str) or token in seen:
            raise GuardError("Repeated or invalid page token.")
        seen.add(token)
    raise GuardError("Pagination limit exceeded.")


def count_labels(rows):
    return [len({labels[i] for labels in rows if labels[i]}) for i in range(5)]


def reconcile(get, feed_data, feed_after):
    xml = labels_xml(feed_data)
    path = "/datasources/v1/" + SOURCE
    source = get(path)
    primary = source.get("primaryProductDataSource", {})
    file_input = source.get("fileInput", {})
    if (source.get("name") != SOURCE or str(source.get("dataSourceId")) != SOURCE_ID
            or primary.get("contentLanguage") != "sk" or primary.get("feedLabel") != "SK"
            or primary.get("countries") != ["SK"] or primary.get("legacyLocal", False)
            or file_input.get("fileInputType") != "FETCH"
            or file_input.get("fetchSettings", {}).get("fetchUri") != FEED):
        raise GuardError("Source identity, country, language or URL mismatch.")
    sources = list(page_all(get, f"/datasources/v1/accounts/{ACCOUNT}/dataSources", "dataSources", 100))
    source_names = [s.get("name") for s in sources]
    if (not all(isinstance(name, str) and re.fullmatch(rf"accounts/{ACCOUNT}/dataSources/[0-9]+", name) for name in source_names)
            or SOURCE not in source_names or len(source_names) != len(set(source_names))):
        raise GuardError("Source list identity mismatch.")
    upload = get(path + "/fileUploads/latest")
    if upload.get("dataSourceId") != SOURCE_ID:
        raise GuardError("Upload belongs to another source.")
    rows = list(page_all(get, f"/products/v1/accounts/{ACCOUNT}/products", "products", 250))
    main, all_labels, seen, other_sources, other_ids = {}, [], set(), collections.Counter(), set()
    other_paid = 0
    for product in rows:
        identity = (product.get("contentLanguage"), product.get("feedLabel"), product.get("offerId"),
                    bool(product.get("legacyLocal", False)))
        if not all(isinstance(v, str) and v for v in identity[:3]) or identity in seen:
            raise GuardError("Missing or repeated Merchant product identity.")
        seen.add(identity)
        attrs = product.get("productAttributes", {})
        labels = tuple(attrs.get(f"customLabel{i}", "") for i in range(5))
        if not all(isinstance(label, str) for label in labels):
            raise GuardError("Unexpected Merchant custom label type.")
        all_labels.append(labels)
        source_name = product.get("dataSource")
        if not isinstance(source_name, str) or not re.fullmatch(rf"accounts/{ACCOUNT}/dataSources/[0-9]+", source_name):
            raise GuardError("Invalid Merchant product source.")
        if source_name != SOURCE:
            other_sources[source_name] += 1
            other_paid += labels[2] in PAID
            if identity[0:2] == ("sk", "SK") and identity[2] in xml:
                other_ids.add(identity[2])
            continue
        if identity[0:2] != ("sk", "SK") or identity[3] or identity[2] in main:
            raise GuardError("Wrong language, feed label or duplicate main-source ID.")
        main[identity[2]] = labels
    after = get(path + "/fileUploads/latest")
    latest = feed_after()
    # Read twice to reject snapshots that changed during pagination.
    if upload != after or hashlib.sha256(feed_data).digest() != hashlib.sha256(latest).digest():
        raise GuardError("XML or Merchant upload changed during the scan; retry later.")
    missing, extra = sorted(xml.keys() - main.keys()), sorted(main.keys() - xml.keys())
    diffs = [(sku, [i for i in range(5) if xml[sku][i] != main[sku][i]])
             for sku in sorted(xml.keys() & main.keys()) if xml[sku] != main[sku]]
    xml_counts = count_labels(xml.values())
    merchant_counts = count_labels(all_labels)
    paid = sum(labels[2] in PAID for labels in xml.values())
    merchant_paid = sum(labels[2] in PAID for labels in main.values())
    blocks = []
    if upload.get("processingState") != "SUCCEEDED" or str(upload.get("itemsTotal")) != str(len(xml)) or not upload.get("uploadTime"):
        blocks.append("upload_not_confirmed")
    if any(issue.get("severity") == "ERROR" for issue in upload.get("issues", [])):
        blocks.append("upload_errors")
    if missing or extra or diffs or paid != merchant_paid:
        blocks.append("id_or_label_mismatch")
    if max(xml_counts) >= CAP or max(merchant_counts) >= CAP:
        blocks.append("custom_label_cap")
    if other_ids or other_paid or set(other_sources) - KNOWN_OTHER:
        blocks.append("unexpected_source_or_overlap")
    return {"checkedAt": datetime.now(timezone.utc).isoformat(), "account": ACCOUNT, "source": SOURCE_ID,
            "upload": {k: upload.get(k) for k in ("processingState", "uploadTime", "itemsTotal", "itemsCreated", "itemsUpdated")},
            "uploadIssueCounts": dict(collections.Counter(issue.get("severity", "UNKNOWN") for issue in upload.get("issues", []))),
            "xmlSha256": hashlib.sha256(feed_data).hexdigest(),
            "xmlProducts": len(xml), "merchantAllProducts": len(rows), "merchantSourceProducts": len(main),
            "xmlPaid": paid, "merchantSourcePaidLabels": merchant_paid, "xmlUniqueLabels": xml_counts,
            "merchantAccountUniqueLabels": merchant_counts, "otherProductSources": dict(other_sources),
            "sources": sorted(source_names), "missingTotal": len(missing), "extraTotal": len(extra),
            "mismatchTotal": len(diffs), "mismatchByLabel": [sum(i in indexes for _, indexes in diffs) for i in range(5)],
            "missingSample": missing[:25], "extraSample": extra[:25], "mismatchSample": diffs[:25],
            "overlapTotal": len(other_ids), "otherSourcePaidLabels": other_paid, "blocks": blocks, "merchantSyncVerified": not blocks,
            "adsSyncVerified": False, "oemPilotActivated": False}


def main():
    token = os.environ.get("MERCHANT_ACCESS_TOKEN", "")
    if not token:
        raise GuardError("Missing short-lived Merchant access token.")
    def get(path):
        return json.loads(read_url(API + path, token))
    report = reconcile(get, read_url(FEED), lambda: read_url(FEED))
    print(json.dumps(report, indent=2, ensure_ascii=True))
    return 0 if report["merchantSyncVerified"] else 2


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (GuardError, ET.ParseError, json.JSONDecodeError, TypeError, KeyError, ValueError, AttributeError) as error:
        print("Merchant verification stopped: " + (str(error) if isinstance(error, GuardError) else "invalid data"), file=sys.stderr)
        sys.exit(1)
