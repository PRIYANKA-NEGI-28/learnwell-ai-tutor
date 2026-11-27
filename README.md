# Learnwell AI Tutor

Learnwell is a PDF-grounded study workspace built with React, Vite, FastAPI, and
the Gemini API. Upload course notes, ask questions in plain language, and get
answers with page-linked source passages. The tutor also supports general
questions when no study materials are selected.

## Features

- Upload, select, and remove PDF study materials
- Extract and overlap-chunk PDF text, then retrieve relevant passages with
  TF-IDF ranking
- Ask follow-up questions with conversation history
- See the source document, page number, and matching passage for each answer
- Evaluate retrieval with the `/evaluation/hit-rate` endpoint
- Keep the Gemini API key on the backend in `backend/.env`

Uploaded documents are held in backend memory and are cleared when the backend
restarts. The current PDF ingestion supports text-based PDFs; scanned PDFs need
OCR before their contents can be searched.

## Run locally

### 1. Configure and start the backend

```zsh
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

Create `backend/.env` and add your Gemini API key:

```text
GEMINI_API_KEY=your_real_api_key
```

Start the API:

```zsh
uvicorn main:app --reload
```

The backend runs at `http://127.0.0.1:8000`.

### 2. Start the frontend

In another terminal:

```zsh
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite (usually `http://localhost:5173`).

## Retrieval evaluation API

`POST /evaluation/hit-rate` computes hit-rate@k for labeled chunk IDs:

```json
{
  "query": "What is the attendance policy?",
  "relevant_chunk_ids": ["<document-id>:1"],
  "k": 4
}
```

The response includes the retrieved chunk IDs and `hit_rate_at_k` (`1.0` if at
least one relevant chunk appears in the top k, otherwise `0.0`).
