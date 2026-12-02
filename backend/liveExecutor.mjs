import 'dotenv/config';
import { Connection, Keypair, VersionedTransaction, LAMPORTS_PER_SOL } from '@solana/web3.js';
import bs58 from 'bs58';

export const SOL_MINT = 'So11111111111111111111111111111111111111112';
const JUP_BASE = 'https://lite-api.jup.ag/swap/v1';

export class LiveSolanaExecutor {
  constructor() {
    this.enabled = String(process.env.LIVE_TRADING || 'false').toLowerCase() === 'true';
    this.rpcUrl = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
    this.maxTradeSol = Math.max(0.005, Number(process.env.MAX_TRADE_SOL || 0.05));
    this.maxDailyLossPct = Math.max(1, Number(process.env.MAX_DAILY_LOSS_PCT || 15));
    this.maxSlippageBps = Math.min(500, Math.max(25, Number(process.env.MAX_SLIPPAGE_BPS || 200)));
    this.maxPriorityFeeLamports = Math.round(Number(process.env.MAX_PRIORITY_FEE_SOL || 0.0005) * LAMPORTS_PER_SOL);

    this.connection = null;
    this.keypair = null;
    this.initError = null;
    this.startDaySol = null;
    this.dailyPnlSol = 0;
    this.killSwitchTripped = false;

    this.init();
  }

  init() {
    if (!this.enabled) return;
    const rawKey = (process.env.SOLANA_PRIVATE_KEY || '').trim();
    if (!rawKey) {
      this.initError = 'LIVE_TRADING=true but SOLANA_PRIVATE_KEY is empty in .env';
      this.enabled = false;
      return;
    }
    try {
      const secret = bs58.decode(rawKey);
      this.keypair = Keypair.fromSecretKey(secret);
      this.connection = new Connection(this.rpcUrl, 'confirmed');
    } catch (err) {
      this.initError = `Invalid SOLANA_PRIVATE_KEY: ${err.message}`;
      this.enabled = false;
    }
  }

  isLive() {
    return Boolean(this.enabled && this.keypair && this.connection && !this.killSwitchTripped);
  }

  async getSolBalance() {
    if (!this.connection || !this.keypair) return null;
    const lamports = await this.connection.getBalance(this.keypair.publicKey);
    const sol = lamports / LAMPORTS_PER_SOL;
    if (this.startDaySol === null) this.startDaySol = sol;
    return sol;
  }

  recordTradePnlSol(deltaSol) {
    this.dailyPnlSol += deltaSol;
    if (this.startDaySol && this.startDaySol > 0) {
      const lossPct = (-this.dailyPnlSol / this.startDaySol) * 100;
      if (lossPct >= this.maxDailyLossPct) {
        this.killSwitchTripped = true;
      }
    }
  }

  getSummary() {
    return {
      liveEnabled: this.isLive(),
      configuredFlag: String(process.env.LIVE_TRADING || 'false').toLowerCase() === 'true',
      wallet: this.keypair ? this.keypair.publicKey.toBase58() : null,
      initError: this.initError,
      killSwitchTripped: this.killSwitchTripped,
      maxTradeSol: this.maxTradeSol,
      maxDailyLossPct: this.maxDailyLossPct,
      dailyPnlSol: Number(this.dailyPnlSol.toFixed(4)),
    };
  }

  async fetchQuote(inputMint, outputMint, amountRaw) {
    const url =
      `${JUP_BASE}/quote?inputMint=${inputMint}&outputMint=${outputMint}` +
      `&amount=${amountRaw}&slippageBps=${this.maxSlippageBps}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Jupiter quote HTTP ${res.status}`);
    const data = await res.json();
    if (data.error) throw new Error(`Jupiter quote: ${data.error}`);
    return data;
  }

  async executeSwap({ inputMint, outputMint, amountRaw, maxRetries = 2 }) {
    if (!this.isLive()) {
      throw new Error('Live executor is disabled or kill-switch is active');
    }

    let lastErr = null;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const quoteResponse = await this.fetchQuote(inputMint, outputMint, amountRaw);
        const swapRes = await fetch(`${JUP_BASE}/swap`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            quoteResponse,
            userPublicKey: this.keypair.publicKey.toBase58(),
            wrapAndUnwrapSol: true,
            dynamicComputeUnitLimit: true,
            prioritizationFeeLamports: {
              priorityLevelWithMaxLamports: {
                maxLamports: this.maxPriorityFeeLamports,
                priorityLevel: 'high',
              },
            },
          }),
          signal: AbortSignal.timeout(10000),
        });

        if (!swapRes.ok) throw new Error(`Jupiter swap HTTP ${swapRes.status}`);
        const swapJson = await swapRes.json();
        if (!swapJson.swapTransaction) {
          throw new Error(swapJson.error || 'Missing swapTransaction from Jupiter');
        }

        const txBuf = Buffer.from(swapJson.swapTransaction, 'base64');
        const tx = VersionedTransaction.deserialize(txBuf);
        tx.sign([this.keypair]);

        const sig = await this.connection.sendRawTransaction(tx.serialize(), {
          skipPreflight: false,
          maxRetries: 2,
        });
        const latestBlock = await this.connection.getLatestBlockhash('confirmed');
        await this.connection.confirmTransaction(
          { signature: sig, ...latestBlock },
          'confirmed'
        );

        return {
          txSignature: sig,
          inAmount: Number(quoteResponse.inAmount),
          outAmount: Number(quoteResponse.outAmount),
          priceImpactPct: Math.abs(Number(quoteResponse.priceImpactPct || 0)) * 100,
        };
      } catch (err) {
        lastErr = err;
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 1200));
        }
      }
    }
    throw lastErr;
  }
}
