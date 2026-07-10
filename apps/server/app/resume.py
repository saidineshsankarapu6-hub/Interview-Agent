"""Resume file -> plain text extraction (PDF, DOCX, TXT)."""

import io

MAX_CHARS = 20000  # plenty for a resume; keeps prompts bounded


def _from_pdf(data: bytes) -> str:
    try:
        from pypdf import PdfReader
    except ImportError as e:  # pragma: no cover
        raise RuntimeError("PDF support needs 'pypdf' (pip install pypdf)") from e
    reader = PdfReader(io.BytesIO(data))
    return "\n".join((page.extract_text() or "") for page in reader.pages)


def _from_docx(data: bytes) -> str:
    try:
        import docx  # python-docx
    except ImportError as e:  # pragma: no cover
        raise RuntimeError("DOCX support needs 'python-docx' (pip install python-docx)") from e
    document = docx.Document(io.BytesIO(data))
    return "\n".join(p.text for p in document.paragraphs)


def extract_text(filename: str, data: bytes) -> str:
    """Extract readable text from an uploaded resume file."""
    name = (filename or "").lower()
    if name.endswith(".pdf"):
        text = _from_pdf(data)
    elif name.endswith(".docx"):
        text = _from_docx(data)
    elif name.endswith(".doc"):
        raise RuntimeError("Legacy .doc isn't supported — please upload a PDF or .docx.")
    else:
        # txt / md / anything else: best-effort decode
        text = data.decode("utf-8", errors="ignore")

    text = "\n".join(line.rstrip() for line in text.splitlines())
    text = text.strip()
    if not text:
        raise RuntimeError("Couldn't read any text from that file. Is it a scanned image?")
    return text[:MAX_CHARS]
