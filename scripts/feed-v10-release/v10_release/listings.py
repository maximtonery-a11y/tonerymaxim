"""One-time, offline split of the private SK policy. No publication or network."""
import argparse
import json
import re
import tempfile
from pathlib import Path

from shadow_worker import cycle
from woo_snapshot import LISTING_KEYS, split_listing, validate_bridge
from .abix import atomic, json_bytes, private_dir
from .publish import EXTRA_FILES, FILES, review, sha


def split_policy(config):
    """Move shared display defaults out of historical Google settings exactly once."""
    for card in config["registry"].values():
        seed, google = split_listing(card)
        if seed is not None and "listing" not in card:
            card["listing"] = seed
            card["google"] = {k: v for k, v in google.items() if k not in LISTING_KEYS}
    return config


def baseline(group, files, manifest):
    pointer = json.loads((group / "current-release.json").read_text())
    name = pointer["directory"]
    if (not re.fullmatch("release-[a-f0-9]{64}", name)
            or name[8:] != pointer["review_sha256"]
            or pointer["woo_manifest_sha256"] != manifest
            or sha(group / name / "review.json") != name[8:]):
        raise ValueError("Current release not bound to this generation")
    for filename in files:
        if sha(group / name / filename) != pointer["files"][filename]:
            raise ValueError("Published file integrity mismatch")
    return group / name


def verify(woo, inputs, state, target):
    """Use only the original read-only inputs. Export a NEW policy after exact parity."""
    private_dir(target.parent)
    if target.exists() or target.is_symlink():
        raise FileExistsError(target)
    manifest = validate_bridge(woo)[3]
    groups = [(state / "releases", FILES), (state / "extra-releases", EXTRA_FILES)]
    roots = [baseline(path, files, manifest) for path, files in groups]
    policy, identifiers, photos = [inputs / name for name in
        ("channel-policy.json", "identifier-evidence.json", "photo-evidence.json")]
    originals = [sha(f) for f in (policy, identifiers, photos)]
    config = split_policy(json.loads(policy.read_text()))
    counts = {}
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        job = Path(tmp)
        draft = job / "draft.json"
        atomic(draft, json_bytes(config))
        result = cycle(woo, job, draft, identifiers, photos)
        normalized, = (job / "normalized").iterdir()
        for (group, files), active in zip(groups, roots):
            checked = review(job / "previews", None, normalized, active, files=files)
            if checked["woo_manifest_sha256"] != manifest or checked["source_manifest_sha256"] != result["source_manifest_sha256"]:
                raise ValueError("Generation changed during comparison")
            for name, info in checked["channels"].items():
                if info["candidate_sha256"] != info["baseline_sha256"]:
                    raise ValueError("Unexpected content difference in " + name)
                counts[name] = info["after"]
        if (validate_bridge(woo)[3] != manifest or originals != [sha(f) for f in (policy, identifiers, photos)]
                or roots != [baseline(path, files, manifest) for path, files in groups]):
            raise ValueError("Inputs or releases changed during comparison")
        with target.open("xb") as output:
            output.write(draft.read_bytes())
    return {"unchanged": counts, "shared": sum("listing" in c for c in config["registry"].values())}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("woo", "inputs", "state", "target"):
        parser.add_argument("--" + key, type=Path, required=True)
    print(json.dumps(verify(**vars(parser.parse_args()))))
