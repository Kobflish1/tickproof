#!/usr/bin/env bash
# ==============================================================================
# TickProof Security, Key-Exposure & Direct-Upstream Boundary Scanner (G08/BR-05)
# ==============================================================================
# Scans the repository or clean staging export tree for:
#   1. Committed .env / .env.* / .dev.vars / private key files
#   2. CoinGecko API keys (CG-...), GitHub tokens (gho_/ghp_/github_pat_/ghs_),
#      AWS keys (AKIA...), private key PEM headers, Solana 64-byte JSON keypairs,
#      hardcoded x-cg-pro-api-key / x-cg-demo-api-key / Authorization: Bearer
#      literal values, and BIP-39-like seed phrase assignments
#   3. Dead Jupiter v6 URL (`quote-api.jup.ag/v6`) in production code
#   4. Forbidden direct upstream API calls inside `web/src/` and `web/dist/`
#      (`api.coingecko.com`, `pro-api.coingecko.com`, `api.geckoterminal.com`,
#       `quote-api.jup.ag`, `api.jup.ag`, `lite-api.jup.ag`)
#
# Usage:
#   bash qa/security_scan.sh [TARGET_DIR]
# ==============================================================================
set -euo pipefail

TARGET_DIR="${1:-.}"
TARGET_DIR="$(cd "$TARGET_DIR" && pwd)"

python3 - "$TARGET_DIR" <<'PYEOF'
import os
import re
import sys

root = sys.argv[1]

SKIP_DIRS = {
    "node_modules",
    ".git",
    ".wrangler",
    ".dry-run",
    "__pycache__",
    ".pytest_cache",
    ".vitest",
    "coverage",
}

BINARY_EXTS = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".woff", ".woff2",
    ".ttf", ".eot", ".mp4", ".webm", ".zip", ".tar", ".gz", ".pdf",
}

ALLOWED_ENV_TEMPLATES = {
    "env.example",
    ".env.example",
    ".dev.vars.example",
}

FORBIDDEN_FILES = [
    re.compile(r"^\.env(\..+)?$"),
    re.compile(r"^\.dev\.vars(\..+)?$"),
    re.compile(r".*\.(pem|key|p12|pfx)$", re.I),
    re.compile(r"^id_(rsa|ed25519|ecdsa)$"),
]

# Credential / key patterns scanned across all text files (excluding self)
TOKEN_PATTERNS = [
    ("COINGECKO_API_KEY_LITERAL", re.compile(r"\bCG-[A-Za-z0-9]{16,}\b")),
    ("GITHUB_TOKEN", re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b")),
    ("GITHUB_PAT", re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b")),
    ("AWS_ACCESS_KEY", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("PRIVATE_KEY_PEM", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----")),
    ("BEARER_LITERAL", re.compile(r"Authorization[\"']?\s*[:=]\s*[\"']Bearer\s+[A-Za-z0-9._\-]{20,}[\"']", re.I)),
    ("CG_HEADER_LITERAL", re.compile(r"x-cg-(?:pro|demo)-api-key[\"']?\s*[:=]\s*[\"'][A-Za-z0-9_\-]{12,}[\"']", re.I)),
    ("CG_ENV_ASSIGNED_KEY", re.compile(r"^\s*COINGECKO_(?:PRO|DEMO)_API_KEY\s*=\s*(?![\s\"']*$|[\s\"']*(?:your|placeholder|changeme|<))[A-Za-z0-9_\-]{8,}", re.I)),
    ("JUPITER_ENV_ASSIGNED_KEY", re.compile(r"^\s*JUPITER_API_KEY\s*=\s*(?![\s\"']*$|[\s\"']*(?:your|placeholder|changeme|<))[A-Za-z0-9_\-]{8,}", re.I)),
    ("SEED_PHRASE_ASSIGNMENT", re.compile(r"(?:mnemonic|seed_phrase|recovery_phrase)\s*[:=]\s*[\"'](?:[a-z]+\s+){11,23}[a-z]+[\"']", re.I)),
    ("SOLANA_64B_KEYPAIR_ARRAY", re.compile(r"(?:private|keypair|signer)[^=\n]{0,30}=\s*\[\s*(?:\d{1,3}\s*,\s*){63}\d{1,3}\s*\]", re.I)),
]

JUP_V6_RE = re.compile(r"https?://quote-api\.jup\.ag/v6")

WEB_FORBIDDEN_UPSTREAMS = [
    "api.coingecko.com",
    "pro-api.coingecko.com",
    "api.geckoterminal.com",
    "quote-api.jup.ag",
    "api.jup.ag",
    "lite-api.jup.ag",
]

findings = []
files_scanned = 0

for dirpath, dirnames, filenames in os.walk(root):
    dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
    for fname in sorted(filenames):
        fpath = os.path.join(dirpath, fname)
        rel = os.path.relpath(fpath, root).replace(os.sep, "/")

        if fname not in ALLOWED_ENV_TEMPLATES:
            for pat in FORBIDDEN_FILES:
                if pat.match(fname):
                    findings.append((rel, 0, "FORBIDDEN_CREDENTIAL_FILE", fname))

        ext = os.path.splitext(fname)[1].lower()
        if ext in BINARY_EXTS:
            continue

        if rel in {"qa/security_scan.sh"}:
            continue

        is_qa_script = rel in {
            "qa/playwright_visual_qa.mjs",
            "qa/live_edge_smoke.sh",
            "qa/qa_report.json",
        }

        try:
            with open(fpath, "rb") as fh:
                raw = fh.read()
        except OSError as exc:
            findings.append((rel, 0, "READ_ERROR", str(exc)))
            continue

        if b"\x00" in raw[:4096]:
            continue

        text = raw.decode("utf-8", errors="replace")
        files_scanned += 1
        lines = text.splitlines()

        for idx, line in enumerate(lines, start=1):
            for label, pat in TOKEN_PATTERNS:
                m = pat.search(line)
                if m:
                    val = m.group(0)
                    redacted = val[:6] + "...[REDACTED]" if len(val) > 10 else "[REDACTED]"
                    findings.append((rel, idx, label, redacted))

        if not is_qa_script and not rel.endswith(".md") and "/tests/" not in rel:
            for idx, line in enumerate(lines, start=1):
                if JUP_V6_RE.search(line):
                    findings.append((rel, idx, "DEAD_JUPITER_V6_URL", line.strip()[:100]))

        is_web_prod = (rel.startswith("web/src/") and "/tests/" not in rel) or rel.startswith("web/dist/")
        if is_web_prod:
            for bad_host in WEB_FORBIDDEN_UPSTREAMS:
                if bad_host in text:
                    line_no = 1
                    for idx, line in enumerate(lines, start=1):
                        if bad_host in line:
                            line_no = idx
                            break
                    findings.append((rel, line_no, "WEB_FORBIDDEN_DIRECT_UPSTREAM", bad_host))

print(f"TickProof Security Scan: target={root}")
print(f"Files scanned: {files_scanned} | Findings: {len(findings)}")

if findings:
    for rel, line_no, code, detail in findings:
        print(f"  [FAIL] {rel}:{line_no} ({code}) -> {detail}")
    sys.exit(1)

print("[PASS] 0 credential/key-exposure/upstream-boundary findings.")
sys.exit(0)
PYEOF
