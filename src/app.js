import { AGENT_DEFS, createInitialState, stepSimulation } from './engine.js';

let mode = 'LIVE'; // 'LIVE' (Solana SSE) | 'SIM' (Local Demo)
let state = createInitialState();
let selectedAgentId = 'executor';
let logFilter = 'ALL';
let timerId = null;
let eventSource = null;

const els = {
  toggleRunBtn: document.getElementById('toggle-run-btn'),
  runIcon: document.getElementById('run-icon'),
  statusDot: document.getElementById('status-dot'),
  statusText: document.getElementById('status-text'),
  elapsedClock: document.getElementById('elapsed-clock'),
  kpiBalance: document.getElementById('kpi-balance'),
  kpiTrades: document.getElementById('kpi-trades'),
  kpiWins: document.getElementById('kpi-wins'),
  kpiLosses: document.getElementById('kpi-losses'),
  agentsList: document.getElementById('agents-list'),
  checkedCount: document.getElementById('checked-count'),
  tokenStrip: document.getElementById('token-strip'),
  rugBadgeTop: document.getElementById('rug-badge-top'),
  rugRing: document.getElementById('rug-ring'),
  rugNodeSub: document.getElementById('rug-node-sub'),
  execNodeSub: document.getElementById('exec-node-sub'),
  pathRugExec: document.getElementById('path-rug-exec'),
  miniFiltered: document.getElementById('mini-filtered'),
  miniSkipped: document.getElementById('mini-skipped'),
  miniSizer: document.getElementById('mini-sizer'),
  miniSizerSub: document.getElementById('mini-sizer-sub'),
  miniLogger: document.getElementById('mini-logger'),
  miniEquity: document.getElementById('mini-equity'),
  tradeStatusPill: document.getElementById('trade-status-pill'),
  tradeSymbol: document.getElementById('trade-symbol'),
  tradePnl: document.getElementById('trade-pnl'),
  tradeEntry: document.getElementById('trade-entry'),
  tradeExit: document.getElementById('trade-exit'),
  tradeSlip: document.getElementById('trade-slip'),
  tradeSize: document.getElementById('trade-size'),
  tradeReason: document.getElementById('trade-reason'),
  tradeExitReason: document.getElementById('trade-exit-reason'),
  terminalLines: document.getElementById('terminal-lines'),
  terminalFeed: document.getElementById('terminal-feed'),
  barNow: document.getElementById('bar-now'),
  resultStart: document.getElementById('result-start'),
  resultNow: document.getElementById('result-now'),
  resultWl: document.getElementById('result-wl'),
  logTable: document.getElementById('log-table'),
  logFilters: document.getElementById('log-filters'),
  resetBtn: document.getElementById('reset-btn'),
  closePosBtn: document.getElementById('close-pos-btn'),
  speedGroup: document.getElementById('speed-group'),
};

function fmtUsd(val) {
  const sign = val < 0 ? '-' : '';
  return `${sign}$${Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtSignedUsd(val) {
  const sign = val >= 0 ? '+' : '-';
  return `${sign}$${Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtPrice(val) {
  if (!val) return '0.00000';
  if (val < 0.001) return val.toExponential(3);
  return val.toFixed(5);
}

function fmtElapsed(sec) {
  const h = String(Math.floor(sec / 3600)).padStart(2, '0');
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function getAgentLiveNote(id) {
  switch (id) {
    case 'scanner': return state.scannerNext;
    case 'rugcheck': return state.rugcheckLast;
    case 'sizer': return state.sizerNote;
    case 'executor': return state.executorNote;
    case 'logger': return state.loggerNote;
    case 'equity': return `${fmtUsd(state.balance)} • ${state.trades} closes`;
    case 'you': return `${state.logLineCount} lines to read`;
    default: return '';
  }
}

function renderAgents() {
  els.agentsList.innerHTML = AGENT_DEFS.map((ag) => {
    const isActiveStage = state.activeStage === ag.id;
    const isSelected = selectedAgentId === ag.id;
    const badgeStyle = `color:${ag.color};background:${ag.bg};border-color:${ag.border};`;
    return `
      <div class="agent-card ${isActiveStage ? 'active-stage' : ''} ${isSelected ? 'selected' : ''}" data-agent-id="${ag.id}">
        <div class="agent-top">
          <div class="agent-name-row">
            <span>${ag.name}</span>
          </div>
          <span class="agent-badge" style="${badgeStyle}">${ag.badge}</span>
        </div>
        <div class="agent-role">${ag.role}</div>
        <div class="agent-rule" style="color:${ag.color}">${ag.rule}</div>
        <div class="agent-live-note">${getAgentLiveNote(ag.id)}</div>
      </div>
    `;
  }).join('');
}

function renderPipeline() {
  els.checkedCount.textContent = `checked ${state.checkedCount}`;
  els.tokenStrip.innerHTML = (state.scannedTokens || [])
    .map(
      (t) => `
      <div class="token-chip ${t.status}">
        <div class="token-chip-top">
          <span>${t.symbol}</span>
          <span class="token-dot"></span>
        </div>
        <div class="token-chip-sub">${t.meta}</div>
      </div>
    `
    )
    .join('');

  const { sourceSymbol, rugStatus, rugDetail, execStatus, passToExec } = state.flowHighlight;
  els.rugBadgeTop.textContent = rugStatus;
  els.rugBadgeTop.className = 'node-badge-top';
  els.rugRing.className = 'node-ring';

  if (rugStatus === 'PASSED') {
    els.rugBadgeTop.classList.add('passed');
    els.rugRing.classList.add('ring-green');
  } else if (rugStatus === 'SCANNING') {
    els.rugBadgeTop.classList.add('scanning');
    els.rugRing.classList.add('ring-gold');
  } else {
    els.rugRing.classList.add('ring-red');
  }

  els.rugNodeSub.textContent = `${rugStatus} ${sourceSymbol} (${rugDetail})`;
  els.execNodeSub.textContent = execStatus;
  els.execNodeSub.className = `node-sub pill-flat ${execStatus.startsWith('OPEN') ? 'open' : ''}`;
  els.pathRugExec.classList.toggle('active', Boolean(passToExec));
}

function renderLogs() {
  els.terminalLines.textContent = `${state.logLineCount} lines`;
  els.terminalFeed.innerHTML = (state.logs || [])
    .slice(0, 6)
    .map(
      (l) => `
      <div class="term-entry">
        <div class="term-line">
          <span class="term-time">${l.time}</span>
          <span class="term-type ${l.type}">${l.type}</span>
          <span class="term-sym">${l.symbol}</span>
          <span>${l.outcome}</span>
        </div>
        <div class="term-reason">${l.reason}</div>
      </div>
    `
    )
    .join('');

  const filtered =
    logFilter === 'ALL' ? state.logs : state.logs.filter((l) => l.type === logFilter);

  els.logTable.innerHTML = (filtered || [])
    .map((l) => {
      const outcomeCls = l.pnl > 0 ? 'text-green' : l.pnl < 0 ? 'text-red' : 'card-meta';
      return `
        <div class="log-row">
          <span class="log-time">${l.time}</span>
          <span class="log-pill ${l.type}">${l.type}</span>
          <div class="log-main">
            <span class="log-sym">${l.symbol}</span>
            <span class="log-reason">reason: ${l.reason}</span>
          </div>
          <span class="log-outcome ${outcomeCls}">${l.outcome}</span>
        </div>
      `;
    })
    .join('');
}

function render() {
  els.toggleRunBtn.classList.toggle('running', state.running);
  els.runIcon.className = state.running ? 'icon-pause' : 'icon-play';
  els.runIcon.innerHTML = state.running ? '<span></span><span></span>' : '';
  els.statusDot.classList.toggle('paused', !state.running);
  els.statusText.textContent = mode === 'LIVE'
    ? (state.running
        ? `${state.liveConfig?.liveEnabled ? 'LIVE REAL SOL' : 'paper (live-ready)'} • ${state.apiStatus || 'connected'}`
        : 'paused')
    : (state.running ? 'demo sim' : 'paused');
  els.elapsedClock.textContent = fmtElapsed(state.elapsedSeconds);

  els.kpiBalance.textContent = fmtUsd(state.balance);
  els.kpiTrades.textContent = String(state.trades);
  els.kpiWins.textContent = String(state.wins);
  els.kpiLosses.textContent = String(state.losses);

  els.closePosBtn.style.display = mode === 'LIVE' && state.openPosition ? 'inline-block' : 'none';
  els.speedGroup.style.display = mode === 'SIM' ? 'inline-flex' : 'none';

  renderAgents();
  renderPipeline();

  els.miniFiltered.textContent = String(state.filteredCount);
  els.miniSkipped.textContent = `+ ${state.skippedCount} skipped`;
  els.miniSizer.textContent = `${state.sizerPct}% eq`;
  els.miniSizerSub.textContent = state.sizerStatus;
  els.miniLogger.textContent = `line #${state.logLineCount}`;
  els.miniEquity.textContent = fmtSignedUsd(state.lastClosePnl);
  els.miniEquity.className = `mini-kpi-val ${state.lastClosePnl >= 0 ? 'text-green' : 'text-red'}`;

  const tr = state.featuredTrade;
  els.tradeStatusPill.textContent = tr.status;
  els.tradeSymbol.textContent = tr.symbol;
  els.tradePnl.textContent = fmtSignedUsd(tr.pnl);
  els.tradePnl.className = `trade-pnl ${tr.pnl >= 0 ? 'text-green' : 'text-red'}`;
  els.tradeEntry.textContent = fmtPrice(tr.entry);
  els.tradeExit.textContent = fmtPrice(tr.exit);
  els.tradeSlip.textContent = tr.slip;
  els.tradeSize.textContent = tr.size;
  els.tradeReason.textContent = tr.reason;
  els.tradeExitReason.textContent = tr.exitReason;

  els.resultStart.textContent = fmtUsd(state.startBalance);
  els.resultNow.textContent = fmtUsd(state.balance);
  els.resultWl.textContent = `${state.wins} W / ${state.losses} L`;
  const pct = Math.min(96, Math.max(12, (state.balance / Math.max(state.startBalance * 2, 2000)) * 100));
  els.barNow.style.width = `${pct.toFixed(1)}%`;

  renderLogs();
}

function stopLocalSim() {
  if (timerId) {
    clearInterval(timerId);
    timerId = null;
  }
}

function stopSse() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
}

function startLiveSse() {
  stopLocalSim();
  stopSse();
  eventSource = new EventSource('/api/stream');
  eventSource.onmessage = (ev) => {
    if (mode !== 'LIVE') return;
    state = JSON.parse(ev.data);
    render();
  };
  eventSource.onerror = () => {
    if (mode === 'LIVE') {
      state.apiStatus = 'reconnecting SSE...';
      render();
    }
  };
}

function startLocalSim() {
  stopSse();
  stopLocalSim();
  state = createInitialState();
  render();
  const intervalMs = Math.round(1000 / (state.speed || 1));
  timerId = setInterval(() => {
    state = stepSimulation(state);
    render();
  }, intervalMs);
}

async function sendControl(action) {
  await fetch('/api/control', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  });
}

// Event listeners
els.toggleRunBtn.addEventListener('click', () => {
  if (mode === 'LIVE') {
    sendControl('toggle');
  } else {
    state.running = !state.running;
    render();
  }
});

els.resetBtn.addEventListener('click', () => {
  if (mode === 'LIVE') {
    sendControl('reset');
  } else {
    const speed = state.speed;
    state = createInitialState();
    state.speed = speed;
    render();
  }
});

els.closePosBtn.addEventListener('click', () => {
  if (mode === 'LIVE') sendControl('close_position');
});

document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    mode = btn.dataset.mode;
    if (mode === 'LIVE') startLiveSse();
    else startLocalSim();
  });
});

document.querySelectorAll('.speed-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (mode !== 'SIM') return;
    document.querySelectorAll('.speed-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.speed = Number(btn.dataset.speed) || 1;
    stopLocalSim();
    const intervalMs = Math.round(1000 / state.speed);
    timerId = setInterval(() => {
      state = stepSimulation(state);
      render();
    }, intervalMs);
  });
});

els.agentsList.addEventListener('click', (e) => {
  const card = e.target.closest('.agent-card');
  if (!card) return;
  selectedAgentId = card.dataset.agentId;
  renderAgents();
});

els.logFilters.addEventListener('click', (e) => {
  const btn = e.target.closest('.filter-chip');
  if (!btn) return;
  document.querySelectorAll('.filter-chip').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  logFilter = btn.dataset.filter;
  renderLogs();
});

// Boot in LIVE Solana Paper mode
startLiveSse();
