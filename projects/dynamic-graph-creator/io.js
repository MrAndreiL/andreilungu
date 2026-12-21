/* =====================================================================
   Dataset Import / Export (Node-Link JSON, GML, Edge Lists)
   Default download format: NetworkX / D3 compatible Node-Link JSON.
   ===================================================================== */
(function () {
  function round2(n) {
    return Math.round(Number(n) * 100) / 100;
  }

  function normalizeWeight(raw) {
    const w = parseFloat(raw);
    return Number.isFinite(w) && w > 0 ? round2(w) : 1;
  }

  function mapCommunities(rawValues) {
    // Preserve integer IDs >= 0; map strings/other labels consistently to 1..K.
    const labelMap = new Map();
    let nextId = 1;
    const result = [];
    for (const val of rawValues) {
      if (val === undefined || val === null || val === '') {
        result.push(0);
        continue;
      }
      if (typeof val === 'number' && Number.isInteger(val) && val >= 0) {
        result.push(val);
        if (val >= nextId) nextId = val + 1;
        continue;
      }
      const str = String(val).trim();
      if (/^\d+$/.test(str)) {
        const num = parseInt(str, 10);
        result.push(num);
        if (num >= nextId) nextId = num + 1;
        continue;
      }
      if (!labelMap.has(str)) {
        labelMap.set(str, nextId++);
      }
      result.push(labelMap.get(str));
    }
    return result;
  }

  function buildIdResolver(rawNodes) {
    // Keep integer IDs if all are unique non-negative integers; otherwise remap cleanly to 0..N-1.
    const allInt = rawNodes.length > 0 && rawNodes.every(n => {
      const id = typeof n === 'object' ? n.id : n;
      return (typeof id === 'number' && Number.isInteger(id) && id >= 0) ||
        (typeof id === 'string' && /^\d+$/.test(id.trim()));
    });

    const map = new Map();
    const used = new Set();
    let uniqueInts = allInt;

    if (uniqueInts) {
      for (const n of rawNodes) {
        const raw = typeof n === 'object' ? n.id : n;
        const num = typeof raw === 'number' ? raw : parseInt(String(raw).trim(), 10);
        if (used.has(num)) {
          uniqueInts = false;
          break;
        }
        used.add(num);
      }
    }

    let nextIdx = 0;
    return function resolve(rawId) {
      const key = String(rawId);
      if (map.has(key)) return map.get(key);
      let assigned;
      if (uniqueInts && ((typeof rawId === 'number' && Number.isInteger(rawId) && rawId >= 0) || /^\d+$/.test(key.trim()))) {
        assigned = typeof rawId === 'number' ? rawId : parseInt(key.trim(), 10);
      } else {
        while (used.has(nextIdx)) nextIdx++;
        assigned = nextIdx++;
        used.add(assigned);
      }
      map.set(key, assigned);
      return assigned;
    };
  }

  function placeNodesInCircle(nodes, width, height) {
    const cx = (width || 900) / 2;
    const cy = (height || 600) / 2;
    const radius = Math.min(width || 900, height || 600) * 0.34;
    const n = nodes.length || 1;
    nodes.forEach((node, i) => {
      if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) {
        const angle = (2 * Math.PI * i) / n;
        node.x = cx + Math.cos(angle) * radius + (Math.random() - 0.5) * 14;
        node.y = cy + Math.sin(angle) * radius + (Math.random() - 0.5) * 14;
      }
    });
  }

  function finalizeGraph(rawNodes, rawEdges, directed, canvasW, canvasH, formatLabel) {
    const resolveId = buildIdResolver(rawNodes);
    const commValues = rawNodes.map(n =>
      n.community !== undefined ? n.community :
      n.group !== undefined ? n.group :
      n.cluster !== undefined ? n.cluster :
      n.club !== undefined ? n.club :
      n.gt !== undefined ? n.gt :
      0
    );
    const mappedComms = mapCommunities(commValues);

    const nodesById = new Map();
    const nodes = [];
    rawNodes.forEach((rn, i) => {
      const id = resolveId(rn.id);
      if (nodesById.has(id)) return;
      const node = {
        id,
        x: Number.isFinite(Number(rn.x)) && rn.x !== '' && rn.x !== null && rn.x !== undefined ? Number(rn.x) : NaN,
        y: Number.isFinite(Number(rn.y)) && rn.y !== '' && rn.y !== null && rn.y !== undefined ? Number(rn.y) : NaN,
        vx: 0,
        vy: 0,
        community: mappedComms[i] || 0
      };
      nodesById.set(id, node);
      nodes.push(node);
    });

    const edges = [];
    const seen = new Set();
    for (const re of rawEdges) {
      if (re.source === undefined || re.target === undefined) continue;
      const src = resolveId(re.source);
      const dst = resolveId(re.target);
      if (src === dst) continue;

      if (!nodesById.has(src)) {
        const node = { id: src, x: NaN, y: NaN, vx: 0, vy: 0, community: 0 };
        nodesById.set(src, node);
        nodes.push(node);
      }
      if (!nodesById.has(dst)) {
        const node = { id: dst, x: NaN, y: NaN, vx: 0, vy: 0, community: 0 };
        nodesById.set(dst, node);
        nodes.push(node);
      }

      const key = directed ? `${src}->${dst}` : (src < dst ? `${src}-${dst}` : `${dst}-${src}`);
      if (seen.has(key)) continue;
      seen.add(key);

      edges.push({
        source: src,
        target: dst,
        weight: normalizeWeight(re.weight !== undefined ? re.weight : re.value)
      });
    }

    placeNodesInCircle(nodes, canvasW, canvasH);
    const maxId = nodes.reduce((m, n) => Math.max(m, n.id), -1);

    return {
      nodes,
      edges,
      directed: Boolean(directed),
      nextNodeId: maxId + 1,
      format: formatLabel
    };
  }

  function parseNodeLinkJSON(text, canvasW, canvasH) {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object') {
      throw new Error('JSON file must contain a graph object with "nodes" and "links" (or "edges").');
    }
    const rawNodes = Array.isArray(data.nodes) ? data.nodes : [];
    const rawEdges = Array.isArray(data.links) ? data.links : (Array.isArray(data.edges) ? data.edges : null);
    if (!rawEdges) {
      throw new Error('JSON file must contain a "links" or "edges" array.');
    }
    const directed = Boolean(data.directed);
    return finalizeGraph(rawNodes, rawEdges, directed, canvasW, canvasH, 'Node-Link JSON');
  }

  function parseGML(text, canvasW, canvasH) {
    const directedMatch = text.match(/\bdirected\s+(\d+)/i);
    const directed = directedMatch ? directedMatch[1] === '1' : false;

    const rawNodes = [];
    const rawEdges = [];

    function extractBlocks(keyword) {
      const blocks = [];
      const re = new RegExp(`\\b${keyword}\\s*\\[`, 'gi');
      let m;
      while ((m = re.exec(text)) !== null) {
        let depth = 1;
        let i = re.lastIndex;
        while (i < text.length && depth > 0) {
          if (text[i] === '[') depth++;
          else if (text[i] === ']') depth--;
          i++;
        }
        blocks.push(text.slice(re.lastIndex, i - 1));
      }
      return blocks;
    }

    function parseAttrs(block) {
      const obj = {};
      const attrRe = /([A-Za-z_][A-Za-z0-9_]*)\s+("([^"]*)"|[^\s\[\]]+)/g;
      let am;
      while ((am = attrRe.exec(block)) !== null) {
        const key = am[1].toLowerCase();
        const val = am[3] !== undefined ? am[3] : (Number.isNaN(Number(am[2])) ? am[2] : Number(am[2]));
        obj[key] = val;
      }
      return obj;
    }

    for (const blk of extractBlocks('node')) {
      const attrs = parseAttrs(blk);
      if (attrs.id !== undefined) {
        rawNodes.push({
          id: attrs.id,
          community: attrs.community !== undefined ? attrs.community :
            attrs.gt !== undefined ? attrs.gt :
            attrs.group !== undefined ? attrs.group :
            attrs.value !== undefined ? attrs.value :
            attrs.club,
          x: attrs.x,
          y: attrs.y
        });
      }
    }

    for (const blk of extractBlocks('edge')) {
      const attrs = parseAttrs(blk);
      if (attrs.source !== undefined && attrs.target !== undefined) {
        rawEdges.push({
          source: attrs.source,
          target: attrs.target,
          weight: attrs.weight !== undefined ? attrs.weight : attrs.value
        });
      }
    }

    if (rawNodes.length === 0 && rawEdges.length === 0) {
      throw new Error('Could not find any GML node or edge blocks.');
    }

    return finalizeGraph(rawNodes, rawEdges, directed, canvasW, canvasH, 'GML');
  }

  function parseEdgeList(text, canvasW, canvasH) {
    const lines = text.split(/\r?\n/);
    const rawEdges = [];
    const seenNodeIds = new Set();
    const rawNodes = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('#') || line.startsWith('%') || line.startsWith('//')) continue;

      const parts = line.split(/[\s,;]+/).filter(Boolean);
      if (parts.length < 2) continue;

      // Skip common CSV/TSV header lines
      if (rawEdges.length === 0 && /^(source|src|from|node1|u)$/i.test(parts[0]) && /^(target|dst|to|node2|v)$/i.test(parts[1])) {
        continue;
      }

      const u = parts[0];
      const v = parts[1];
      const w = parts.length >= 3 ? parts[2] : 1;

      if (!seenNodeIds.has(u)) {
        seenNodeIds.add(u);
        rawNodes.push({ id: u });
      }
      if (!seenNodeIds.has(v)) {
        seenNodeIds.add(v);
        rawNodes.push({ id: v });
      }
      rawEdges.push({ source: u, target: v, weight: w });
    }

    if (rawEdges.length === 0) {
      throw new Error('No edges found. Expected lines of "source target [weight]".');
    }

    return finalizeGraph(rawNodes, rawEdges, false, canvasW, canvasH, 'Edge List');
  }

  function parseDataset(text, filename, canvasW, canvasH) {
    const ext = (filename || '').toLowerCase().split('.').pop();
    const trimmed = (text || '').trim();
    if (!trimmed) {
      throw new Error('Uploaded file is empty.');
    }

    if (ext === 'json' || trimmed.startsWith('{')) {
      return parseNodeLinkJSON(trimmed, canvasW, canvasH);
    }
    if (ext === 'gml' || /\bgraph\s*\[/i.test(trimmed)) {
      return parseGML(trimmed, canvasW, canvasH);
    }
    return parseEdgeList(trimmed, canvasW, canvasH);
  }

  function serializeNodeLinkJSON(state) {
    const payload = {
      directed: Boolean(state.directed),
      multigraph: false,
      graph: {
        name: 'dynamic-graph'
      },
      nodes: state.nodes.map(n => ({
        id: n.id,
        community: n.community || 0,
        x: round2(n.x),
        y: round2(n.y)
      })),
      links: state.edges.map(e => ({
        source: e.source,
        target: e.target,
        weight: round2(e.weight)
      }))
    };
    return JSON.stringify(payload, null, 2);
  }

  function triggerDownload(content, filename) {
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  window.GraphIO = {
    parseDataset,
    serializeNodeLinkJSON,
    triggerDownload
  };
})();
