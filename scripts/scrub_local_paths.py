r"""Release hygiene: rewrite machine-local absolute paths inside the published artifacts.

What this script changes : path strings only.
What it never changes   : numbers, labels, verdicts, scores, table structure, field names.

Rules
  R1  <WORK_ROOT>       the Bonsai working root   (C:\Users\<user>\Documents\AI\Ablation\Bonsai)
  R2  <ABLATION_ROOT>   the parent working root    (C:\Users\<user>\Documents\AI\Ablation)

Both the raw form (single backslash) and the JSON-escaped form (double backslash) are handled.
The script is idempotent: a second run is a no-op.

Usage
  python scripts/scrub_local_paths.py --check     report only, write nothing
  python scripts/scrub_local_paths.py             apply
  python scripts/scrub_local_paths.py --verify    assert no machine-local path is left

Scope and why it is limited to these files
  The pre-registration snapshots (prereg/*_frozen.md, prereg/*_backup.md) and the timestamp
  anchored master report (reports/TECH_REPORT_CN_v5.1.md) are byte frozen: their hashes are
  recorded in the master report and in reports/TIMESTAMP_ANCHOR_v5.1.json, so rewriting them
  would break the integrity chain. They carry drive-root paths only, no user name, and are
  disclosed in reports/PRIVACY_AUDIT.md.
"""
import hashlib
import os
import re
import sys

REL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

ARTIFACTS = [
    "data/stage3/g0_w_out_metrics.json",
    "data/stage4_fu/exp1_summary.json",
    "data/stage4_fu/fixed_pool_activation_only.json",
    "data/stage4_fu/synth_summary.json",
    "reports/FOLLOWUP_REPORT.md",
    "reports/STAGE3_REPORT_v5.0.md",
]

BS = chr(92)
Q = chr(34)
APO = chr(39)

# JSON-escaped form: two literal backslashes at every separator
ESC = re.compile(
    "[A-Za-z]:" + "(?:" + BS + BS + "){2}" + "Users" + "(?:" + BS + BS + "){2}"
    + "[^" + BS + BS + Q + APO + "<>]{1,40}"
    + "(?:" + BS + BS + "){2}" + "Documents" + "(?:" + BS + BS + "){2}"
    + "AI" + "(?:" + BS + BS + "){2}" + "Ablation" + "(?:" + BS + BS + "){2}" + "Bonsai"
)
# raw form: one literal backslash at every separator
RAW = re.compile(
    "[A-Za-z]:" + BS + BS + "Users" + BS + BS + "[^" + BS + BS + Q + APO + "<>]{1,40}"
    + BS + BS + "Documents" + BS + BS + "AI" + BS + BS + "Ablation"
    + "(" + BS + BS + "[A-Za-z0-9_.-]+)?"
)


def scrub(text):
    text = ESC.sub("<WORK_ROOT>", text)
    text = RAW.sub(lambda m: "<WORK_ROOT>" if m.group(1) else "<ABLATION_ROOT>", text)
    return text


def sha256(path):
    return hashlib.sha256(open(path, "rb").read()).hexdigest()


def main():
    mode = "apply"
    for a in sys.argv[1:]:
        if a in ("--check", "--verify"):
            mode = a[2:]
    bad = 0
    for rel in ARTIFACTS:
        p = os.path.join(REL, rel.replace("/", os.sep))
        before = open(p, encoding="utf-8", newline="").read()
        after = scrub(before)
        changed = before != after
        if mode == "check":
            print("%-46s %s" % (rel, "WOULD CHANGE" if changed else "clean"))
        elif mode == "verify":
            if changed:
                bad += 1
                print("%-46s STILL HAS A MACHINE-LOCAL PATH" % rel)
        else:
            if changed:
                with open(p, "w", encoding="utf-8", newline="") as f:
                    f.write(after)
                print("%-46s scrubbed  sha256=%s" % (rel, sha256(p)[:16]))
            else:
                print("%-46s already clean" % rel)
    if mode == "verify":
        print("verify: %d artifact(s) still carry a machine-local path" % bad)
        sys.exit(1 if bad else 0)
    return 0


if __name__ == "__main__":
    sys.exit(main())
