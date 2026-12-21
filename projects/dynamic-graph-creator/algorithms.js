/* =====================================================================
   Weighted Community Detection Algorithms: Louvain & Leiden
   Pure JS, zero dependencies. Works on undirected weighted graphs;
   directed graphs are symmetrized by summing edge weights per pair.
   ===================================================================== */
(function () {
  const EPS = 1e-10;
  const GAMMA = 1.0;

  // Deterministic PRNG (Mulberry32) for reproducible Leiden refinement
  function makeRng(seed) {
    let t = seed >>> 0;
    return function () {
      t += 0x6D2B79F5;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Build weighted undirected graph representation with integer indices 0..n-1
  function buildGraph(nodes, edges) {
    const n = nodes.length;
    const idToIdx = new Map();
    const idxToId = new Array(n);
    for (let i = 0; i < n; i++) {
      idToIdx.set(nodes[i].id, i);
      idxToId[i] = nodes[i].id;
    }

    const adj = Array.from({ length: n }, () => new Map());
    const selfLoops = new Array(n).fill(0);

    for (const e of edges) {
      const u = idToIdx.get(e.source);
      const v = idToIdx.get(e.target);
      if (u === undefined || v === undefined) continue;
      const parsedW = Number(e.weight);
      const w = Number.isFinite(parsedW) ? Math.max(0, parsedW) : 1;
      if (w === 0) continue;
      if (u === v) {
        selfLoops[u] += w;
      } else {
        adj[u].set(v, (adj[u].get(v) || 0) + w);
        adj[v].set(u, (adj[v].get(u) || 0) + w);
      }
    }

    const deg = new Array(n).fill(0);
    let twoM = 0;
    for (let i = 0; i < n; i++) {
      let s = 2 * selfLoops[i];
      for (const w of adj[i].values()) s += w;
      deg[i] = s;
      twoM += s;
    }

    return { n, adj, selfLoops, deg, twoM, idxToId };
  }

  function computeModularity(g, comm, gamma) {
    if (g.twoM <= EPS) return 0;
    const kTot = new Map();
    const kIn = new Map();

    for (let i = 0; i < g.n; i++) {
      const c = comm[i];
      kTot.set(c, (kTot.get(c) || 0) + g.deg[i]);
      kIn.set(c, (kIn.get(c) || 0) + 2 * g.selfLoops[i]);
      for (const [j, w] of g.adj[i].entries()) {
        if (comm[j] === c) {
          kIn.set(c, (kIn.get(c) || 0) + w);
        }
      }
    }

    let q = 0;
    for (const [c, tot] of kTot.entries()) {
      const inn = kIn.get(c) || 0;
      q += inn / g.twoM - gamma * (tot / g.twoM) * (tot / g.twoM);
    }
    return q;
  }

  function aggregateGraph(g, partition) {
    // Map partition labels to contiguous 0..k-1
    const labelMap = new Map();
    const nodeToSuper = new Array(g.n);
    let k = 0;
    for (let i = 0; i < g.n; i++) {
      const c = partition[i];
      if (!labelMap.has(c)) labelMap.set(c, k++);
      nodeToSuper[i] = labelMap.get(c);
    }

    const adj = Array.from({ length: k }, () => new Map());
    const selfLoops = new Array(k).fill(0);

    for (let i = 0; i < g.n; i++) {
      const si = nodeToSuper[i];
      selfLoops[si] += g.selfLoops[i];
      for (const [j, w] of g.adj[i].entries()) {
        if (j < i) continue; // count each undirected edge once
        const sj = nodeToSuper[j];
        if (si === sj) {
          selfLoops[si] += w;
        } else {
          adj[si].set(sj, (adj[si].get(sj) || 0) + w);
          adj[sj].set(si, (adj[sj].get(si) || 0) + w);
        }
      }
    }

    const deg = new Array(k).fill(0);
    let twoM = 0;
    for (let i = 0; i < k; i++) {
      let s = 2 * selfLoops[i];
      for (const w of adj[i].values()) s += w;
      deg[i] = s;
      twoM += s;
    }

    return {
      graph: { n: k, adj, selfLoops, deg, twoM },
      nodeToSuper
    };
  }

  // Relabel communities 1..K sorted by descending size (0 reserved for unassigned)
  function relabelAndFormat(origGraph, assignment, gamma) {
    const counts = new Map();
    for (const c of assignment) {
      counts.set(c, (counts.get(c) || 0) + 1);
    }
    const sorted = Array.from(counts.keys()).sort((a, b) => {
      const diff = counts.get(b) - counts.get(a);
      return diff !== 0 ? diff : a - b;
    });
    const remap = new Map();
    sorted.forEach((oldC, idx) => remap.set(oldC, idx + 1));

    const communities = new Map();
    for (let i = 0; i < origGraph.n; i++) {
      communities.set(origGraph.idxToId[i], remap.get(assignment[i]));
    }

    const q = computeModularity(origGraph, assignment, gamma);
    return {
      communities,
      modularity: q,
      count: sorted.length
    };
  }

  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  /* -------------------------------------------------------------------
     Louvain Algorithm (Blondel et al., 2008)
     ------------------------------------------------------------------- */
  function louvainLocalMove(g, comm, gamma, rng) {
    const n = g.n;
    const commTot = new Array(n).fill(0);
    const commSize = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      commTot[comm[i]] += g.deg[i];
      commSize[comm[i]]++;
    }

    let anyChange = false;
    const order = Array.from({ length: n }, (_, i) => i);

    for (let pass = 0; pass < 60; pass++) {
      let movedInPass = false;
      shuffle(order, rng);

      for (const i of order) {
        const ci = comm[i];
        const ki = g.deg[i];
        if (ki === 0) continue;

        const nbrWeights = new Map();
        for (const [j, w] of g.adj[i].entries()) {
          const cj = comm[j];
          nbrWeights.set(cj, (nbrWeights.get(cj) || 0) + w);
        }

        // Temporarily remove node i from its current community
        commTot[ci] -= ki;
        commSize[ci]--;

        const removeCost = (nbrWeights.get(ci) || 0) - (gamma * commTot[ci] * ki) / g.twoM;
        let bestComm = ci;
        let bestGain = 0;

        // Consider moving to an empty singleton community if current membership hurts modularity
        if (-removeCost > bestGain + EPS && commSize[ci] > 0) {
          const emptyComm = commSize.findIndex((sz, idx) => idx !== ci && sz === 0);
          if (emptyComm >= 0) {
            bestGain = -removeCost;
            bestComm = emptyComm;
          }
        }

        for (const [c, kIn] of nbrWeights.entries()) {
          if (c === ci) continue;
          const gain = kIn - (gamma * commTot[c] * ki) / g.twoM - removeCost;
          if (gain > bestGain + EPS) {
            bestGain = gain;
            bestComm = c;
          }
        }

        comm[i] = bestComm;
        commTot[bestComm] += ki;
        commSize[bestComm]++;
        if (bestComm !== ci) {
          movedInPass = true;
          anyChange = true;
        }
      }

      if (!movedInPass) break;
    }
    return anyChange;
  }

  function runLouvain(nodes, edges, gamma = GAMMA) {
    if (!nodes.length) return { communities: new Map(), modularity: 0, count: 0 };
    const orig = buildGraph(nodes, edges);
    if (orig.twoM <= EPS) {
      const assignment = Array.from({ length: orig.n }, (_, i) => i);
      return relabelAndFormat(orig, assignment, gamma);
    }

    const rng = makeRng(42);
    let g = orig;
    let nodeToFinal = Array.from({ length: orig.n }, (_, i) => i);
    let prevQ = -Infinity;

    for (let level = 0; level < 20; level++) {
      const comm = Array.from({ length: g.n }, (_, i) => i);
      const moved = louvainLocalMove(g, comm, gamma, rng);
      const curQ = computeModularity(g, comm, gamma);

      const { graph: nextG, nodeToSuper } = aggregateGraph(g, comm);
      nodeToFinal = nodeToFinal.map(idx => nodeToSuper[idx]);

      if (!moved || nextG.n === g.n || curQ - prevQ <= 1e-7) {
        break;
      }
      prevQ = curQ;
      g = nextG;
    }

    return relabelAndFormat(orig, nodeToFinal, gamma);
  }

  /* -------------------------------------------------------------------
     Leiden Algorithm (Traag, Waltman & van Eck, 2019)
     Phase 1: Queue-based fast local moving
     Phase 2: Refinement within each Phase-1 community
     Phase 3: Aggregation from refined partition, initialized with P
     ------------------------------------------------------------------- */
  function leidenFastMove(g, comm, gamma, rng) {
    const n = g.n;
    const commTot = new Map();
    let nextEmptyComm = 0;
    for (let i = 0; i < n; i++) {
      commTot.set(comm[i], (commTot.get(comm[i]) || 0) + g.deg[i]);
      if (comm[i] >= nextEmptyComm) nextEmptyComm = comm[i] + 1;
    }

    const queue = shuffle(Array.from({ length: n }, (_, i) => i), rng);
    const inQueue = new Array(n).fill(true);
    let anyChange = false;
    let steps = 0;
    const maxSteps = n * 40 + 100;

    while (queue.length > 0 && steps < maxSteps) {
      steps++;
      const i = queue.shift();
      inQueue[i] = false;

      const ki = g.deg[i];
      if (ki === 0) continue;
      const ci = comm[i];

      const nbrWeights = new Map();
      for (const [j, w] of g.adj[i].entries()) {
        const cj = comm[j];
        nbrWeights.set(cj, (nbrWeights.get(cj) || 0) + w);
      }

      const oldTot = (commTot.get(ci) || 0) - ki;
      commTot.set(ci, oldTot);
      const removeCost = (nbrWeights.get(ci) || 0) - (gamma * oldTot * ki) / g.twoM;

      let bestComm = ci;
      let bestGain = 0;
      let movedToEmpty = false;

      // In Leiden fast local moving, a node may also move into a new singleton community
      if (-removeCost > bestGain + EPS && oldTot > EPS) {
        bestGain = -removeCost;
        bestComm = nextEmptyComm;
        movedToEmpty = true;
      }

      for (const [c, kIn] of nbrWeights.entries()) {
        if (c === ci) continue;
        const cTot = commTot.get(c) || 0;
        const gain = kIn - (gamma * cTot * ki) / g.twoM - removeCost;
        if (gain > bestGain + EPS) {
          bestGain = gain;
          bestComm = c;
          movedToEmpty = false;
        }
      }

      if (movedToEmpty) {
        nextEmptyComm++;
      }

      comm[i] = bestComm;
      commTot.set(bestComm, (commTot.get(bestComm) || 0) + ki);

      if (bestComm !== ci) {
        anyChange = true;
        for (const j of g.adj[i].keys()) {
          if (comm[j] !== bestComm && !inQueue[j]) {
            queue.push(j);
            inQueue[j] = true;
          }
        }
      }
    }

    return anyChange;
  }

  function leidenRefine(g, partition, gamma, rng) {
    const n = g.n;
    const theta = 0.01;
    // Start with singleton refined partition
    const refined = Array.from({ length: n }, (_, i) => i);
    const refTot = Array.from({ length: n }, (_, i) => g.deg[i]);
    const refMembers = Array.from({ length: n }, (_, i) => [i]);

    // Group nodes by Phase-1 community S
    const sets = new Map();
    for (let i = 0; i < n; i++) {
      const s = partition[i];
      if (!sets.has(s)) sets.set(s, []);
      sets.get(s).push(i);
    }

    for (const members of sets.values()) {
      if (members.length <= 1) continue;
      const memberSet = new Set(members);
      let sTot = 0;
      for (const v of members) sTot += g.deg[v];

      // Precompute each node's weight to S \ {v}
      const weightToS = new Map();
      for (const v of members) {
        let wSum = 0;
        for (const [u, w] of g.adj[v].entries()) {
          if (memberSet.has(u)) wSum += w;
        }
        weightToS.set(v, wSum);
      }

      // Track cut weight between each refined sub-community and S \ T
      const subCutToS = new Map();
      for (const v of members) {
        subCutToS.set(v, weightToS.get(v));
      }

      const order = shuffle(members.slice(), rng);
      for (const v of order) {
        // Only move v if it is currently alone in its refined sub-community
        if (refMembers[refined[v]].length !== 1) continue;
        const kv = g.deg[v];
        const thresholdV = (gamma * kv * (sTot - kv)) / g.twoM;
        if (weightToS.get(v) + EPS < thresholdV) continue;

        // Collect well-connected candidate sub-communities T inside S
        const nbrSubW = new Map();
        for (const [u, w] of g.adj[v].entries()) {
          if (!memberSet.has(u)) continue;
          const tu = refined[u];
          if (tu === refined[v]) continue;
          nbrSubW.set(tu, (nbrSubW.get(tu) || 0) + w);
        }

        const candidates = [];
        let maxScore = -Infinity;
        for (const [t, kIn] of nbrSubW.entries()) {
          const kt = refTot[t];
          const cutT = subCutToS.get(t) || 0;
          const thresholdT = (gamma * kt * (sTot - kt)) / g.twoM;
          if (cutT + EPS < thresholdT) continue;

          const gain = kIn - (gamma * kt * kv) / g.twoM;
          if (gain >= -EPS) {
            const score = gain / theta;
            if (score > maxScore) maxScore = score;
            candidates.push({ t, score });
          }
        }

        if (candidates.length === 0) continue;

        // Softmax sampling weighted by exp(gain / theta)
        let expSum = 0;
        const probs = candidates.map(c => {
          const p = Math.exp(Math.max(-50, c.score - maxScore));
          expSum += p;
          return p;
        });

        let r = rng() * expSum;
        let chosen = candidates[candidates.length - 1].t;
        for (let k = 0; k < candidates.length; k++) {
          r -= probs[k];
          if (r <= 0) {
            chosen = candidates[k].t;
            break;
          }
        }

        // Merge singleton v into refined sub-community chosen
        const oldSub = refined[v];
        const newSub = chosen;
        const wVtoNew = nbrSubW.get(newSub) || 0;
        const wVtoS = weightToS.get(v);
        const prevCut = subCutToS.get(newSub) || 0;
        // Cut(T U {v}, S \ (T U {v})) = cut(T) + w(v, S\v) - 2*w(v, T)
        subCutToS.set(newSub, prevCut + wVtoS - 2 * wVtoNew);

        refMembers[oldSub] = [];
        refMembers[newSub].push(v);
        refTot[oldSub] = 0;
        refTot[newSub] += kv;
        refined[v] = newSub;
      }
    }

    return refined;
  }

  function runLeiden(nodes, edges, gamma = GAMMA) {
    if (!nodes.length) return { communities: new Map(), modularity: 0, count: 0 };
    const orig = buildGraph(nodes, edges);
    if (orig.twoM <= EPS) {
      const assignment = Array.from({ length: orig.n }, (_, i) => i);
      return relabelAndFormat(orig, assignment, gamma);
    }

    const rng = makeRng(1337);
    let g = orig;
    let nodeToFinal = Array.from({ length: orig.n }, (_, i) => i);
    // Initial partition: singletons
    let partition = Array.from({ length: g.n }, (_, i) => i);

    for (let level = 0; level < 25; level++) {
      leidenFastMove(g, partition, gamma, rng);

      // Count distinct communities in Phase-1 partition
      const uniqueP = new Set(partition);
      if (uniqueP.size === g.n) {
        break;
      }

      // Refine within Phase-1 communities to guarantee well-connected clusters
      const refined = leidenRefine(g, partition, gamma, rng);
      const { graph: nextG, nodeToSuper } = aggregateGraph(g, refined);

      // Preserve parent Phase-1 communities for super-nodes
      const nextPartition = new Array(nextG.n).fill(0);
      for (let i = 0; i < g.n; i++) {
        nextPartition[nodeToSuper[i]] = partition[i];
      }

      // Remap final node assignments through the refined aggregation
      nodeToFinal = nodeToFinal.map(idx => nodeToSuper[idx]);

      // Normalize nextPartition labels to 0..m-1
      const pMap = new Map();
      let nextP = 0;
      for (let s = 0; s < nextG.n; s++) {
        const p = nextPartition[s];
        if (!pMap.has(p)) pMap.set(p, nextP++);
        nextPartition[s] = pMap.get(p);
      }

      if (nextG.n === g.n) {
        break;
      }

      g = nextG;
      partition = nextPartition;
    }

    return relabelAndFormat(orig, nodeToFinal, gamma);
  }

  window.CommunityAlgorithms = {
    runLouvain,
    runLeiden
  };
})();
