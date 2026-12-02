import fs from 'node:fs';
import { LAMPORTS_PER_SOL } from '@solana/web3.js';
import { LiveSolanaExecutor, SOL_MINT } from './liveExecutor.mjs';

export class SolanaDeskEngine {
  constructor(logFilePath) {
    this.logFilePath = logFilePath;
    this.listeners = new Set();
    this.seenMints = new Set();
    this.cooldowns = new Map(); // mint -> timestamp when eligible again
    this.liveExecutor = new LiveSolanaExecutor();
    this.mode = this.liveExecutor.isLive() ? 'LIVE_SOLANA_REAL' : 'LIVE_SOLANA_PAPER';
    this.running = true;
    this.lastApiStatus = 'initializing';
    this.state = this.createInitialState();
    this.timer = null;
    this.isTicking = false;
  }

  createInitialState() {
    const liveSummary = this.liveExecutor.getSummary();
    return {
      mode: this.mode,
      liveConfig: liveSummary,
      running: true,
      apiStatus: 'connecting',
      elapsedSeconds: 0,
      balance: 1000.00,
      startBalance: 1000.00,
      trades: 0,
      wins: 0,
      losses: 0,
      checkedCount: 0,
      filteredCount: 0,
      skippedCount: 0,
      logLineCount: 0,
      sizerPct: 0,
      sizerStatus: 'waiting',
      executorStatus: 'FLAT',
      activeStage: 'scanner',
      lastClosePnl: 0,
      scannerNext: 'scanning Solana DEX pairs...',
      rugcheckLast: 'waiting for candidate',
      sizerNote: '10% max of $1,000.00',
      executorNote: 'flat • paper mode',
      loggerNote: 'ready • night.log',
      openPosition: null, // { mint, symbol, pairAddress, entryPrice, currentPrice, sizeUsd, sizePct, openedAt, highPrice, reason }
      scannedTokens: [],
      flowHighlight: {
        sourceSymbol: 'SOLANA',
        rugStatus: 'SCANNING',
        rugDetail: 'fetching DEX Screener',
        execStatus: 'FLAT',
        passToExec: false,
      },
      featuredTrade: {
        symbol: '—',
        status: 'WAITING',
        pnl: 0,
        entry: 0,
        exit: 0,
        slip: '0.00%',
        size: '0% of equity',
        reason: 'waiting for first qualified Solana pair',
        exitReason: '—',
      },
      logs: [],
    };
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    const payload = JSON.stringify(this.state);
    for (const fn of this.listeners) {
      fn(payload);
    }
  }

  nowTimeStr() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  }

  appendLog(type, symbol, reason, outcome, pnl = 0) {
    this.state.logLineCount += 1;
    const entry = {
      line: this.state.logLineCount,
      time: this.nowTimeStr().slice(0, 5),
      type,
      symbol,
      reason,
      outcome,
      pnl,
    };
    this.state.logs = [entry, ...this.state.logs].slice(0, 60);
    this.state.loggerNote = `line #${entry.line} • ${type.toLowerCase()} ${symbol}`;

    const fileLine = `[${new Date().toISOString()}] #${entry.line} ${type} ${symbol} | ${outcome} | reason: ${reason}\n`;
    try {
      fs.appendFileSync(this.logFilePath, fileLine, 'utf8');
    } catch {
      // ignore disk write errors
    }
  }

  async fetchJson(url, timeoutMs = 6000) {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'OmniQuantAI-Desk/1.0' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async scanSolanaPairs() {
    // 1. Fetch latest boosted + profiled tokens on DEX Screener for broader Solana coverage
    const [boostsRes, profilesRes] = await Promise.allSettled([
      this.fetchJson('https://api.dexscreener.com/token-boosts/latest/v1'),
      this.fetchJson('https://api.dexscreener.com/token-profiles/latest/v1'),
    ]);
    const boosts = boostsRes.status === 'fulfilled' && Array.isArray(boostsRes.value) ? boostsRes.value : [];
    const profiles = profilesRes.status === 'fulfilled' && Array.isArray(profilesRes.value) ? profilesRes.value : [];

    const solMints = [...boosts, ...profiles]
      .filter((b) => b.chainId === 'solana' && b.tokenAddress)
      .map((b) => b.tokenAddress);

    const uniqueMints = [...new Set(solMints)].slice(0, 20);
    if (uniqueMints.length === 0) return [];

    // 2. Fetch live pair metrics for those Solana tokens
    const pairResp = await this.fetchJson(
      `https://api.dexscreener.com/latest/dex/tokens/${uniqueMints.join(',')}`
    );
    const pairs = Array.isArray(pairResp?.pairs) ? pairResp.pairs : [];

    // Pick best liquidity pair per base token
    const byMint = new Map();
    for (const p of pairs) {
      if (p.chainId !== 'solana' || !p.baseToken?.address) continue;
      const liq = Number(p.liquidity?.usd || 0);
      const existing = byMint.get(p.baseToken.address);
      if (!existing || liq > Number(existing.liquidity?.usd || 0)) {
        byMint.set(p.baseToken.address, p);
      }
    }
    return [...byMint.values()];
  }

  async checkRugRisk(mint, pair) {
    const liqUsd = Number(pair.liquidity?.usd || 0);
    const vol5m = Number(pair.volume?.m5 || 0);
    const vol1h = Number(pair.volume?.h1 || 0);
    const chg5m = Number(pair.priceChange?.m5 || 0);

    if (liqUsd < 20000) {
      return { ok: false, type: 'SKIP', reason: `liquidity $${Math.round(liqUsd).toLocaleString()} < $20k floor` };
    }
    if (vol1h < 10000 && vol5m < 2500) {
      return { ok: false, type: 'SKIP', reason: `low volume (5m $${Math.round(vol5m)})` };
    }
    const turnoverRatio = vol1h / liqUsd;
    if (turnoverRatio < 0.5) {
      return { ok: false, type: 'SKIP', reason: `low turnover (1h vol/liq ${turnoverRatio.toFixed(2)}x < 0.50x)` };
    }
    if (chg5m < -3.0) {
      return { ok: false, type: 'SKIP', reason: `5m momentum ${chg5m.toFixed(1)}% < -3.0% (no knife-catching)` };
    }
    const buys5m = Number(pair.txns?.m5?.buys || 0);
    const sells5m = Number(pair.txns?.m5?.sells || 0);
    if (buys5m < 3 || buys5m < sells5m * 1.2) {
      return { ok: false, type: 'SKIP', reason: `weak buy pressure (5m ${buys5m}B/${sells5m}S < 1.2x)` };
    }

    // Query RugCheck.xyz public summary
    try {
      const report = await this.fetchJson(`https://api.rugcheck.xyz/v1/tokens/${mint}/report/summary`, 5000);
      const score = Number(report?.score ?? 0);
      const risks = Array.isArray(report?.risks) ? report.risks : [];
      const dangerRisk = risks.find((r) => r.level === 'danger');

      if (dangerRisk) {
        return { ok: false, type: 'FILTERED', reason: `RugCheck: ${dangerRisk.name || dangerRisk.description}` };
      }
      if (score > 500) {
        return { ok: false, type: 'FILTERED', reason: `RugCheck risk score ${score} > 500 cap` };
      }
      return {
        ok: true,
        score,
        liqUsd,
        vol5m,
        vol1h,
        detail: `score ${score} • liq $${Math.round(liqUsd / 1000)}k`,
      };
    } catch {
      // Fallback to DEX Screener metrics if RugCheck is rate-limited
      const fdv = Number(pair.fdv || 0);
      if (fdv > 0 && liqUsd / fdv < 0.01) {
        return { ok: false, type: 'FILTERED', reason: 'thin LP ratio (<1% of FDV)' };
      }
      return {
        ok: true,
        score: null,
        liqUsd,
        vol5m,
        vol1h,
        detail: `liq $${Math.round(liqUsd / 1000)}k • 1h $${Math.round(vol1h / 1000)}k`,
      };
    }
  }

  async estimateJupiterSlippage(outputMint, usdAmount) {
    try {
      // Approximate 1 SOL ~ $180 -> lamports for paper size quote check
      const lamports = Math.max(10_000_000, Math.round((usdAmount / 180) * 1e9));
      const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${outputMint}&amount=${lamports}&slippageBps=200`;
      const q = await this.fetchJson(url, 5000);
      const impactPct = Math.abs(Number(q?.priceImpactPct || 0)) * 100;
      return `${impactPct.toFixed(2)}%`;
    } catch {
      return '0.85%';
    }
  }

  async monitorOpenPosition() {
    const pos = this.state.openPosition;
    if (!pos) return;

    this.state.activeStage = 'executor';
    try {
      const data = await this.fetchJson(`https://api.dexscreener.com/latest/dex/tokens/${pos.mint}`, 5000);
      const pair = (data?.pairs || []).find((p) => p.pairAddress === pos.pairAddress) || data?.pairs?.[0];
      if (!pair) return;

      const livePrice = Number(pair.priceUsd || pos.currentPrice);
      if (!livePrice || Number.isNaN(livePrice)) return;

      pos.currentPrice = livePrice;
      if (livePrice > pos.highPrice) pos.highPrice = livePrice;

      const pctChange = (livePrice - pos.entryPrice) / pos.entryPrice;
      const maxPctChange = (pos.highPrice - pos.entryPrice) / pos.entryPrice;
      const drawdownFromHigh = (livePrice - pos.highPrice) / pos.highPrice;
      const heldMinutes = (Date.now() - pos.openedAt) / 60000;
      const unrealizedPnl = Number((pos.sizeUsd * pctChange).toFixed(2));

      // Dynamic breakeven floor that actually covers round-trip slippage + fee
      const slipRate = Math.min(0.04, (parseFloat(pos.slip) || 0.85) / 100);
      const breakevenFloor = Math.max(0.015, slipRate * 2 + 0.005);
      const breakevenArm = breakevenFloor + 0.025;

      this.state.executorStatus = `OPEN ${pos.symbol}`;
      this.state.executorNote = `${pos.symbol} ${pctChange >= 0 ? '+' : ''}${(pctChange * 100).toFixed(2)}%`;
      this.state.featuredTrade = {
        symbol: pos.symbol,
        status: 'OPEN',
        pnl: unrealizedPnl,
        entry: pos.entryPrice,
        exit: livePrice,
        slip: pos.slip,
        size: `${pos.sizePct}% of equity`,
        reason: pos.reason,
        exitReason: maxPctChange >= 0.06
          ? 'trailing stop armed (-3% from peak / TP +11%)'
          : maxPctChange >= breakevenArm
            ? `breakeven armed (+${(breakevenFloor * 100).toFixed(1)}% floor / TP +11%)`
            : 'monitoring live price (TP +11% / SL -8% / 45m)',
      };

      // Check Take-Profit (+11%), Trailing Stop (-3% after +6%), Dynamic Breakeven, Time Stop (45m), or Stop-Loss (-8%)
      let closeReason = null;
      if (pctChange >= 0.11) closeReason = 'take-profit +11% hit';
      else if (maxPctChange >= 0.06 && drawdownFromHigh <= -0.03) closeReason = 'trailing stop -3% hit';
      else if (maxPctChange >= breakevenArm && pctChange <= breakevenFloor) {
        closeReason = `breakeven stop +${(breakevenFloor * 100).toFixed(1)}% hit`;
      }
      else if (heldMinutes >= 45 && pctChange < 0.04) closeReason = 'time-stop 45m stale exit';
      else if (pctChange <= -0.08) closeReason = 'stop-loss -8% hit';

      if (closeReason) {
        await this.closeOpenPosition(closeReason, livePrice);
      }
    } catch {
      // Keep position open on transient fetch failure
    }
  }

  async closeOpenPosition(exitReason, exitPrice = null) {
    const pos = this.state.openPosition;
    if (!pos) return;

    const finalPrice = exitPrice ?? pos.currentPrice;
    const pctChange = (finalPrice - pos.entryPrice) / pos.entryPrice;
    const grossPnl = pos.sizeUsd * pctChange;
    // Deduct realistic round-trip slippage (entry + exit) and ~$0.15 Solana gas/priority fee
    const slipRate = Math.min(0.04, (parseFloat(pos.slip) || 0.85) / 100);
    const roundTripCost = pos.sizeUsd * (slipRate * 2) + 0.15;
    let pnl = Number((grossPnl - roundTripCost).toFixed(2));
    let txNote = `net after $${roundTripCost.toFixed(2)} cost`;

    // Execute real on-chain sell back to SOL when LIVE_TRADING=true
    if (pos.isLive && this.liveExecutor.isLive() && pos.tokenAmountRaw > 0) {
      try {
        const swap = await this.liveExecutor.executeSwap({
          inputMint: pos.mint,
          outputMint: SOL_MINT,
          amountRaw: pos.tokenAmountRaw,
        });
        const solOut = swap.outAmount / LAMPORTS_PER_SOL;
        const deltaSol = solOut - pos.solSpent;
        this.liveExecutor.recordTradePnlSol(deltaSol);
        this.state.liveConfig = this.liveExecutor.getSummary();
        txNote = `tx:${swap.txSignature.slice(0, 10)}... (${deltaSol >= 0 ? '+' : ''}${deltaSol.toFixed(4)} SOL)`;
      } catch (err) {
        this.appendLog('SKIP', pos.symbol, `LIVE SELL FAILED: ${err.message}`, 'manual check needed', 0);
        this.state.running = false;
        return;
      }
    }

    // Apply 30-minute cooldown so we do not repeatedly churn the same token
    this.cooldowns.set(pos.mint, Date.now() + 30 * 60 * 1000);

    this.state.balance = Number((this.state.balance + pnl).toFixed(2));
    this.state.trades += 1;
    if (pnl >= 0) this.state.wins += 1;
    else this.state.losses += 1;
    this.state.lastClosePnl = pnl;

    this.state.featuredTrade = {
      symbol: pos.symbol,
      status: 'CLOSED',
      pnl,
      entry: pos.entryPrice,
      exit: finalPrice,
      slip: pos.slip,
      size: `${pos.sizePct}% of equity`,
      reason: pos.reason,
      exitReason: `${exitReason} (${txNote})`,
    };

    const outcome = `${pnl >= 0 ? '+' : '-'}$${Math.abs(pnl).toFixed(2)}`;
    this.appendLog('EXIT', pos.symbol, `${exitReason} (${txNote})`, outcome, pnl);

    if (this.liveExecutor.killSwitchTripped) {
      this.state.running = false;
      this.appendLog('FILTERED', 'SYSTEM', `DAILY LOSS KILL-SWITCH (${this.liveExecutor.maxDailyLossPct}%)`, 'paused', 0);
    }

    this.state.openPosition = null;
    this.state.executorStatus = 'FLAT';
    this.state.executorNote = this.liveExecutor.isLive() ? 'flat • LIVE REAL' : 'flat • paper mode';
    this.state.sizerPct = 0;
    this.state.sizerStatus = 'waiting';
    this.state.activeStage = 'equity';
  }

  async stepLiveSolana() {
    if (this.state.openPosition) {
      await this.monitorOpenPosition();
      return;
    }

    try {
      this.state.activeStage = 'scanner';
      const pairs = await this.scanSolanaPairs();
      this.state.apiStatus = 'connected (DEX Screener + RugCheck)';

      if (pairs.length === 0) {
        this.state.scannerNext = 'no boosted Solana pairs right now';
        return;
      }

      // Update top 4 scanned cards
      this.state.scannedTokens = pairs.slice(0, 4).map((p) => {
        const sym = `$${(p.baseToken.symbol || 'UNK').slice(0, 8)}`;
        const chg = Number(p.priceChange?.m5 || 0);
        return {
          symbol: sym,
          meta: `liq $${Math.round(Number(p.liquidity?.usd || 0) / 1000)}k • ${chg >= 0 ? '+' : ''}${chg.toFixed(1)}%`,
          status: 'queued',
        };
      });

      // Pick first unseen pair not in 30m cooldown (or cycle oldest)
      const now = Date.now();
      let candidate = pairs.find((p) => {
        const addr = p.baseToken.address;
        const cd = this.cooldowns.get(addr) || 0;
        return !this.seenMints.has(addr) && now >= cd;
      });
      if (!candidate) {
        this.seenMints.clear();
        candidate = pairs.find((p) => now >= (this.cooldowns.get(p.baseToken.address) || 0));
      }
      if (!candidate) {
        this.state.scannerNext = 'all active Solana pairs in 30m cooldown';
        return;
      }
      const mint = candidate.baseToken.address;
      const symbol = `$${(candidate.baseToken.symbol || 'UNK').slice(0, 8)}`;
      this.seenMints.add(mint);
      this.state.checkedCount += 1;
      this.state.scannerNext = `next ${symbol} • liq $${Math.round(Number(candidate.liquidity?.usd || 0) / 1000)}k`;

      // Stage 2: RUG CHECK
      this.state.activeStage = 'rugcheck';
      const rug = await this.checkRugRisk(mint, candidate);

      if (!rug.ok) {
        if (rug.type === 'FILTERED') this.state.filteredCount += 1;
        else this.state.skippedCount += 1;

        // 10-minute silent cache for skipped/filtered mints to keep night.log clean
        this.cooldowns.set(mint, Date.now() + 10 * 60 * 1000);

        this.state.rugcheckLast = `${rug.type.toLowerCase()} ${symbol}`;
        this.state.scannedTokens = this.state.scannedTokens.map((c, idx) =>
          idx === 0 ? { ...c, status: 'filtered' } : c
        );
        this.state.flowHighlight = {
          sourceSymbol: symbol,
          rugStatus: rug.type,
          rugDetail: rug.reason,
          execStatus: 'FLAT',
          passToExec: false,
        };
        this.appendLog(rug.type, symbol, rug.reason, 'not traded', 0);
        return;
      }

      // Stage 3: SIZER
      this.state.activeStage = 'sizer';
      const sizePct = rug.liqUsd > 100000 ? 12 : 8;
      const sizeUsd = Number((this.state.balance * (sizePct / 100)).toFixed(2));
      this.state.sizerPct = sizePct;
      this.state.sizerStatus = `sized ${sizePct}%`;
      this.state.sizerNote = `${sizePct}% of $${this.state.balance.toFixed(2)}`;
      this.state.rugcheckLast = `passed ${symbol}`;

      // Stage 4: EXECUTOR (Jupiter Quote Slippage Check + Paper Entry)
      const slipStr = await this.estimateJupiterSlippage(mint, sizeUsd);
      const slipNum = parseFloat(slipStr);
      if (slipNum > 2.0) {
        this.state.skippedCount += 1;
        this.cooldowns.set(mint, Date.now() + 10 * 60 * 1000);
        this.appendLog('SKIP', symbol, `slippage ${slipStr} > 2.0% cap`, 'not traded', 0);
        return;
      }

      const entryPrice = Number(candidate.priceUsd || 0);
      if (!entryPrice || Number.isNaN(entryPrice)) return;

      const reason = `Solana ${rug.detail} • 5m ${Number(candidate.priceChange?.m5 || 0).toFixed(1)}%`;

      // Real-money Jupiter Swap execution when LIVE_TRADING=true
      let isLiveTrade = false;
      let tokenAmountRaw = 0;
      let solSpent = 0;
      let entryOutcome = `paper $${sizeUsd.toFixed(2)}`;

      if (this.liveExecutor.isLive()) {
        const walletSol = await this.liveExecutor.getSolBalance();
        const tradeSol = Math.min(this.liveExecutor.maxTradeSol, Math.max(0.01, (walletSol || 0) * (sizePct / 100)));
        if (!walletSol || walletSol < tradeSol + 0.05) {
          this.appendLog('SKIP', symbol, `insufficient SOL (${(walletSol || 0).toFixed(3)} SOL, need ${(tradeSol + 0.05).toFixed(3)})`, 'not traded', 0);
          return;
        }
        const lamportsIn = Math.round(tradeSol * LAMPORTS_PER_SOL);
        const swap = await this.liveExecutor.executeSwap({
          inputMint: SOL_MINT,
          outputMint: mint,
          amountRaw: lamportsIn,
        });
        isLiveTrade = true;
        tokenAmountRaw = swap.outAmount;
        solSpent = tradeSol;
        entryOutcome = `LIVE ${tradeSol.toFixed(3)} SOL • tx:${swap.txSignature.slice(0, 8)}...`;
      }

      this.state.openPosition = {
        mint,
        symbol,
        pairAddress: candidate.pairAddress,
        entryPrice,
        currentPrice: entryPrice,
        highPrice: entryPrice,
        sizeUsd,
        sizePct,
        slip: slipStr,
        reason,
        isLive: isLiveTrade,
        tokenAmountRaw,
        solSpent,
        openedAt: Date.now(),
      };

      this.state.activeStage = 'executor';
      this.state.executorStatus = `OPEN ${symbol}`;
      this.state.executorNote = isLiveTrade ? `LIVE long ${symbol}` : `paper long ${symbol}`;
      this.state.scannedTokens = this.state.scannedTokens.map((c, idx) =>
        idx === 0 ? { ...c, status: 'passed' } : c
      );
      this.state.flowHighlight = {
        sourceSymbol: symbol,
        rugStatus: 'PASSED',
        rugDetail: rug.detail,
        execStatus: `OPEN ${symbol}`,
        passToExec: true,
      };
      this.state.featuredTrade = {
        symbol,
        status: 'OPEN',
        pnl: 0,
        entry: entryPrice,
        exit: entryPrice,
        slip: slipStr,
        size: `${sizePct}% of equity`,
        reason,
        exitReason: 'monitoring live price (TP +11% / SL -8% / 45m)',
      };
      this.appendLog('ENTER', symbol, reason, entryOutcome, 0);
    } catch (err) {
      this.state.apiStatus = `API retry (${err.message})`;
      this.state.scannerNext = `retrying Solana feed: ${err.message}`;
    }
  }

  start() {
    if (this.timer) return;
    // 1s clock + every 6s live Solana scan/monitor
    let counter = 0;
    this.stepLiveSolana().then(() => this.emit());

    this.timer = setInterval(async () => {
      if (!this.state.running) return;
      this.state.elapsedSeconds += 1;
      counter += 1;
      if (counter % 6 === 0 && !this.isTicking) {
        this.isTicking = true;
        try {
          await this.stepLiveSolana();
        } finally {
          this.isTicking = false;
        }
      }
      this.emit();
    }, 1000);
  }

  toggleRun() {
    this.state.running = !this.state.running;
    this.emit();
  }

  manualClose() {
    if (this.state.openPosition) {
      this.closeOpenPosition('manual close by operator');
      this.emit();
    }
  }

  reset() {
    this.seenMints.clear();
    this.cooldowns.clear();
    this.state = this.createInitialState();
    this.emit();
    this.stepLiveSolana().then(() => this.emit());
  }
}
