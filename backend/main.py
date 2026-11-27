import re
import os
from collections import Counter
from io import BytesIO
from math import log, sqrt
from typing import Optional
from uuid import uuid4

from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from google.genai import types
from pydantic import BaseModel, Field
from pypdf import PdfReader
from pypdf.errors import FileNotDecryptedError, PdfReadError

# Load environment variables from the .env file
load_dotenv()

app = FastAPI()

# Allow the React frontend to talk to this FastAPI backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

GEMINI_MODELS = [
    "gemini-3.6-flash",
    "gemini-flash-lite-latest",
    "gemini-3.8-flash",
]

TUTOR_INSTRUCTIONS = (
    "You are a friendly, patient AI Tutor for students. "
    "Always explain things in simple, easy-to-understand English. "
    "Break down difficult topics step by step, and include clear, everyday examples. "
    "Keep your answers helpful and easy to follow. When study-source context is provided, "
    "ground factual claims in it and cite sources using their bracketed numbers. "
    "If the answer is not in the provided sources, say so clearly instead of guessing."
)

MAX_PDF_SIZE = 15 * 1024 * 1024
CHUNK_WORDS = 180
CHUNK_OVERLAP = 35
RETRIEVAL_LIMIT = 4
documents: dict[str, dict] = {}


class ChatMessage(BaseModel):
    sender: str
    text: str


class ChatRequest(BaseModel):
    message: str
    history: list[ChatMessage] = Field(default_factory=list)
    selected_document_ids: list[str] = Field(default_factory=list)


class EvaluationRequest(BaseModel):
    query: str
    relevant_chunk_ids: list[str]
    k: int = 4


def tokenize(text: str) -> list[str]:
    return re.findall(r"\b[a-zA-Z0-9]+\b", text.lower())


def split_into_chunks(text: str, page: int) -> list[dict]:
    words = text.split()
    if not words:
        return []

    chunks = []
    step = CHUNK_WORDS - CHUNK_OVERLAP
    for start in range(0, len(words), step):
        chunk_words = words[start : start + CHUNK_WORDS]
        if not chunk_words:
            break
        chunks.append({"page": page, "text": " ".join(chunk_words)})
        if start + CHUNK_WORDS >= len(words):
            break
    return chunks


def retrieve_chunks(query: str, document_ids: Optional[list[str]] = None, limit: int = RETRIEVAL_LIMIT) -> list[dict]:
    selected = set(document_ids) if document_ids is not None else set(documents)
    candidates = [
        {**chunk, "document_id": document_id, "document_name": document["name"]}
        for document_id, document in documents.items()
        if document_id in selected
        for chunk in document["chunks"]
    ]
    query_terms = set(tokenize(query))
    if not query_terms or not candidates:
        return []

    document_frequency = Counter(
        term
        for candidate in candidates
        for term in set(tokenize(candidate["text"]))
        if term in query_terms
    )
    scored = []
    for candidate in candidates:
        terms = tokenize(candidate["text"])
        frequencies = Counter(terms)
        score = sum(
            (1 + log(frequencies[term])) * log(1 + (len(candidates) + 1) / (document_frequency[term] + 1))
            for term in query_terms
            if frequencies[term]
        ) / sqrt(max(len(terms), 1))
        if score > 0:
            scored.append({**candidate, "score": score})

    return sorted(scored, key=lambda item: item["score"], reverse=True)[:limit]


def hit_rate_at_k(retrieved_ids: list[str], relevant_ids: list[str], k: int) -> float:
    if k <= 0:
        raise ValueError("k must be greater than zero.")
    relevant = set(relevant_ids)
    return float(any(chunk_id in relevant for chunk_id in retrieved_ids[:k]))


def get_gemini_client() -> genai.Client:
    """Create a Gemini client using the API key from backend/.env."""
    load_dotenv(override=True)
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        raise HTTPException(
            status_code=500,
            detail="GEMINI_API_KEY is missing. Please add your real key to backend/.env.",
        )
    return genai.Client(api_key=api_key)


def build_contents(history: list[ChatMessage], user_message: str) -> list[types.Content]:
    """Convert chat history and the new question into Gemini's message format."""
    contents = []
    for msg in history:
        text = msg.text.strip()
        if not text:
            continue
        role = "model" if msg.sender == "ai" else "user"
        contents.append(
            types.Content(
                role=role,
                parts=[types.Part.from_text(text=text)],
            )
        )

    contents.append(
        types.Content(
            role="user",
            parts=[types.Part.from_text(text=user_message)],
        )
    )
    return contents


@app.get("/")
def read_root():
    return {"message": "Learnwell AI Tutor backend is running."}


@app.get("/documents")
def list_documents():
    return {
        "documents": [
            {
                "id": document_id,
                "name": document["name"],
                "pages": document["pages"],
                "chunk_count": len(document["chunks"]),
            }
            for document_id, document in documents.items()
        ]
    }


@app.post("/documents/upload")
async def upload_document(file: UploadFile = File(...)):
    filename = (file.filename or "").strip()
    if not filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=415, detail="Only PDF files are supported.")

    content = await file.read(MAX_PDF_SIZE + 1)
    if len(content) > MAX_PDF_SIZE:
        raise HTTPException(status_code=413, detail="PDF must be 15 MB or smaller.")
    if not content:
        raise HTTPException(status_code=400, detail="The uploaded PDF is empty.")

    try:
        reader = PdfReader(BytesIO(content))
        if reader.is_encrypted:
            raise HTTPException(status_code=422, detail="Password-protected PDFs are not supported.")
        page_chunks = [
            chunk
            for page_number, page in enumerate(reader.pages, start=1)
            for chunk in split_into_chunks(page.extract_text() or "", page_number)
        ]
    except (PdfReadError, FileNotDecryptedError, ValueError) as error:
        raise HTTPException(status_code=422, detail="Could not read this PDF. Please check that it is a valid, unprotected PDF.") from error

    if not page_chunks:
        raise HTTPException(status_code=422, detail="No readable text was found in this PDF.")

    document_id = str(uuid4())
    documents[document_id] = {
        "name": filename,
        "pages": len(reader.pages),
        "chunks": [
            {**chunk, "id": f"{document_id}:{index}"}
            for index, chunk in enumerate(page_chunks, start=1)
        ],
    }
    return {
        "document": {
            "id": document_id,
            "name": filename,
            "pages": len(reader.pages),
            "chunk_count": len(page_chunks),
        }
    }


@app.delete("/documents/{document_id}")
def delete_document(document_id: str):
    if document_id not in documents:
        raise HTTPException(status_code=404, detail="Study material was not found.")
    del documents[document_id]
    return {"deleted": True}


@app.post("/evaluation/hit-rate")
def evaluate_hit_rate(request: EvaluationRequest):
    if not request.query.strip():
        raise HTTPException(status_code=400, detail="Query cannot be empty.")
    if request.k <= 0:
        raise HTTPException(status_code=400, detail="k must be greater than zero.")

    retrieved = retrieve_chunks(request.query, limit=request.k)
    retrieved_ids = [chunk["id"] for chunk in retrieved]
    return {
        "k": request.k,
        "retrieved_chunk_ids": retrieved_ids,
        "hit_rate_at_k": hit_rate_at_k(retrieved_ids, request.relevant_chunk_ids, request.k),
    }


@app.post("/chat")
def chat(request: ChatRequest):
    user_message = request.message.strip()
    if not user_message:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    unknown_ids = set(request.selected_document_ids) - set(documents)
    if unknown_ids:
        raise HTTPException(status_code=404, detail="One or more selected study materials are no longer available.")

    retrieved = retrieve_chunks(user_message, request.selected_document_ids)
    sources = [
        {
            "document_id": chunk["document_id"],
            "document_name": chunk["document_name"],
            "chunk_index": chunk["id"].rsplit(":", maxsplit=1)[-1],
            "page": chunk["page"],
            "snippet": chunk["text"][:260] + ("…" if len(chunk["text"]) > 260 else ""),
        }
        for chunk in retrieved
    ]
    if retrieved:
        source_context = "\n\n".join(
            f"[{index}] {chunk['document_name']} (page {chunk['page']}): {chunk['text']}"
            for index, chunk in enumerate(retrieved, start=1)
        )
        prompt = (
            "Use the following retrieved study passages as your source material. Cite relevant "
            "passages with [1], [2], etc. If they do not contain the answer, say that clearly.\n\n"
            f"Study passages:\n{source_context}\n\nStudent question: {user_message}"
        )
    else:
        prompt = user_message

    client = get_gemini_client()
    contents = build_contents(request.history, prompt)
    last_error = None

    for model_name in GEMINI_MODELS:
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=TUTOR_INSTRUCTIONS,
                ),
            )
            reply_text = response.text or "Sorry, I could not generate a response."
            return {
                "reply": reply_text,
                "sources": sources,
                "retrieval": {"retrieved": len(sources), "k": RETRIEVAL_LIMIT},
            }
        except Exception as error:
            last_error = error
            error_str = str(error)
            # If the model is temporarily busy or unavailable, try the next fallback model
            if any(code in error_str for code in ("503", "429", "404")):
                continue
            raise HTTPException(
                status_code=500,
                detail=f"Failed to get response from Gemini: {error_str}",
            )

    raise HTTPException(
        status_code=503,
        detail=f"Gemini models are temporarily busy. Please try again in a moment. ({last_error})",
    )
