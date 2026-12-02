# OmniQuantAI — Grok Bot Brain

![OmniQuantAI — Grok Bot Brain](./demo/screenshot.png)

> 🎥 Demo video: [omniquant-demo.mp4](./demo/omniquant-demo.mp4)

An interactive, multi-agent AI crypto trading desk dashboard featuring both **Live Solana DEX Monitoring (Paper Trading)** and **Demo Simulation** modes:

`SCANNER` → `RUG CHECK` → `SIZER` → `EXECUTOR` → `LOGGER` → `EQUITY` → `YOU`

## Highlights

- **Multi-Agent Pipeline**: Specialized agents for token discovery (DEX Screener), contract & liquidity risk filtering (RugCheck.xyz), equity-based position sizing, slippage-capped execution (Jupiter Quote), and reason-first logging (`night.log`).
- **Dual Mode**: Switch seamlessly between `SOLANA LIVE` (real-time on-chain data + paper execution) and `DEMO SIM` (`1x / 2x / 4x` speed).
- **Zero-Dependency Architecture**: Pure Node.js backend (`server.mjs`) + native HTML/CSS/JS frontend.

## Community & Updates

Join our Telegram for live updates, strategy discussions, and alpha sharing:

👉 **Telegram**: https://t.me/rockettem

## Run Locally

```bash
node server.mjs
```

Then open [http://localhost:4173](http://localhost:4173) in your browser.

## Documentation & Live Trading Guide

- 📘 **[LIVE_TRADING_SETUP.md](./LIVE_TRADING_SETUP.md)** — Step-by-step workflow to upgrade safely from Paper Trading to live Solana DEX execution (24h paper validation, burner wallet setup, Helius RPC, `.env` risk caps, and Jupiter swap signing).
- ⚙️ **[.env.example](./.env.example)** — Environment variables & hard risk-limit template (`LIVE_TRADING`, `MAX_TRADE_SOL`, `MAX_DAILY_LOSS_PCT`, `MAX_SLIPPAGE_BPS`).
