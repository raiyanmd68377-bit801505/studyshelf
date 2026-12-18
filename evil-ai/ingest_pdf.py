"""Extract readable PDF pages and send them to the protected EVIL AI ingestion API.

Usage:
  python evil-ai/ingest_pdf.py "Science.pdf" ^
    --api https://studyshelf-8el.pages.dev ^
    --document-id studyshelf-science-scan-v1 ^
    --title "Class 9 Science — StudyShelf scan" ^
    --subject Science ^
    --chapter "Full book"

Set STUDYSHELF_INGEST_SECRET in your environment before running.
This script extracts selectable text only. Scanned pages need OCR/visual review separately.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path
from typing import Any

import fitz
import requests


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Ingest PDF pages into EVIL AI RAG.")
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--api", required=True, help="StudyShelf base URL, without a trailing slash.")
    parser.add_argument("--document-id", required=True)
    parser.add_argument("--title", required=True)
    parser.add_argument("--subject", default="")
    parser.add_argument("--chapter", default="")
    parser.add_argument("--source-url", default="")
    parser.add_argument("--batch-size", type=int, default=20)
    return parser.parse_args()


def extract_pages(pdf_path: Path) -> list[dict[str, Any]]:
    if not pdf_path.is_file():
        raise FileNotFoundError(f"PDF not found: {pdf_path}")

    pages: list[dict[str, Any]] = []
    with fitz.open(pdf_path) as document:
        for index, page in enumerate(document):
            text = page.get_text("text").strip()
            if not text:
                print(f"Page {index + 1}: no selectable text; OCR/visual review is required.", file=sys.stderr)
                continue

            pages.append({
                "pdfPage": index + 1,
                "printedPage": None,
                "text": text
            })

    return pages


def main() -> int:
    args = parse_args()
    secret = os.environ.get("STUDYSHELF_INGEST_SECRET")
    if not secret:
        print("Missing STUDYSHELF_INGEST_SECRET environment variable.", file=sys.stderr)
        return 2
    if not 1 <= args.batch_size <= 40:
        print("--batch-size must be between 1 and 40.", file=sys.stderr)
        return 2

    pages = extract_pages(args.pdf)
    if not pages:
        print("No selectable text found. This PDF needs OCR/visual processing first.", file=sys.stderr)
        return 2

    endpoint = args.api.rstrip("/") + "/api/ingest"
    session = requests.Session()
    headers = {
        "Authorization": f"Bearer {secret}",
        "Content-Type": "application/json"
    }

    total_chunks = 0
    for offset in range(0, len(pages), args.batch_size):
        batch = pages[offset:offset + args.batch_size]
        payload = {
            "documentId": args.document_id,
            "title": args.title,
            "subject": args.subject,
            "chapter": args.chapter,
            "sourceUrl": args.source_url,
            "pages": batch
        }

        response = session.post(endpoint, json=payload, headers=headers, timeout=120)
        try:
            data = response.json()
        except ValueError:
            data = {"message": response.text[:500]}

        if not response.ok and response.status_code != 202:
            raise RuntimeError(
                f"Ingestion failed on PDF pages {batch[0]['pdfPage']}–{batch[-1]['pdfPage']}: "
                f"HTTP {response.status_code}: {data}"
            )

        total_chunks += int(data.get("chunksUpserted", 0))
        print(
            f"Submitted pages {batch[0]['pdfPage']}–{batch[-1]['pdfPage']}; "
            f"chunks upserted: {data.get('chunksUpserted', 0)}"
        )

    print(f"Done. Submitted {len(pages)} text-readable pages and {total_chunks} chunks.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
