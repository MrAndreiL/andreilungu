const STORAGE_KEY = 'andrei_lungu_articles_v1';

// Add permanent articles here before committing to GitHub Pages.
const DEFAULT_ARTICLES = [];

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getSavedArticles() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function getAllArticles() {
  const all = [...getSavedArticles(), ...DEFAULT_ARTICLES];
  all.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return all;
}

function slugify(str) {
  return (str || 'article').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'article';
}

document.addEventListener('DOMContentLoaded', () => {
  const articlesContainer = document.getElementById('articles-container');
  const modal = document.getElementById('article-modal');
  const modalClose = document.getElementById('modal-close');
  const edTitle = document.getElementById('ed-title');
  const edDate = document.getElementById('ed-date');
  const edTag = document.getElementById('ed-tag');
  const edBody = document.getElementById('ed-body');
  const edPreview = document.getElementById('ed-preview');
  const tabWrite = document.getElementById('tab-write');
  const tabPreview = document.getElementById('tab-preview');
  const statusEl = document.getElementById('editor-status');

  edDate.value = new Date().toISOString().slice(0, 10);

  function showStatus(msg) {
    statusEl.textContent = msg;
    clearTimeout(showStatus._t);
    showStatus._t = setTimeout(() => { statusEl.textContent = ''; }, 3000);
  }

  function renderArticles() {
    const articles = getAllArticles();
    const localIds = new Set(getSavedArticles().map(a => a.id));

    if (articles.length === 0) {
      articlesContainer.innerHTML = '<p class="empty-state">No articles published yet.</p>';
      return;
    }

    articlesContainer.innerHTML = '<ul class="article-list">' + articles.map(article => {
      const isLocal = localIds.has(article.id);
      const tagText = article.tag ? escapeHtml(article.tag) : '';
      return `
        <li class="article-item">
          <span class="article-date">${escapeHtml(article.date)}</span>
          <div>
            <button type="button" class="article-title-btn" data-id="${escapeHtml(article.id)}">
              ${escapeHtml(article.title)}
            </button>
            <div class="article-meta-line">
              ${tagText ? tagText : ''}${tagText && isLocal ? ' &middot; ' : ''}${isLocal ? 'Saved locally &middot; <button type="button" class="link-danger" title="Remove this locally saved article from localStorage" data-delete-id="' + escapeHtml(article.id) + '">Delete</button>' : ''}
            </div>
          </div>
        </li>
      `;
    }).join('') + '</ul>';

    articlesContainer.querySelectorAll('.article-title-btn').forEach(btn => {
      btn.addEventListener('click', () => openModal(btn.dataset.id));
    });

    articlesContainer.querySelectorAll('[data-delete-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const remaining = getSavedArticles().filter(a => a.id !== btn.dataset.deleteId);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
        renderArticles();
        showStatus('Deleted local article.');
      });
    });
  }

  function openModal(id) {
    const article = getAllArticles().find(a => a.id === id);
    if (!article) return;
    const meta = [article.date, article.tag].filter(Boolean).join(' · ');
    document.getElementById('modal-meta').textContent = meta;
    document.getElementById('modal-title').textContent = article.title;
    document.getElementById('modal-body').innerHTML = marked.parse(article.content || '');
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    modal.classList.remove('open');
    document.body.style.overflow = '';
  }

  modalClose.addEventListener('click', closeModal);
  modal.addEventListener('click', e => {
    if (e.target === modal) closeModal();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && modal.classList.contains('open')) closeModal();
  });

  function setEditorMode(mode) {
    if (mode === 'preview') {
      const md = edBody.value.trim();
      edPreview.innerHTML = md ? marked.parse(md) : '<p class="empty-state">Nothing to preview yet.</p>';
      edBody.style.display = 'none';
      edPreview.style.display = 'block';
      tabWrite.classList.remove('active');
      tabPreview.classList.add('active');
      tabWrite.setAttribute('aria-selected', 'false');
      tabPreview.setAttribute('aria-selected', 'true');
    } else {
      edBody.style.display = 'block';
      edPreview.style.display = 'none';
      tabWrite.classList.add('active');
      tabPreview.classList.remove('active');
      tabWrite.setAttribute('aria-selected', 'true');
      tabPreview.setAttribute('aria-selected', 'false');
    }
  }

  tabWrite.addEventListener('click', () => setEditorMode('write'));
  tabPreview.addEventListener('click', () => setEditorMode('preview'));

  function buildDraft() {
    const title = edTitle.value.trim() || 'Untitled';
    const date = edDate.value || new Date().toISOString().slice(0, 10);
    const tag = edTag.value.trim();
    const content = edBody.value;
    return {
      id: `${date}-${slugify(title)}-${Date.now().toString(36)}`,
      date,
      title,
      tag,
      content
    };
  }

  document.getElementById('btn-publish').addEventListener('click', () => {
    if (!edTitle.value.trim() || !edBody.value.trim()) {
      showStatus('Enter a title and body first.');
      return;
    }
    const saved = getSavedArticles();
    saved.unshift(buildDraft());
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    renderArticles();
    edTitle.value = '';
    edTag.value = '';
    edBody.value = '';
    setEditorMode('write');
    showStatus('Published to this page (localStorage).');
  });

  document.getElementById('btn-dl-md').addEventListener('click', () => {
    const d = buildDraft();
    const frontmatter = `---\ntitle: "${d.title}"\ndate: ${d.date}\ntag: "${d.tag}"\n---\n\n`;
    const blob = new Blob([frontmatter + d.content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${d.date}-${slugify(d.title)}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showStatus('Downloaded .md file.');
  });

  document.getElementById('btn-copy-json').addEventListener('click', () => {
    const jsonStr = JSON.stringify(buildDraft(), null, 2);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(jsonStr)
        .then(() => showStatus('Copied JSON entry.'))
        .catch(() => fallbackCopy(jsonStr));
    } else {
      fallbackCopy(jsonStr);
    }
  });

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showStatus('Copied JSON entry.');
    } catch (e) {
      showStatus('Could not copy automatically.');
    }
    document.body.removeChild(ta);
  }

  renderArticles();
});
