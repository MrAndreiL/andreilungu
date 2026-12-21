/* =====================================================================
   Shared Graph State (persists across p5.js code edits / reruns)
   ===================================================================== */
const COMMUNITY_COLORS = {
  0:  { name: 'None',          fill: '#e6e6e6', stroke: '#333333' },
  1:  { name: 'Slate Blue',    fill: '#4e79a7', stroke: '#2c4a6b' },
  2:  { name: 'Terracotta',    fill: '#c85a48', stroke: '#7e3326' },
  3:  { name: 'Sage Green',    fill: '#59a14f', stroke: '#36652f' },
  4:  { name: 'Ochre',         fill: '#c9962b', stroke: '#7f5c14' },
  5:  { name: 'Muted Plum',    fill: '#8c6bb1', stroke: '#553d70' },
  6:  { name: 'Teal',          fill: '#3d8c92', stroke: '#20565a' },
  7:  { name: 'Dusty Rose',    fill: '#b55d7c', stroke: '#75354c' },
  8:  { name: 'Steel Indigo',  fill: '#4c5c96', stroke: '#2c375f' },
  9:  { name: 'Olive Moss',    fill: '#76893b', stroke: '#4b5823' },
  10: { name: 'Burnt Sienna',  fill: '#a96236', stroke: '#6c3b1e' },
  11: { name: 'Slate Cyan',    fill: '#3f7ea3', stroke: '#234d66' },
  12: { name: 'Warm Charcoal', fill: '#6d6875', stroke: '#433f49' }
};

function getCommunityInfo(cid) {
  if (COMMUNITY_COLORS[cid]) return COMMUNITY_COLORS[cid];
  const paletteIds = Object.keys(COMMUNITY_COLORS).map(Number).filter(id => id > 0);
  const fallbackKey = paletteIds[(Math.abs(cid) - 1) % paletteIds.length];
  return { name: `Community ${cid}`, fill: COMMUNITY_COLORS[fallbackKey].fill, stroke: COMMUNITY_COLORS[fallbackKey].stroke };
}

window.graphState = {
  nodes: [],            // { id, x, y, vx, vy, community }
  edges: [],            // { source, target, weight }
  nextNodeId: 0,
  directed: false,
  physics: true,
  mode: 'select',       // 'select' | 'add-edge' | 'set-weight' | 'inc-weight' | 'dec-weight' | 'assign-comm' | 'remove'
  pendingEdgeSource: null,
  activeWeight: 1,
  weightStep: 0.5,
  zoom: 1,
  selectedNodeId: null,
  selectedEdgeIndex: null,
  activeCommunity: 0,
  communityColors: COMMUNITY_COLORS
};

let currentP5Instance = null;
let defaultSketchCode = '';

function formatNum(val) {
  return Number(val).toFixed(2).replace(/\.?0+$/, '');
}

function getInputWeight() {
  const v = parseFloat(document.getElementById('edge-weight').value);
  return isNaN(v) ? 1 : Math.max(0.1, Math.round(v * 100) / 100);
}

function getInputStep() {
  const v = parseFloat(document.getElementById('weight-step').value);
  return isNaN(v) ? 0.5 : Math.max(0.1, Math.round(v * 100) / 100);
}

function findEdgeIndex(u, v) {
  const s = window.graphState;
  return s.edges.findIndex(e => {
    if (s.directed) return e.source === u && e.target === v;
    return (e.source === u && e.target === v) || (e.source === v && e.target === u);
  });
}

/* =====================================================================
   Graph Mutation Helpers (shared with sketch.js)
   ===================================================================== */
function addOrUpdateEdge(u, v, weight) {
  const s = window.graphState;
  if (u === v || u === null || v === null) return;
  const w = Math.max(0.1, Math.round((Number(weight) || s.activeWeight || 1) * 100) / 100);
  const idx = findEdgeIndex(u, v);
  if (idx >= 0) {
    s.edges[idx].weight = w;
    s.selectedEdgeIndex = idx;
  } else {
    s.edges.push({ source: u, target: v, weight: w });
    s.selectedEdgeIndex = s.edges.length - 1;
  }
  s.selectedNodeId = null;
  syncGraphUI();
}
window.addOrUpdateEdge = addOrUpdateEdge;

function setEdgeWeightAt(idx, weight) {
  const s = window.graphState;
  if (idx === null || !s.edges[idx]) return;
  const w = Math.max(0.1, Math.round((Number(weight) || 1) * 100) / 100);
  s.edges[idx].weight = w;
  s.selectedEdgeIndex = idx;
  s.selectedNodeId = null;
  syncGraphUI();
}
window.setEdgeWeightAt = setEdgeWeightAt;

function adjustEdgeWeightAt(idx, delta) {
  const s = window.graphState;
  if (idx === null || !s.edges[idx]) return;
  const nextW = Math.max(0.1, Math.round((s.edges[idx].weight + delta) * 100) / 100);
  s.edges[idx].weight = nextW;
  s.selectedEdgeIndex = idx;
  s.selectedNodeId = null;
  syncGraphUI();
}
window.adjustEdgeWeightAt = adjustEdgeWeightAt;

function removeNodeById(id) {
  const s = window.graphState;
  if (id === null) return;
  s.nodes = s.nodes.filter(n => n.id !== id);
  s.edges = s.edges.filter(e => e.source !== id && e.target !== id);
  if (s.selectedNodeId === id) s.selectedNodeId = null;
  if (s.pendingEdgeSource === id) s.pendingEdgeSource = null;
  s.selectedEdgeIndex = null;
  syncGraphUI();
}
window.removeNodeById = removeNodeById;

function removeEdgeAt(idx) {
  const s = window.graphState;
  if (idx === null || !s.edges[idx]) return;
  s.edges.splice(idx, 1);
  if (s.selectedEdgeIndex === idx) s.selectedEdgeIndex = null;
  else if (s.selectedEdgeIndex !== null && s.selectedEdgeIndex > idx) s.selectedEdgeIndex--;
  syncGraphUI();
}
window.removeEdgeAt = removeEdgeAt;

function deleteSelected() {
  const s = window.graphState;
  if (s.selectedNodeId !== null) {
    removeNodeById(s.selectedNodeId);
  } else if (s.selectedEdgeIndex !== null) {
    removeEdgeAt(s.selectedEdgeIndex);
  }
}

function setMode(nextMode) {
  const s = window.graphState;
  s.mode = nextMode;
  if (nextMode !== 'add-edge') {
    s.pendingEdgeSource = null;
  }
  syncGraphUI();
}

/* =====================================================================
   Graph Generation
   ===================================================================== */
function clearAlgoStatus() {
  const algoStatus = document.getElementById('algo-status');
  if (algoStatus) algoStatus.textContent = '';
}

function generateGraph() {
  const nInput = parseInt(document.getElementById('param-n').value, 10);
  const n = Math.max(1, Math.min(50, isNaN(nInput) ? 10 : nInput));
  const pVal = Math.max(0, Math.min(1, parseFloat(document.getElementById('param-p').value) || 0));
  const wMin = parseFloat(document.getElementById('param-wmin').value) || 1;
  const wMax = Math.max(wMin, parseFloat(document.getElementById('param-wmax').value) || wMin);
  const randomW = document.getElementById('param-random-w').checked;
  const directed = document.getElementById('param-directed').checked;

  const container = document.getElementById('canvas-container');
  const w = container.clientWidth || 900;
  const h = container.clientHeight || 600;
  const cx = w / 2, cy = h / 2;
  const radius = Math.min(w, h) * 0.34;

  const nodes = [];
  for (let i = 0; i < n; i++) {
    const angle = (2 * Math.PI * i) / n;
    nodes.push({
      id: i,
      x: cx + Math.cos(angle) * radius + (Math.random() - 0.5) * 16,
      y: cy + Math.sin(angle) * radius + (Math.random() - 0.5) * 16,
      vx: 0,
      vy: 0,
      community: 0
    });
  }

  const edges = [];
  for (let i = 0; i < n; i++) {
    const startJ = directed ? 0 : i + 1;
    for (let j = startJ; j < n; j++) {
      if (i === j) continue;
      if (Math.random() < pVal) {
        const weight = randomW
          ? Math.round((wMin + Math.random() * (wMax - wMin)) * 2) / 2
          : wMin;
        edges.push({ source: i, target: j, weight });
      }
    }
  }

  const s = window.graphState;
  s.nodes = nodes;
  s.edges = edges;
  s.nextNodeId = n;
  s.directed = directed;
  s.selectedNodeId = null;
  s.selectedEdgeIndex = null;
  s.pendingEdgeSource = null;
  clearAlgoStatus();
  syncGraphUI();
}

function clearGraph() {
  const s = window.graphState;
  s.nodes = [];
  s.edges = [];
  s.nextNodeId = 0;
  s.selectedNodeId = null;
  s.selectedEdgeIndex = null;
  s.pendingEdgeSource = null;
  clearAlgoStatus();
  syncGraphUI();
}

/* =====================================================================
   UI Synchronization
   ===================================================================== */
function getModeHint() {
  const s = window.graphState;
  switch (s.mode) {
    case 'add-edge':
      return s.pendingEdgeSource === null
        ? `Add Edge (w=${formatNum(s.activeWeight)}): click a source node.`
        : `Add Edge from node ${s.pendingEdgeSource} (w=${formatNum(s.activeWeight)}): click a target node.`;
    case 'set-weight':
      return `Set Weight (${formatNum(s.activeWeight)}): click an edge on the graph.`;
    case 'inc-weight':
      return `Increase Weight (+${formatNum(s.weightStep)}): click any edge.`;
    case 'dec-weight':
      return `Decrease Weight (−${formatNum(s.weightStep)}): click any edge.`;
    case 'assign-comm': {
      const info = getCommunityInfo(s.activeCommunity);
      return `Assign Community (${s.activeCommunity}: ${info.name}): click any node.`;
    }
    case 'remove':
      return 'Remove: click any node or edge to delete it.';
    default:
      return 'Select / Drag: drag nodes to move, click node or edge to select.';
  }
}

function syncGraphUI() {
  const s = window.graphState;
  const vCount = s.nodes.length;
  const eCount = s.edges.length;
  const assignedComms = new Set(s.nodes.filter(n => n.community > 0).map(n => n.community));
  const maxEdges = s.directed ? vCount * (vCount - 1) : (vCount * (vCount - 1)) / 2;
  const density = maxEdges > 0 ? (eCount / maxEdges) : 0;

  document.getElementById('stat-v').textContent = vCount;
  document.getElementById('stat-e').textContent = eCount;
  document.getElementById('stat-c').textContent = assignedComms.size;
  document.getElementById('stat-d').textContent = density.toFixed(3);

  let selText = 'None';
  if (s.selectedNodeId !== null) {
    const node = s.nodes.find(n => n.id === s.selectedNodeId);
    if (node) selText = `Node ${node.id} (C${node.community})`;
  } else if (s.selectedEdgeIndex !== null && s.edges[s.selectedEdgeIndex]) {
    const edge = s.edges[s.selectedEdgeIndex];
    const arrow = s.directed ? '→' : '—';
    selText = `Edge ${edge.source} ${arrow} ${edge.target} (w=${formatNum(edge.weight)})`;
  }
  document.getElementById('stat-sel').textContent = selText;

  // Enable/disable Delete Selected button
  const delBtn = document.getElementById('btn-delete-selected');
  if (delBtn) {
    delBtn.disabled = (s.selectedNodeId === null && s.selectedEdgeIndex === null);
  }

  // Highlight active mode button
  document.querySelectorAll('[data-mode]').forEach(btn => {
    const isActive = btn.dataset.mode === s.mode;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });

  // Update canvas mode hint overlay
  const hintEl = document.getElementById('canvas-hint');
  if (hintEl) {
    hintEl.textContent = getModeHint();
  }

  // Sync legend active swatch
  document.querySelectorAll('.comm-swatch').forEach(el => {
    el.classList.toggle('active', Number(el.dataset.comm) === s.activeCommunity);
  });

  // Render vertical list of communities currently present in the graph
  renderCurrentCommunities();

  // Sync zoom readout
  const zoomResetBtn = document.getElementById('btn-zoom-reset');
  if (zoomResetBtn) {
    zoomResetBtn.textContent = `${Math.round((s.zoom || 1) * 100)}%`;
  }
}
window.syncGraphUI = syncGraphUI;

function renderCurrentCommunities() {
  const listEl = document.getElementById('current-communities');
  if (!listEl) return;
  const s = window.graphState;

  if (s.nodes.length === 0) {
    listEl.innerHTML = '<p class="comm-empty">No nodes yet.</p>';
    return;
  }

  const groups = new Map();
  for (const n of s.nodes) {
    const cid = n.community || 0;
    if (!groups.has(cid)) groups.set(cid, []);
    groups.get(cid).push(n.id);
  }

  const sortedIds = Array.from(groups.keys()).sort((a, b) => a - b);
  listEl.innerHTML = sortedIds.map(cid => {
    const members = groups.get(cid).sort((a, b) => a - b);
    const info = getCommunityInfo(cid);
    const isActive = cid === s.activeCommunity;
    const dotStyle = cid === 0 ? '' : ` style="background:${info.fill}"`;
    const memberText = members.length <= 8
      ? `Nodes: ${members.join(', ')}`
      : `Nodes: ${members.slice(0, 7).join(', ')}…`;
    const fullTitle = `Community ${cid} (${info.name}) — ${members.length} node${members.length === 1 ? '' : 's'}: ${members.join(', ')}. Click to select.`;
    return `
      <button type="button" class="comm-row${isActive ? ' active' : ''}" data-active-comm="${cid}" title="${fullTitle}">
        <span class="swatch-dot"${dotStyle}></span>
        <span class="comm-row-info">
          <span class="comm-row-title">C${cid} &middot; ${info.name}</span>
          <span class="comm-row-meta">${memberText}</span>
        </span>
        <span class="comm-row-count">${members.length}</span>
      </button>
    `;
  }).join('');

  listEl.querySelectorAll('[data-active-comm]').forEach(btn => {
    btn.addEventListener('click', () => {
      const cid = Number(btn.dataset.activeComm);
      window.graphState.activeCommunity = cid;
      const sel = document.getElementById('comm-select');
      if (sel && COMMUNITY_COLORS[cid]) {
        sel.value = String(cid);
      }
      syncGraphUI();
    });
  });
}

function setZoom(nextZoom) {
  const clamped = Math.max(0.4, Math.min(3.0, Math.round(nextZoom * 100) / 100));
  window.graphState.zoom = clamped;
  syncGraphUI();
  if (currentP5Instance && typeof currentP5Instance.redraw === 'function') {
    currentP5Instance.redraw();
  }
}
window.setZoom = setZoom;

function buildLegend() {
  const select = document.getElementById('comm-select');
  if (select) {
    select.innerHTML = Object.entries(COMMUNITY_COLORS).map(([id, info]) =>
      `<option value="${id}">${id} — ${info.name}</option>`
    ).join('');
    select.value = String(window.graphState.activeCommunity);
  }

  const legend = document.getElementById('comm-legend');
  legend.innerHTML = Object.entries(COMMUNITY_COLORS).map(([id, info]) => `
    <button type="button" class="comm-swatch" data-comm="${id}" title="${id}: ${info.name}" aria-label="Select community ${id}: ${info.name}">
      <span class="swatch-dot"${id === '0' ? '' : ` style="background:${info.fill}"`}></span>
    </button>
  `).join('');
  legend.querySelectorAll('.comm-swatch').forEach(btn => {
    btn.addEventListener('click', () => {
      const cid = Number(btn.dataset.comm);
      window.graphState.activeCommunity = cid;
      document.getElementById('comm-select').value = String(cid);
      syncGraphUI();
    });
  });
}

/* =====================================================================
   Live p5.js Code Editor Runner
   ===================================================================== */
function runSketchCode(source) {
  const codeError = document.getElementById('code-error');
  const editorStatus = document.getElementById('editor-status');
  codeError.style.display = 'none';
  codeError.textContent = '';

  function showStatus(msg) {
    editorStatus.textContent = msg;
    clearTimeout(showStatus._t);
    showStatus._t = setTimeout(() => { editorStatus.textContent = ''; }, 2500);
  }

  try {
    const factory = new Function(source);
    const sketchFn = factory();
    if (typeof sketchFn !== 'function') {
      throw new Error('Code must return a p5 instance sketch function (e.g., return function sketch(p) { ... }).');
    }
    if (currentP5Instance) {
      currentP5Instance.remove();
      currentP5Instance = null;
    }
    const container = document.getElementById('canvas-container');
    container.innerHTML = '';
    currentP5Instance = new p5(sketchFn, container);
    showStatus('Sketch reloaded.');
  } catch (err) {
    codeError.textContent = 'Error: ' + (err && err.message ? err.message : String(err));
    codeError.style.display = 'block';
  }
}

/* =====================================================================
   Wire Controls on Load
   ===================================================================== */
document.addEventListener('DOMContentLoaded', () => {
  buildLegend();

  // Graph generation controls
  document.getElementById('btn-generate').addEventListener('click', generateGraph);
  document.getElementById('btn-clear').addEventListener('click', clearGraph);
  document.getElementById('param-directed').addEventListener('change', e => {
    window.graphState.directed = e.target.checked;
    syncGraphUI();
  });
  document.getElementById('toggle-physics').addEventListener('change', e => {
    window.graphState.physics = e.target.checked;
  });

  // Weight and step inputs
  const weightInput = document.getElementById('edge-weight');
  const stepInput = document.getElementById('weight-step');
  window.graphState.activeWeight = getInputWeight();
  window.graphState.weightStep = getInputStep();

  weightInput.addEventListener('input', () => {
    window.graphState.activeWeight = getInputWeight();
    syncGraphUI();
  });
  weightInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && window.graphState.selectedEdgeIndex !== null) {
      setEdgeWeightAt(window.graphState.selectedEdgeIndex, getInputWeight());
    }
  });
  stepInput.addEventListener('input', () => {
    window.graphState.weightStep = getInputStep();
    syncGraphUI();
  });

  // Mode buttons
  document.querySelectorAll('[data-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.mode;
      const s = window.graphState;

      // For +/- weight: if an edge is already selected, apply immediately AND keep click mode active
      if (m === 'inc-weight' && s.selectedEdgeIndex !== null) {
        adjustEdgeWeightAt(s.selectedEdgeIndex, getInputStep());
        setMode('inc-weight');
        return;
      }
      if (m === 'dec-weight' && s.selectedEdgeIndex !== null) {
        adjustEdgeWeightAt(s.selectedEdgeIndex, -getInputStep());
        setMode('dec-weight');
        return;
      }

      // Clicking an already-active non-select mode toggles back to select
      if (m !== 'select' && s.mode === m) {
        setMode('select');
      } else {
        setMode(m);
      }
    });
  });

  // Community selector & reset
  document.getElementById('comm-select').addEventListener('change', e => {
    window.graphState.activeCommunity = Number(e.target.value);
    syncGraphUI();
  });
  document.getElementById('btn-reset-comm').addEventListener('click', () => {
    window.graphState.nodes.forEach(n => { n.community = 0; });
    clearAlgoStatus();
    syncGraphUI();
  });

  // Automatic community detection: Louvain & Leiden
  function applyCommunityAlgorithm(name, fn) {
    const s = window.graphState;
    const algoStatus = document.getElementById('algo-status');
    if (!s.nodes.length) {
      if (algoStatus) algoStatus.textContent = 'Add or generate nodes first.';
      return;
    }
    const result = fn(s.nodes, s.edges);
    for (const n of s.nodes) {
      n.community = result.communities.get(n.id) || 0;
    }
    syncGraphUI();
    if (currentP5Instance && typeof currentP5Instance.redraw === 'function') {
      currentP5Instance.redraw();
    }
    if (algoStatus) {
      algoStatus.textContent = `${name}: ${result.count} comms · Q = ${result.modularity.toFixed(3)}`;
    }
  }

  document.getElementById('btn-run-louvain').addEventListener('click', () => {
    applyCommunityAlgorithm('Louvain', window.CommunityAlgorithms.runLouvain);
  });
  document.getElementById('btn-run-leiden').addEventListener('click', () => {
    applyCommunityAlgorithm('Leiden', window.CommunityAlgorithms.runLeiden);
  });

  // Instant node/selection actions
  document.getElementById('btn-add-node').addEventListener('click', () => {
    const s = window.graphState;
    const container = document.getElementById('canvas-container');
    const cx = (container.clientWidth || 900) / 2;
    const cy = (container.clientHeight || 600) / 2;
    const newNode = {
      id: s.nextNodeId++,
      x: cx + (Math.random() - 0.5) * 80,
      y: cy + (Math.random() - 0.5) * 80,
      vx: 0,
      vy: 0,
      community: 0
    };
    s.nodes.push(newNode);
    s.selectedNodeId = newNode.id;
    s.selectedEdgeIndex = null;
    syncGraphUI();
  });
  document.getElementById('btn-delete-selected').addEventListener('click', deleteSelected);

  // Zoom controls
  document.getElementById('btn-zoom-in').addEventListener('click', () => {
    setZoom((window.graphState.zoom || 1) + 0.15);
  });
  document.getElementById('btn-zoom-out').addEventListener('click', () => {
    setZoom((window.graphState.zoom || 1) - 0.15);
  });
  document.getElementById('btn-zoom-reset').addEventListener('click', () => {
    setZoom(1);
  });

  // Dataset Upload & Download (Node-Link JSON, GML, Edge List)
  const fileInput = document.getElementById('dataset-file-input');
  const statusEl = document.getElementById('dataset-status');

  function showDatasetStatus(msg, isError) {
    if (!statusEl) return;
    statusEl.textContent = msg;
    statusEl.classList.toggle('is-error', Boolean(isError));
    clearTimeout(showDatasetStatus._t);
    showDatasetStatus._t = setTimeout(() => {
      statusEl.textContent = '';
      statusEl.classList.remove('is-error');
    }, isError ? 5000 : 3500);
  }

  document.getElementById('btn-upload').addEventListener('click', () => {
    fileInput.value = '';
    fileInput.click();
  });

  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const container = document.getElementById('canvas-container');
        const parsed = window.GraphIO.parseDataset(
          String(reader.result || ''),
          file.name,
          container.clientWidth || 900,
          container.clientHeight || 600
        );
        const s = window.graphState;
        s.nodes = parsed.nodes;
        s.edges = parsed.edges;
        s.directed = parsed.directed;
        s.nextNodeId = parsed.nextNodeId;
        s.selectedNodeId = null;
        s.selectedEdgeIndex = null;
        s.pendingEdgeSource = null;
        document.getElementById('param-directed').checked = s.directed;
        clearAlgoStatus();
        syncGraphUI();
        if (currentP5Instance && typeof currentP5Instance.redraw === 'function') {
          currentP5Instance.redraw();
        }
        showDatasetStatus(`Loaded ${parsed.format}: ${s.nodes.length} nodes, ${s.edges.length} edges.`, false);
      } catch (err) {
        showDatasetStatus(`Upload error: ${err && err.message ? err.message : String(err)}`, true);
      }
    };
    reader.onerror = () => {
      showDatasetStatus('Could not read the selected file.', true);
    };
    reader.readAsText(file);
  });

  document.getElementById('btn-download').addEventListener('click', () => {
    const json = window.GraphIO.serializeNodeLinkJSON(window.graphState);
    const stamp = new Date().toISOString().slice(0, 10);
    window.GraphIO.triggerDownload(json, `dynamic-graph-${stamp}.json`);
    showDatasetStatus('Downloaded Node-Link JSON.', false);
  });

  // Toggle Code Editor Sidebar
  const mainEl = document.querySelector('main');
  const toggleCodeBtn = document.getElementById('btn-toggle-code');
  toggleCodeBtn.addEventListener('click', () => {
    const collapsed = mainEl.classList.toggle('editor-collapsed');
    toggleCodeBtn.textContent = collapsed ? 'Show Code' : 'Hide Code';
    toggleCodeBtn.setAttribute('aria-expanded', String(!collapsed));
    if (currentP5Instance && typeof currentP5Instance.windowResized === 'function') {
      requestAnimationFrame(() => currentP5Instance.windowResized());
    }
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', e => {
    const tag = (e.target && e.target.tagName) || '';
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (e.key === 'Escape') {
      if (window.graphState.pendingEdgeSource !== null) {
        window.graphState.pendingEdgeSource = null;
        syncGraphUI();
      } else if (window.graphState.mode !== 'select') {
        setMode('select');
      }
      return;
    }
    if (!isTyping && (e.key === 'Delete' || e.key === 'Backspace')) {
      deleteSelected();
    }
  });

  // Code editor runner
  const codeEditor = document.getElementById('code-editor');
  defaultSketchCode = window.createGraphSketch
    ? `return ${window.createGraphSketch.toString()};`
    : '';
  codeEditor.value = defaultSketchCode;

  document.getElementById('btn-run-code').addEventListener('click', () => {
    runSketchCode(codeEditor.value);
  });
  document.getElementById('btn-reset-code').addEventListener('click', () => {
    codeEditor.value = defaultSketchCode;
    runSketchCode(defaultSketchCode);
  });
  document.getElementById('btn-copy-code').addEventListener('click', () => {
    const editorStatus = document.getElementById('editor-status');
    const done = msg => {
      editorStatus.textContent = msg;
      clearTimeout(done._t);
      done._t = setTimeout(() => { editorStatus.textContent = ''; }, 2500);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(codeEditor.value)
        .then(() => done('Code copied.'))
        .catch(() => done('Could not copy.'));
    } else {
      const ta = document.createElement('textarea');
      ta.value = codeEditor.value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        done('Code copied.');
      } catch (err) {
        done('Could not copy.');
      }
      document.body.removeChild(ta);
    }
  });

  // Keep canvas responsive when container resizes (e.g., toggling code panel)
  const container = document.getElementById('canvas-container');
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (currentP5Instance && typeof currentP5Instance.windowResized === 'function') {
        currentP5Instance.windowResized();
      }
    });
    ro.observe(container);
  }

  generateGraph();
  runSketchCode(defaultSketchCode);
});
