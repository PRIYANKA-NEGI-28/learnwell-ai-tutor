import { useEffect, useRef, useState } from 'react';

const API_URL = 'http://127.0.0.1:8000';

const suggestions = [
  { icon: 'sparkles', title: 'Explain a key concept', prompt: 'Explain the most important ideas in my study materials.' },
  { icon: 'list', title: 'Make a quick summary', prompt: 'Give me a concise summary of my study materials.' },
  { icon: 'quiz', title: 'Quiz me', prompt: 'Create a short quiz based on my study materials.' },
];

function Icon({ name, size = 18 }) {
  const paths = {
    book: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5z" /><path d="M4 16.5A2.5 2.5 0 0 1 6.5 14H20" /><path d="M8 7h8M8 10h6" /></>,
    chat: <><path d="M20 11.5a7.5 7.5 0 0 1-8 7.5 8.5 8.5 0 0 1-3.5-.8L4 20l1.2-3.6A7.2 7.2 0 0 1 4 12c0-4.1 3.6-7.5 8-7.5s8 3.1 8 7z" /><path d="M8 11h8M8 14h5" /></>,
    file: <><path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10z" /><path d="M13 3v7h7M8 14h8M8 17h6" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    upload: <><path d="M12 16V4m0 0L7 9m5-5 5 5" /><path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></>,
    send: <><path d="m22 2-7 20-4-9-9-4z" /><path d="M22 2 11 13" /></>,
    trash: <><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6" /><path d="M10 11v5m4-5v5" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>,
    sparkles: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></>,
    list: <><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4 6h.01M4 12h.01M4 18h.01" /></>,
    quiz: <><path d="M9.5 9a2.5 2.5 0 1 1 4.3 1.7c-1 .9-1.8 1.3-1.8 2.8" /><path d="M12 17h.01" /><circle cx="12" cy="12" r="9" /></>,
    arrow: <><path d="M7 17 17 7M7 7h10v10" /></>,
    menu: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
    check: <><path d="m5 12 4 4L19 6" /></>,
  };

  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  );
}

function App() {
  const [documents, setDocuments] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState('');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef(null);
  const messagesEndRef = useRef(null);

  useEffect(() => {
    fetch(`${API_URL}/documents`)
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load your study materials.');
        return response.json();
      })
      .then((data) => {
        setDocuments(data.documents);
        setSelectedIds(data.documents.map((document) => document.id));
      })
      .catch(() => setError('Could not connect to the tutor server. Start the backend to load study materials.'));
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  const handleUpload = async (file) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setError('Please choose a PDF file.');
      return;
    }

    setError('');
    setIsUploading(true);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const response = await fetch(`${API_URL}/documents/upload`, {
        method: 'POST',
        body: formData,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || 'Could not add this PDF.');
      setDocuments((current) => [...current, data.document]);
      setSelectedIds((current) => [...current, data.document.id]);
    } catch (uploadError) {
      setError(uploadError.message === 'Failed to fetch'
        ? 'Could not connect to the tutor server. Start the backend and try again.'
        : uploadError.message);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDeleteDocument = async (documentId) => {
    setError('');
    try {
      const response = await fetch(`${API_URL}/documents/${documentId}`, { method: 'DELETE' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || 'Could not remove this document.');
      setDocuments((current) => current.filter((document) => document.id !== documentId));
      setSelectedIds((current) => current.filter((id) => id !== documentId));
    } catch (deleteError) {
      setError(deleteError.message === 'Failed to fetch'
        ? 'Could not connect to the tutor server. Start the backend and try again.'
        : deleteError.message);
    }
  };

  const handleSend = async (event, question = input) => {
    event?.preventDefault();
    const trimmedInput = question.trim();
    if (!trimmedInput || isLoading) return;

    setError('');
    const history = messages
      .filter((message) => !message.isError)
      .map(({ sender, text }) => ({ sender, text }));
    setMessages((current) => [...current, { sender: 'user', text: trimmedInput }]);
    setInput('');
    setIsLoading(true);

    try {
      const response = await fetch(`${API_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmedInput,
          history,
          selected_document_ids: selectedIds,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || 'Something went wrong. Please try again.');
      setMessages((current) => [...current, {
        sender: 'ai',
        text: data.reply,
        sources: data.sources || [],
        retrieval: data.retrieval || null,
      }]);
    } catch (sendError) {
      const message = sendError.message === 'Failed to fetch'
        ? 'Could not connect to the tutor server. Make sure the FastAPI server is running on port 8000.'
        : sendError.message;
      setMessages((current) => [...current, {
        sender: 'ai',
        text: message,
        isError: true,
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  const toggleDocument = (documentId) => {
    setSelectedIds((current) => current.includes(documentId)
      ? current.filter((id) => id !== documentId)
      : [...current, documentId]);
  };

  const clearChat = () => {
    setMessages([]);
    setInput('');
    setError('');
  };

  return (
    <div className={`workspace ${mobileSidebarOpen ? 'sidebar-open' : ''}`}>
      <button
        className="mobile-backdrop"
        aria-label="Close navigation"
        onClick={() => setMobileSidebarOpen(false)}
      />
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="Learnwell home">
          <span className="brand-mark"><Icon name="book" size={21} /></span>
          <span>learnwell<span className="brand-period">.</span></span>
        </a>

        <div className="workspace-switcher">
          <div className="workspace-avatar">S</div>
          <div className="workspace-name"><strong>Study workspace</strong><span>Personal</span></div>
          <span className="switcher-chevron">⌄</span>
        </div>

        <div className="nav-section-label">Workspace</div>
        <nav className="main-nav" aria-label="Main navigation">
          <button className="nav-item active"><Icon name="chat" /><span>AI tutor</span><span className="nav-key">⌘ 1</span></button>
          <button className="nav-item" onClick={() => fileInputRef.current?.click()}><Icon name="book" /><span>Study materials</span><span className="nav-count">{documents.length}</span></button>
        </nav>

        <div className="materials-heading">
          <span className="nav-section-label">Your materials</span>
          <button
            className="icon-button add-material"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Add study material"
            disabled={isUploading}
          ><Icon name="plus" size={17} /></button>
        </div>
        <div className="document-list">
          {documents.length === 0 ? (
            <p className="empty-documents">Your PDFs will show up here.</p>
          ) : documents.map((document) => (
            <div className="document-row" key={document.id}>
              <button
                className={`document-select ${selectedIds.includes(document.id) ? 'selected' : ''}`}
                onClick={() => toggleDocument(document.id)}
                aria-pressed={selectedIds.includes(document.id)}
                title={`${selectedIds.includes(document.id) ? 'Remove' : 'Use'} ${document.name} as tutor context`}
              >
                <span className="pdf-badge">PDF</span>
                <span className="document-name">{document.name}</span>
              </button>
              <button
                className="icon-button delete-document"
                onClick={() => handleDeleteDocument(document.id)}
                aria-label={`Remove ${document.name}`}
                title="Remove document"
              ><Icon name="trash" size={15} /></button>
            </div>
          ))}
        </div>

        <div className="sidebar-spacer" />
        <div
          className={`upload-card ${isDragging ? 'dragging' : ''}`}
          onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            handleUpload(event.dataTransfer.files[0]);
          }}
        >
          <span className="upload-icon"><Icon name="upload" size={18} /></span>
          <strong>{isUploading ? 'Adding your PDF…' : 'Add study material'}</strong>
          <span>Upload a PDF and learn from it</span>
          <button className="upload-button" onClick={() => fileInputRef.current?.click()} disabled={isUploading}>
            <Icon name="plus" size={15} /> Upload PDF
          </button>
        </div>
        <div className="profile-row">
          <div className="profile-avatar">P</div>
          <div className="profile-copy"><strong>My account</strong><span>Personal plan</span></div>
          <span className="profile-menu">···</span>
        </div>
        <input
          ref={fileInputRef}
          className="visually-hidden"
          type="file"
          accept="application/pdf,.pdf"
          onChange={(event) => handleUpload(event.target.files?.[0])}
          aria-label="Choose a PDF to upload"
        />
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <button className="mobile-menu icon-button" onClick={() => setMobileSidebarOpen(true)} aria-label="Open navigation">
            <Icon name="menu" />
          </button>
          <div className="breadcrumb"><span>Workspace</span><span className="breadcrumb-slash">/</span><strong>AI tutor</strong></div>
          <div className="topbar-actions">
            <span className="online-indicator"><i /> Tutor ready</span>
            <button className="clear-button" onClick={clearChat} disabled={!messages.length || isLoading}>
              <Icon name="close" size={15} /> New chat
            </button>
          </div>
        </header>

        <div className={`chat-area ${messages.length ? 'has-messages' : ''}`}>
          {messages.length === 0 ? (
            <section className="welcome">
              <div className="welcome-eyebrow"><span className="eyebrow-spark"><Icon name="sparkles" size={15} /></span> YOUR PERSONAL STUDY PARTNER</div>
              <h1>Make learning<br />feel <span>clearer.</span></h1>
              <p className="welcome-description">
                Ask anything, explore a tricky idea, or learn straight from your study materials.
              </p>

              <div className="context-pill">
                <span className="context-dot" />
                {selectedIds.length
                  ? `Using ${selectedIds.length} ${selectedIds.length === 1 ? 'study material' : 'study materials'}`
                  : 'General tutor · Add a PDF to study from your notes'}
              </div>

              <div className="suggestion-grid">
                {suggestions.map((suggestion) => (
                  <button
                    className="suggestion-card"
                    key={suggestion.title}
                    onClick={() => handleSend(null, suggestion.prompt)}
                    disabled={isLoading}
                  >
                    <span className={`suggestion-icon ${suggestion.icon}`}><Icon name={suggestion.icon} size={18} /></span>
                    <span className="suggestion-copy"><strong>{suggestion.title}</strong><span>{suggestion.prompt}</span></span>
                    <Icon name="arrow" size={16} />
                  </button>
                ))}
              </div>

              <div className="starter-note">
                <span className="starter-line" />
                <span>Or start with a question below</span>
                <span className="starter-line" />
              </div>
            </section>
          ) : (
            <section className="conversation" aria-live="polite">
              {messages.map((message, index) => (
                <article className={`message ${message.sender} ${message.isError ? 'message-error' : ''}`} key={`${index}-${message.sender}`}>
                  <div className="message-avatar">
                    {message.sender === 'user' ? 'P' : <Icon name="sparkles" size={17} />}
                  </div>
                  <div className="message-body">
                    <div className="message-heading">
                      <strong>{message.sender === 'user' ? 'You' : 'Learnwell tutor'}</strong>
                      {message.sender === 'ai' && !message.isError && <span className="answer-label">STUDY ANSWER</span>}
                    </div>
                    <p className="message-text">{message.text}</p>
                    {message.sender === 'ai' && message.sources?.length > 0 && (
                      <div className="sources">
                        <div className="sources-heading"><Icon name="book" size={15} /><strong>Sources</strong><span>{message.sources.length}</span></div>
                        {message.sources.map((source, sourceIndex) => (
                          <div className="source-card" key={`${source.document_id}-${source.chunk_index}`}>
                            <span className="source-number">{sourceIndex + 1}</span>
                            <div><strong>{source.document_name}</strong><span>Page {source.page} · {source.snippet}</span></div>
                          </div>
                        ))}
                        {message.retrieval && (
                          <div className="retrieval-caption">
                            Retrieved {message.retrieval.retrieved} relevant {message.retrieval.retrieved === 1 ? 'passage' : 'passages'}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              ))}
              {isLoading && (
                <article className="message ai">
                  <div className="message-avatar"><Icon name="sparkles" size={17} /></div>
                  <div className="message-body">
                    <div className="message-heading"><strong>Learnwell tutor</strong><span className="answer-label">THINKING</span></div>
                    <div className="typing-indicator"><i /><i /><i /></div>
                  </div>
                </article>
              )}
              <div ref={messagesEndRef} />
            </section>
          )}
        </div>

        {error && <div className="error-banner" role="alert">{error}</div>}
        <footer className="composer-wrap">
          <form
            className="composer"
            onSubmit={(event) => handleSend(event)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              if (event.dataTransfer.files.length) {
                event.preventDefault();
                handleUpload(event.dataTransfer.files[0]);
              }
            }}
          >
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  handleSend(event);
                }
              }}
              placeholder="Ask your tutor anything..."
              rows={2}
              disabled={isLoading}
              aria-label="Ask your tutor a question"
            />
            <div className="composer-bottom">
              <div className="composer-hint">
                <button type="button" onClick={() => fileInputRef.current?.click()} aria-label="Attach a study material">
                  <Icon name="plus" size={16} />
                </button>
                <span>{selectedIds.length ? `${selectedIds.length} source${selectedIds.length === 1 ? '' : 's'} selected` : 'Add a PDF to get answers from your notes'}</span>
              </div>
              <button className="send-button" type="submit" disabled={!input.trim() || isLoading} aria-label="Send question">
                <Icon name="send" size={17} />
              </button>
            </div>
          </form>
          <p className="disclaimer">Learnwell can make mistakes. Check important information against your source material.</p>
        </footer>
      </main>
    </div>
  );
}

export default App;
