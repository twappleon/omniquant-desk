// Multi-Agent Crypto Trading Desk Simulation Engine
// Models 6 autonomous agents + 1 human observer:
// SCANNER -> RUG CHECK -> SIZER -> EXECUTOR -> LOGGER -> EQUITY -> YOU

export const INITIAL_BALANCE = 141.30;
export const START_BALANCE = 1496.38;

export const AGENT_DEFS = [
  {
    id: 'scanner',
    name: 'SCANNER',
    role: 'new pairs + volume spikes',
    rule: 'flags only, never trades',
    badge: 'SCAN',
    color: '#d97706',
    bg: '#fef3c7',
    border: '#fcd34d',
  },
  {
    id: 'rugcheck',
    name: 'RUG CHECK',
    role: 'filters suspicious tokens',
    rule: 'nothing executes before a pass',
    badge: 'BLOCK',
    color: '#dc2626',
    bg: '#fee2e2',
    border: '#fca5a5',
  },
  {
    id: 'sizer',
    name: 'SIZER',
    role: 'sizes from account equity',
    rule: 'never trades a fixed ticket',
    badge: 'IDLE',
    color: '#6366f1',
    bg: '#e0e7ff',
    border: '#a5b4fc',
  },
  {
    id: 'executor',
    name: 'EXECUTOR',
    role: 'opens + closes, tracks slip',
    rule: 'slippage cap 2.0%',
    badge: 'LIVE',
    color: '#059669',
    bg: '#d1fae5',
    border: '#6ee7b7',
  },
  {
    id: 'logger',
    name: 'LOGGER',
    role: 'writes every decision',
    rule: 'no trade without a reason',
    badge: 'WRITE',
    color: '#ea580c',
    bg: '#ffedd5',
    border: '#fdba74',
  },
  {
    id: 'equity',
    name: 'EQUITY',
    role: 'balance + curve',
    rule: 'updates on every close',
    badge: 'UPDATE',
    color: '#0284c7',
    bg: '#e0f2fe',
    border: '#7dd3fc',
  },
  {
    id: 'you',
    name: 'YOU',
    role: 'reads the log in the morning',
    rule: 'stopped asking, started reading',
    badge: 'READING',
    color: '#334155',
    bg: '#f1f5f9',
    border: '#cbd5e1',
  },
];

const TOKEN_POOL = [
  { symbol: '$TOPPO', vol: '6.4x', lp: '88% locked', holders: '1.9k', risk: 'pass', devPct: 3, mintAuth: false, sellSim: true },
  { symbol: '$WAFFY', vol: '5.1x', lp: '90% locked', holders: '640', risk: 'filtered', reason: 'dev wallet 27%', devPct: 27, mintAuth: false, sellSim: true },
  { symbol: '$SNORB', vol: 'spike 5.6x', lp: '82% locked', holders: '3.1k', risk: 'pass', devPct: 4, mintAuth: false, sellSim: true },
  { symbol: '$CUDDL', vol: '6.8x', lp: '94% locked', holders: '2.4k', risk: 'pass', devPct: 2, mintAuth: false, sellSim: true },
  { symbol: '$BIZZY', vol: '4.2x', lp: '45% locked', holders: '310', risk: 'skip', reason: 'mint authority live', devPct: 8, mintAuth: true, sellSim: true },
  { symbol: '$PRUNO', vol: '7.1x', lp: '85% locked', holders: '1.5k', risk: 'pass', devPct: 5, mintAuth: false, sellSim: true },
  { symbol: '$KIPPY', vol: '8.3x', lp: '12% locked', holders: '180', risk: 'filtered', reason: 'honeypot: sell sim failed', devPct: 19, mintAuth: true, sellSim: false },
  { symbol: '$MOGGY', vol: '6.2x', lp: '91% locked', holders: '4.2k', risk: 'pass', devPct: 1.5, mintAuth: false, sellSim: true },
  { symbol: '$ZORBO', vol: '5.9x', lp: '79% locked', holders: '2.1k', risk: 'pass', devPct: 3.5, mintAuth: false, sellSim: true },
  { symbol: '$FLUFF', vol: '3.8x', lp: '30% locked', holders: '410', risk: 'filtered', reason: 'top 10 holders 64%', devPct: 22, mintAuth: false, sellSim: true },
  { symbol: '$GLINT', vol: '9.1x', lp: '95% locked', holders: '5.3k', risk: 'pass', devPct: 1.2, mintAuth: false, sellSim: true },
  { symbol: '$CRUMB', vol: '4.7x', lp: '61% locked', holders: '890', risk: 'skip', reason: 'liquidity < $25k floor', devPct: 6, mintAuth: false, sellSim: true },
];

export function createInitialState() {
  return {
    running: true,
    speed: 1, // 1x, 2x, 4x
    elapsedSeconds: 4 * 3600 + 37 * 60 + 46, // 04:37:46
    balance: 1496.38,
    startBalance: 141.30,
    trades: 25,
    wins: 21,
    losses: 4,
    checkedCount: 136,
    filteredCount: 13,
    skippedCount: 4,
    logLineCount: 127,
    sizerPct: 0,
    sizerStatus: 'waiting',
    executorStatus: 'FLAT', // FLAT | ENTERING | OPEN | EXITING
    activeStage: 'rugcheck', // scanner | rugcheck | sizer | executor | logger
    lastClosePnl: 58.32,
    scannerNext: 'next $PRUNO • LP 85% locked',
    rugcheckLast: 'filtered $WAFFY',
    sizerNote: '9% of $1,496.38',
    executorNote: 'flat',
    loggerNote: 'line #127 • exit $UMBRO',
    selectedAgentId: 'executor',
    scannedTokens: [
      { symbol: '$TOPPO', meta: 'vol 6.4x', status: 'queued' },
      { symbol: '$WAFFY', meta: 'LP 90% locked', status: 'filtered' },
      { symbol: '$SNORB', meta: 'spike 5.6x', status: 'queued' },
      { symbol: '$CUDDL', meta: 'vol 6.8x', status: 'queued' },
    ],
    flowHighlight: {
      sourceSymbol: '$WAFFY',
      rugStatus: 'FILTERED',
      rugDetail: 'dev wallet 27%',
      execStatus: 'FLAT',
      passToExec: false,
    },
    featuredTrade: {
      symbol: '$UMBRO',
      status: 'CLOSED',
      pnl: 58.32,
      entry: 0.02870,
      exit: 0.03301,
      slip: '1.31%',
      size: '27% of equity',
      reason: 'volume 7.4x in 4m • 2.8k holders',
      exitReason: 'take-profit 2R',
    },
    logs: [
      { line: 127, time: '04:37', type: 'EXIT', symbol: '$UMBRO', reason: 'take-profit 2R', outcome: '+$58.32', pnl: 58.32 },
      { line: 126, time: '04:34', type: 'EXIT', symbol: '$YAWNZ', reason: 'trailing stop hit', outcome: '+$103.44', pnl: 103.44 },
      { line: 125, time: '04:31', type: 'FILTERED', symbol: '$WAFFY', reason: 'dev wallet 27%', outcome: 'not traded', pnl: 0 },
      { line: 124, time: '04:28', type: 'SKIP', symbol: '$BIZZY', reason: 'mint authority live', outcome: 'not traded', pnl: 0 },
      { line: 123, time: '04:27', type: 'FILTERED', symbol: '$BIZZY', reason: 'honeypot: sell sim failed', outcome: 'not traded', pnl: 0 },
      { line: 122, time: '04:21', type: 'EXIT', symbol: '$KROKO', reason: 'take-profit 1.8R', outcome: '+$41.20', pnl: 41.20 },
      { line: 121, time: '04:15', type: 'EXIT', symbol: '$NIBBL', reason: 'stop-loss -1R hit', outcome: '-$28.10', pnl: -28.10 },
    ],
    tickStep: 0,
    pendingToken: null,
  };
}

function formatClock(elapsedSeconds) {
  const baseMinutes = 23 * 60; // 23:00 start
  const totalMins = (baseMinutes + Math.floor(elapsedSeconds / 60)) % (24 * 60);
  const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
  const mm = String(totalMins % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function stepSimulation(state) {
  if (!state.running) return state;

  const next = {
    ...state,
    elapsedSeconds: state.elapsedSeconds + 1,
    tickStep: (state.tickStep + 1) % 6,
  };

  // Every 4 ticks, advance the multi-agent pipeline
  if (next.tickStep === 0) {
    // Stage 1: SCANNER picks a new token
    const pick = TOKEN_POOL[Math.floor(Math.random() * TOKEN_POOL.length)];
    next.checkedCount += 1;
    next.activeStage = 'scanner';
    next.pendingToken = pick;
    next.scannerNext = `next ${pick.symbol} • ${pick.lp}`;

    const updatedCards = [
      { symbol: pick.symbol, meta: pick.vol, status: 'scanning' },
      ...state.scannedTokens.slice(0, 3),
    ];
    next.scannedTokens = updatedCards;
    next.flowHighlight = {
      sourceSymbol: pick.symbol,
      rugStatus: 'SCANNING',
      rugDetail: `${pick.vol} • ${pick.holders} holders`,
      execStatus: state.executorStatus,
      passToExec: false,
    };
  } else if (next.tickStep === 2 && state.pendingToken) {
    // Stage 2: RUG CHECK evaluates the token
    const tok = state.pendingToken;
    next.activeStage = 'rugcheck';

    if (tok.risk === 'filtered' || tok.risk === 'skip') {
      const type = tok.risk === 'filtered' ? 'FILTERED' : 'SKIP';
      if (type === 'FILTERED') next.filteredCount += 1;
      else next.skippedCount += 1;

      next.logLineCount += 1;
      next.rugcheckLast = `${type.toLowerCase()} ${tok.symbol}`;
      next.sizerPct = 0;
      next.sizerStatus = 'waiting';
      next.executorStatus = 'FLAT';
      next.executorNote = 'flat';
      next.loggerNote = `line #${next.logLineCount} • ${type.toLowerCase()} ${tok.symbol}`;

      next.scannedTokens = state.scannedTokens.map((c, idx) =>
        idx === 0 ? { ...c, status: 'filtered' } : c
      );

      next.flowHighlight = {
        sourceSymbol: tok.symbol,
        rugStatus: type,
        rugDetail: tok.reason,
        execStatus: 'FLAT',
        passToExec: false,
      };

      const entry = {
        line: next.logLineCount,
        time: formatClock(next.elapsedSeconds),
        type,
        symbol: tok.symbol,
        reason: tok.reason,
        outcome: 'not traded',
        pnl: 0,
      };
      next.logs = [entry, ...state.logs].slice(0, 40);
      next.pendingToken = null;
    } else {
      // Passed RUG CHECK -> SIZER sizes position
      const riskPct = [9, 12, 15, 18, 22, 27][Math.floor(Math.random() * 6)];
      next.activeStage = 'sizer';
      next.rugcheckLast = `passed ${tok.symbol}`;
      next.sizerPct = riskPct;
      next.sizerStatus = `sized ${riskPct}%`;
      next.sizerNote = `${riskPct}% of $${state.balance.toFixed(2)}`;
      next.executorStatus = 'OPEN';
      next.executorNote = `long ${tok.symbol}`;

      next.scannedTokens = state.scannedTokens.map((c, idx) =>
        idx === 0 ? { ...c, status: 'passed' } : c
      );

      next.flowHighlight = {
        sourceSymbol: tok.symbol,
        rugStatus: 'PASSED',
        rugDetail: `dev ${tok.devPct}% • ${tok.lp}`,
        execStatus: `OPEN ${tok.symbol}`,
        passToExec: true,
      };
    }
  } else if (next.tickStep === 4 && state.pendingToken && state.pendingToken.risk === 'pass') {
    // Stage 3: EXECUTOR closes trade -> LOGGER + EQUITY update
    const tok = state.pendingToken;
    const isWin = Math.random() < 0.82;
    const posSizeUsd = state.balance * (state.sizerPct / 100 || 0.15);
    const returnPct = isWin ? (0.14 + Math.random() * 0.34) : -(0.08 + Math.random() * 0.11);
    const pnl = Number((posSizeUsd * returnPct).toFixed(2));
    const newBalance = Math.max(20, Number((state.balance + pnl).toFixed(2)));

    const entryPrice = Number((0.012 + Math.random() * 0.045).toFixed(5));
    const exitPrice = Number((entryPrice * (1 + returnPct)).toFixed(5));
    const slip = `${(0.45 + Math.random() * 1.35).toFixed(2)}%`;

    next.activeStage = 'executor';
    next.balance = newBalance;
    next.trades += 1;
    if (pnl >= 0) next.wins += 1;
    else next.losses += 1;

    next.lastClosePnl = pnl;
    next.logLineCount += 1;
    next.executorStatus = 'FLAT';
    next.executorNote = 'flat';
    next.sizerPct = 0;
    next.sizerStatus = 'waiting';
    next.loggerNote = `line #${next.logLineCount} • exit ${tok.symbol}`;

    const exitReason = pnl >= 0
      ? (Math.random() > 0.45 ? 'take-profit 2R' : 'trailing stop hit')
      : 'stop-loss -1R hit';

    next.featuredTrade = {
      symbol: tok.symbol,
      status: 'CLOSED',
      pnl,
      entry: entryPrice,
      exit: exitPrice,
      slip,
      size: `${state.sizerPct || 15}% of equity`,
      reason: `volume ${tok.vol} • ${tok.holders} holders`,
      exitReason,
    };

    next.flowHighlight = {
      sourceSymbol: tok.symbol,
      rugStatus: 'PASSED',
      rugDetail: `closed ${pnl >= 0 ? '+' : '-'}$${Math.abs(pnl).toFixed(2)}`,
      execStatus: 'FLAT',
      passToExec: true,
    };

    const entry = {
      line: next.logLineCount,
      time: formatClock(next.elapsedSeconds),
      type: 'EXIT',
      symbol: tok.symbol,
      reason: exitReason,
      outcome: `${pnl >= 0 ? '+' : '-'}$${Math.abs(pnl).toFixed(2)}`,
      pnl,
    };
    next.logs = [entry, ...state.logs].slice(0, 40);
    next.pendingToken = null;
  }

  return next;
}
