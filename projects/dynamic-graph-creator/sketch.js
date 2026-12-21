// Editable p5.js instance-mode sketch for Dynamic Graph Creator.
// Reads shared state from window.graphState (nodes, edges, mode, directed, etc.)
// Edit drawing, colors, or force-layout logic in the editor and click "Run Code".

window.createGraphSketch = function sketch(p) {
  let draggingNode = null;
  let hoveredNodeId = null;
  let hoveredEdgeIndex = null;

  p.setup = function () {
    const container = document.getElementById('canvas-container');
    const w = container.clientWidth || 900;
    const h = container.clientHeight || 600;
    p.createCanvas(w, h);
    p.textFont('system-ui, -apple-system, sans-serif');
  };

  p.windowResized = function () {
    const container = document.getElementById('canvas-container');
    if (container && container.clientWidth > 0) {
      p.resizeCanvas(container.clientWidth, container.clientHeight || 600);
    }
  };

  function getNode(id) {
    return window.graphState.nodes.find(n => n.id === id);
  }

  function screenToWorld(sx, sy) {
    const z = window.graphState.zoom || 1;
    const cx = p.width / 2;
    const cy = p.height / 2;
    return {
      x: (sx - cx) / z + cx,
      y: (sy - cy) / z + cy
    };
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
    if (l2 === 0) return p.dist(px, py, x1, y1);
    let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
    t = Math.max(0, Math.min(1, t));
    return p.dist(px, py, x1 + t * (x2 - x1), y1 + t * (y2 - y1));
  }

  function findHoveredNode() {
    const m = screenToWorld(p.mouseX, p.mouseY);
    const nodes = window.graphState.nodes;
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (p.dist(m.x, m.y, nodes[i].x, nodes[i].y) <= 18) {
        return nodes[i];
      }
    }
    return null;
  }

  function findHoveredEdgeIndex() {
    const s = window.graphState;
    const m = screenToWorld(p.mouseX, p.mouseY);
    const z = s.zoom || 1;
    let bestIdx = null;
    let bestDist = 10 / Math.max(0.5, z);
    for (let i = 0; i < s.edges.length; i++) {
      const e = s.edges[i];
      const a = getNode(e.source);
      const b = getNode(e.target);
      if (!a || !b) continue;
      const d = distToSegment(m.x, m.y, a.x, a.y, b.x, b.y);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function updateHover() {
    const inside = p.mouseX >= 0 && p.mouseX <= p.width && p.mouseY >= 0 && p.mouseY <= p.height;
    if (!inside) {
      hoveredNodeId = null;
      hoveredEdgeIndex = null;
      return;
    }
    const mode = window.graphState.mode || 'select';
    const hn = findHoveredNode();
    if (mode === 'set-weight' || mode === 'inc-weight' || mode === 'dec-weight') {
      hoveredNodeId = null;
      hoveredEdgeIndex = findHoveredEdgeIndex();
    } else if (mode === 'add-edge' || mode === 'assign-comm') {
      hoveredNodeId = hn ? hn.id : null;
      hoveredEdgeIndex = null;
    } else {
      hoveredNodeId = hn ? hn.id : null;
      hoveredEdgeIndex = hoveredNodeId === null ? findHoveredEdgeIndex() : null;
    }

    if (draggingNode) {
      p.cursor('grabbing');
    } else if (mode === 'add-edge') {
      p.cursor(hoveredNodeId !== null ? 'pointer' : 'crosshair');
    } else if (mode === 'set-weight' || mode === 'inc-weight' || mode === 'dec-weight') {
      p.cursor(hoveredEdgeIndex !== null ? 'pointer' : 'default');
    } else if (mode === 'assign-comm' || mode === 'remove') {
      p.cursor(hoveredNodeId !== null || hoveredEdgeIndex !== null ? 'pointer' : 'default');
    } else {
      p.cursor(hoveredNodeId !== null ? 'grab' : hoveredEdgeIndex !== null ? 'pointer' : 'default');
    }
  }

  function applyForces() {
    const s = window.graphState;
    if (!s.physics) return;
    const nodes = s.nodes;
    const edges = s.edges;
    const repulsion = 2800;
    const springLen = 125;
    const springK = 0.025;
    const gravity = 0.014;
    const damping = 0.82;
    const cx = p.width / 2;
    const cy = p.height / 2;

    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d2 = dx * dx + dy * dy + 0.01;
        let d = Math.sqrt(d2);
        let f = repulsion / d2;
        let fx = (dx / d) * f;
        let fy = (dy / d) * f;
        a.vx -= fx; a.vy -= fy;
        b.vx += fx; b.vy += fy;
      }
    }

    for (let e of edges) {
      const a = getNode(e.source);
      const b = getNode(e.target);
      if (!a || !b) continue;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      let f = (d - springLen) * springK;
      let fx = (dx / d) * f;
      let fy = (dy / d) * f;
      a.vx += fx; a.vy += fy;
      b.vx -= fx; b.vy -= fy;
    }

    const pad = 28;
    for (let n of nodes) {
      if (n === draggingNode) {
        n.vx = 0; n.vy = 0;
        continue;
      }
      n.vx = (n.vx + (cx - n.x) * gravity) * damping;
      n.vy = (n.vy + (cy - n.y) * gravity) * damping;
      n.x = p.constrain(n.x + n.vx, pad, p.width - pad);
      n.y = p.constrain(n.y + n.vy, pad, p.height - pad);
    }
  }

  function drawArrow(x1, y1, x2, y2, rOffset) {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const tipX = x2 - Math.cos(angle) * rOffset;
    const tipY = y2 - Math.sin(angle) * rOffset;
    const size = 8;
    p.push();
    p.translate(tipX, tipY);
    p.rotate(angle);
    p.noStroke();
    p.triangle(0, 0, -size, -size * 0.48, -size, size * 0.48);
    p.pop();
  }

  p.draw = function () {
    const s = window.graphState;
    const mode = s.mode || 'select';
    const isDark = window.getIsDarkMode ? window.getIsDarkMode() : false;
    const palette = {
      bg: isDark ? '#161616' : '#ffffff',
      edge: isDark ? '#5a5f66' : '#999999',
      edgeSelected: isDark ? '#6ea8fe' : '#1a4d8f',
      edgeHover: isDark ? '#9ec5fe' : '#0f3261',
      danger: isDark ? '#f28b82' : '#9e2a2b',
      arrow: isDark ? '#8b949e' : '#666666',
      labelBg: isDark ? [22, 22, 22, 235] : [255, 255, 255, 230],
      labelText: isDark ? '#d4d4d4' : '#444444',
      unassignedFill: isDark ? '#2e3238' : '#e6e6e6',
      unassignedStroke: isDark ? '#8b949e' : '#333333',
      unassignedText: isDark ? '#e6e6e6' : '#222222',
      assignedStroke: isDark ? 'rgba(255,255,255,0.28)' : null
    };

    p.background(palette.bg);
    applyForces();
    updateHover();

    const zoom = s.zoom || 1;
    const wm = screenToWorld(p.mouseX, p.mouseY);

    p.push();
    p.translate(p.width / 2, p.height / 2);
    p.scale(zoom);
    p.translate(-p.width / 2, -p.height / 2);

    // Rubber-band preview line when adding an edge interactively
    if (mode === 'add-edge' && s.pendingEdgeSource !== null) {
      const src = getNode(s.pendingEdgeSource);
      if (src) {
        const targetNode = hoveredNodeId !== null && hoveredNodeId !== src.id ? getNode(hoveredNodeId) : null;
        const tx = targetNode ? targetNode.x : wm.x;
        const ty = targetNode ? targetNode.y : wm.y;
        p.push();
        p.stroke(palette.edgeSelected);
        p.strokeWeight(2);
        p.drawingContext.setLineDash([6, 5]);
        p.line(src.x, src.y, tx, ty);
        p.drawingContext.setLineDash([]);
        p.pop();
      }
    }

    // Draw edges
    for (let i = 0; i < s.edges.length; i++) {
      const e = s.edges[i];
      const a = getNode(e.source);
      const b = getNode(e.target);
      if (!a || !b) continue;

      const isSelected = (s.selectedEdgeIndex === i);
      const isHovered = (hoveredEdgeIndex === i);
      const isDangerHover = (isHovered && mode === 'remove');
      const sw = p.constrain(1 + e.weight * 0.45, 1, 5.5);

      const strokeColor = isDangerHover
        ? palette.danger
        : isSelected
          ? palette.edgeSelected
          : isHovered
            ? palette.edgeHover
            : palette.edge;

      p.stroke(strokeColor);
      p.strokeWeight(isSelected || isHovered ? sw + 1.4 : sw);
      p.line(a.x, a.y, b.x, b.y);

      if (s.directed) {
        p.fill(isDangerHover ? palette.danger : isSelected || isHovered ? palette.edgeSelected : palette.arrow);
        drawArrow(a.x, a.y, b.x, b.y, 19);
      }

      // Edge weight label near midpoint
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const label = Number(e.weight).toFixed(1).replace(/\.0$/, '');
      p.noStroke();
      p.fill(...palette.labelBg);
      p.rectMode(p.CENTER);
      p.rect(mx, my, label.length * 7 + 8, 16, 2);
      p.fill(isDangerHover ? palette.danger : isSelected || isHovered ? palette.edgeSelected : palette.labelText);
      p.textAlign(p.CENTER, p.CENTER);
      p.textSize(11);
      p.text(label, mx, my);
    }

    // Draw nodes
    const r = 16;
    const paletteIds = Object.keys(s.communityColors).map(Number).filter(id => id > 0);
    for (let n of s.nodes) {
      const isUnassigned = (n.community === 0 || n.community === undefined || n.community === null);
      const colorKey = s.communityColors[n.community]
        ? n.community
        : (!isUnassigned && paletteIds.length ? paletteIds[(Math.abs(n.community) - 1) % paletteIds.length] : 0);
      const comm = s.communityColors[colorKey] || s.communityColors[0];
      const isSelected = (s.selectedNodeId === n.id);
      const isPending = (mode === 'add-edge' && s.pendingEdgeSource === n.id);
      const isHovered = (hoveredNodeId === n.id);
      const isDangerHover = (isHovered && mode === 'remove');

      if (isSelected || isPending || isHovered) {
        p.noFill();
        p.stroke(isDangerHover ? palette.danger : palette.edgeSelected);
        p.strokeWeight(isPending ? 2.5 : isSelected ? 2.5 : 1.75);
        if (isPending) p.drawingContext.setLineDash([4, 3]);
        p.circle(n.x, n.y, r * 2 + 10);
        if (isPending) p.drawingContext.setLineDash([]);
      }

      p.fill(isUnassigned ? palette.unassignedFill : comm.fill);
      p.stroke(
        isDangerHover
          ? palette.danger
          : isSelected || isPending
            ? palette.edgeSelected
            : isUnassigned
              ? palette.unassignedStroke
              : (palette.assignedStroke || comm.stroke)
      );
      p.strokeWeight(isSelected || isPending ? 2 : 1.5);
      p.circle(n.x, n.y, r * 2);

      p.noStroke();
      p.fill(isUnassigned ? palette.unassignedText : '#ffffff');
      p.textAlign(p.CENTER, p.CENTER);
      p.textSize(12);
      p.text(n.id, n.x, n.y + 0.5);
    }

    p.pop();
  };

  p.mousePressed = function () {
    if (p.mouseX < 0 || p.mouseX > p.width || p.mouseY < 0 || p.mouseY > p.height) return;
    if (p.mouseButton && p.mouseButton !== p.LEFT) return;

    const s = window.graphState;
    const mode = s.mode || 'select';
    const clickedNode = findHoveredNode();
    const clickedEdgeIdx = clickedNode ? null : findHoveredEdgeIndex();

    if (mode === 'add-edge') {
      if (clickedNode) {
        if (s.pendingEdgeSource === null) {
          s.pendingEdgeSource = clickedNode.id;
          s.selectedNodeId = clickedNode.id;
          s.selectedEdgeIndex = null;
        } else if (s.pendingEdgeSource === clickedNode.id) {
          s.pendingEdgeSource = null;
        } else {
          if (window.addOrUpdateEdge) {
            window.addOrUpdateEdge(s.pendingEdgeSource, clickedNode.id, s.activeWeight);
          }
          s.pendingEdgeSource = null;
        }
      } else {
        s.pendingEdgeSource = null;
      }
      if (window.syncGraphUI) window.syncGraphUI();
      return;
    }

    if (mode === 'set-weight') {
      if (clickedEdgeIdx !== null && window.setEdgeWeightAt) {
        window.setEdgeWeightAt(clickedEdgeIdx, s.activeWeight);
      }
      return;
    }

    if (mode === 'inc-weight' || mode === 'dec-weight') {
      const delta = mode === 'inc-weight' ? s.weightStep : -s.weightStep;
      if (clickedEdgeIdx !== null && window.adjustEdgeWeightAt) {
        window.adjustEdgeWeightAt(clickedEdgeIdx, delta);
      }
      return;
    }

    if (mode === 'assign-comm') {
      if (clickedNode) {
        clickedNode.community = s.activeCommunity;
        s.selectedNodeId = clickedNode.id;
        s.selectedEdgeIndex = null;
        if (window.syncGraphUI) window.syncGraphUI();
      }
      return;
    }

    if (mode === 'remove') {
      if (clickedNode && window.removeNodeById) {
        window.removeNodeById(clickedNode.id);
      } else if (clickedEdgeIdx !== null && window.removeEdgeAt) {
        window.removeEdgeAt(clickedEdgeIdx);
      }
      return;
    }

    // Default: 'select' / drag mode
    if (clickedNode) {
      draggingNode = clickedNode;
      s.selectedNodeId = clickedNode.id;
      s.selectedEdgeIndex = null;
    } else {
      s.selectedNodeId = null;
      s.selectedEdgeIndex = clickedEdgeIdx;
    }
    if (window.syncGraphUI) window.syncGraphUI();
  };

  p.mouseDragged = function () {
    if (draggingNode) {
      const m = screenToWorld(p.mouseX, p.mouseY);
      draggingNode.x = p.constrain(m.x, 20, p.width - 20);
      draggingNode.y = p.constrain(m.y, 20, p.height - 20);
      draggingNode.vx = 0;
      draggingNode.vy = 0;
    }
  };

  p.mouseReleased = function () {
    draggingNode = null;
  };

  p.mouseWheel = function (event) {
    if (p.mouseX < 0 || p.mouseX > p.width || p.mouseY < 0 || p.mouseY > p.height) return;
    if (window.setZoom) {
      const step = event.deltaY < 0 ? 0.1 : -0.1;
      window.setZoom((window.graphState.zoom || 1) + step);
    }
    return false;
  };
};
