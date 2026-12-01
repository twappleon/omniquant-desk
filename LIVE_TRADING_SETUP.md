# OmniQuantAI — Solana 實盤自動下單前置準備與升級步驟

本文件說明如何將目前的 **Paper Trading（模擬盤）** 安全地升級為 **Solana DEX（Jupiter）實盤自動下單**。

---

## 第一步：準備獨立的機器人專用錢包（Burner Wallet）

1. 在 Phantom / Solflare 建立一個**全新的專用子錢包**（切勿使用主力錢包或存放大額資產的錢包）。
2. 僅轉入**可承受全損的測試資金**（建議 `0.2 ~ 0.5 SOL`）。
3. 錢包內務必額外預留至少 `0.05 SOL` 作為手續費（Gas）、Priority Fee 與建立 Token Account 的租金（Rent）。
4. 匯出該錢包的 Base58 私鑰，後續將填入本地 `.env`（專案中的 `.gitignore` 已排除 `.env`，**切勿將私鑰寫進程式碼或推上 GitHub**）。

---

## 第二步：申請專用的 Solana Mainnet RPC

公開節點（`https://api.mainnet-beta.solana.com`）容易遇到 `429 Too Many Requests` 限流且確認速度慢。  
建議至以下任一服務申請免費方案並取得專屬 Mainnet RPC URL：

- **Helius**：`https://mainnet.helius-rpc.com/?api-key=YOUR_API_KEY`
- **QuickNode**：專屬 Solana Mainnet Endpoint

---

## 第三步：建立本地 `.env` 設定檔

複製專案內的 `.env.example` 為 `.env`，並填入以下參數與硬性風控上限：

```env
# 實盤總開關：確認要啟用真錢自動下單時才改為 true
LIVE_TRADING=false

# 專用錢包 Base58 私鑰（請勿外洩或提交至 Git）
SOLANA_PRIVATE_KEY=YOUR_BASE58_PRIVATE_KEY

# 專用 Solana Mainnet RPC URL
SOLANA_RPC_URL=https://mainnet.helius-rpc.com/?api-key=YOUR_API_KEY

# 實盤風控硬上限
MAX_TRADE_SOL=0.05
MAX_DAILY_LOSS_PCT=15
MAX_SLIPPAGE_BPS=200
MAX_PRIORITY_FEE_SOL=0.0005
```

---

## 第四步：安裝 Solana 官方簽章套件

目前系統（模擬盤）為零依賴；啟用實盤簽章需於專案目錄安裝：

```bash
npm install @solana/web3.js bs58 dotenv
```

---

## 第五步：接線實盤執行流程（於 `backend/solanaDesk.mjs`）

實盤模式下，`EXECUTOR` 會依下列安全順序執行：

1. **檢查總開關與熔斷狀態**：確認 `LIVE_TRADING=true`，且當日虧損未達 `MAX_DAILY_LOSS_PCT`。
2. **取得 Jupiter 報價**：呼叫 `https://lite-api.jup.ag/swap/v1/quote`，確認預估滑點未超過 `MAX_SLIPPAGE_BPS`（預設 `200` = `2.0%`）。
3. **取得簽章交易**：呼叫 `https://lite-api.jup.ag/swap/v1/swap` 取得 Base64 編碼的 `VersionedTransaction`。
4. **本地私鑰簽章並送鏈**：使用 `@solana/web3.js` 反序列化交易、以 `Keypair` 簽章，透過 `SOLANA_RPC_URL` 執行 `sendRawTransaction` 與 `confirmTransaction`。
5. **監控與平倉**：持續追蹤價格，觸發止盈（`+15%`）、移動停利或止損（`-8%`）時，同樣透過 Jupiter Swap 賣回 `SOL` 並將完整交易簽章（Tx Signature）寫入 `night.log`。

---

## 上線前檢查清單

- [ ] 已先觀察 `night.log` 模擬盤表現與實際滑點
- [ ] 已使用獨立小額測試錢包（非主錢包）
- [ ] `.env` 檔案未出現在 `git status` 中
- [ ] 已設定 `MAX_TRADE_SOL` 與 `MAX_DAILY_LOSS_PCT` 熔斷上限
- [ ] 已取得穩定專用 Solana RPC URL
