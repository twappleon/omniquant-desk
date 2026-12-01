import { AGENT_DEFS, createInitialState, stepSimulation } from './engine.js';

let state = createInitialState();
let logFilter = 'ALL';
let timerId = null;

// DOM refs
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
    const isSelected = state.selectedAgentId === ag.id;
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
  els.tokenStrip.innerHTML = state.scannedTokens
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

  if (passToExec) {
    els.pathRugExec.classList.add('active');
  } else {
    els.pathRugExec.classList.remove('active');
  }
}

function renderLogs() {
  // Terminal feed (latest 6 lines)
  els.terminalLines.textContent = `${state.logLineCount} lines`;
  els.terminalFeed.innerHTML = state.logs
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

  // Bottom full log table
  const filtered =
    logFilter === 'ALL' ? state.logs : state.logs.filter((l) => l.type === logFilter);

  els.logTable.innerHTML = filtered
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
  // Top hero
  els.toggleRunBtn.classList.toggle('running', state.running);
  els.runIcon.className = state.running ? 'icon-pause' : 'icon-play';
  els.runIcon.innerHTML = state.running ? '<span></span><span></span>' : '';
  els.statusDot.classList.toggle('paused', !state.running);
  els.statusText.textContent = state.running ? 'running' : 'paused';
  els.elapsedClock.textContent = fmtElapsed(state.elapsedSeconds);

  els.kpiBalance.textContent = fmtUsd(state.balance);
  els.kpiTrades.textContent = String(state.trades);
  els.kpiWins.textContent = String(state.wins);
  els.kpiLosses.textContent = String(state.losses);

  renderAgents();
  renderPipeline();

  // Mini KPIs
  els.miniFiltered.textContent = String(state.filteredCount);
  els.miniSkipped.textContent = `+ ${state.skippedCount} skipped`;
  els.miniSizer.textContent = `${state.sizerPct}% eq`;
  els.miniSizerSub.textContent = state.sizerStatus;
  els.miniLogger.textContent = `line #${state.logLineCount}`;
  els.miniEquity.textContent = fmtSignedUsd(state.lastClosePnl);
  els.miniEquity.className = `mini-kpi-val ${state.lastClosePnl >= 0 ? 'text-green' : 'text-red'}`;

  // Featured trade
  const tr = state.featuredTrade;
  els.tradeSymbol.textContent = tr.symbol;
  els.tradePnl.textContent = fmtSignedUsd(tr.pnl);
  els.tradePnl.className = `trade-pnl ${tr.pnl >= 0 ? 'text-green' : 'text-red'}`;
  els.tradeEntry.textContent = tr.entry.toFixed(5);
  els.tradeExit.textContent = tr.exit.toFixed(5);
  els.tradeSlip.textContent = tr.slip;
  els.tradeSize.textContent = tr.size;
  els.tradeReason.textContent = tr.reason;
  els.tradeExitReason.textContent = tr.exitReason;

  // Result bar
  els.resultStart.textContent = fmtUsd(state.startBalance);
  els.resultNow.textContent = fmtUsd(state.balance);
  els.resultWl.textContent = `${state.wins} W / ${state.losses} L`;
  const pct = Math.min(96, Math.max(12, (state.balance / 2000) * 100));
  els.barNow.style.width = `${pct.toFixed(1)}%`;

  renderLogs();
}

function restartLoop() {
  if (timerId) clearInterval(timerId);
  const intervalMs = Math.round(1000 / state.speed);
  timerId = setInterval(() => {
    state = stepSimulation(state);
    render();
  }, intervalMs);
}

// Event listeners
els.toggleRunBtn.addEventListener('click', () => {
  state.running = !state.running;
  render();
});

els.resetBtn.addEventListener('click', () => {
  const speed = state.speed;
  state = createInitialState();
  state.speed = speed;
  render();
});

document.querySelectorAll('.speed-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.speed-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.speed = Number(btn.dataset.speed) || 1;
    restartLoop();
  });
});

els.agentsList.addEventListener('click', (e) => {
  const card = e.target.closest('.agent-card');
  if (!card) return;
  state.selectedAgentId = card.dataset.agentId;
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

// Boot
render();
restartLoop();
