# OmniQuantAI — Solana 真實資金上線完整流程與前置準備

本文件提供從 **Paper Trading（模擬盤）** 安全升級至 **Solana DEX（Jupiter）真實資金自動下單** 的完整步驟。

---

## 第 0 步：先通過模擬盤驗證（上真錢前必看）

在投入任何真實資金前，請先讓系統以 `SOLANA LIVE`（Paper Mode）持續運行至少 **24 小時（或累積 20～30 筆以上不同代幣的已平倉紀錄）**，並確認 [night.log](./night.log)：

- 扣除雙邊預估滑點與手續費後，淨損益仍維持正報酬
- 勝率與最大回撤在可承受範圍內
- `RUG CHECK`、保本停損（`+5%` 觸發 `+1%` 保本）、45 分鐘時間停損均正常運作

---

## 第 1 步：建立「機器人專用小額錢包」（約 2 分鐘）

1. 打開 **Phantom**（或 Solflare）錢包。
2. 點左上角帳號名稱 → **新增帳號（Add / Create New Account）**，可命名為 `OmniQuant Bot`。
   - ⚠️ **切勿使用主力錢包**或存放大額資產的帳號。
3. 從主錢包或交易所轉入 **可承受全損的測試資金**：建議 **`0.25 ~ 0.5 SOL`**（其中至少預留 `0.05 SOL` 作為鏈上手續費、Priority Fee 與建立 Token Account 租金）。
4. 切換到該專用帳號 → 設定 → **顯示私鑰（Show Private Key）**，複製 Base58 私鑰備用。
   - ⚠️ **絕對不要**將私鑰貼到公開聊天室、截圖或提交至 GitHub。

---

## 第 2 步：申請免費的專用 Solana Mainnet RPC（約 2 分鐘）

公開節點（`https://api.mainnet-beta.solana.com`）容易遇上 `429 Too Many Requests` 限流且確認慢，實盤必須使用專用 RPC：

1. 前往 **Helius**（https://www.helius.dev/）或 **QuickNode** 免費註冊帳號。
2. 登入後在 Dashboard 找到 **RPCs / API Keys**。
3. 複製你的 **Solana Mainnet RPC URL**（格式範例：`https://mainnet.helius-rpc.com/?api-key=YOUR_API_KEY`）。

---

## 第 3 步：建立並填寫本地 `.env` 設定檔

在專案根目錄複製 `.env.example` 為 `.env`：

```bash
cp .env.example .env
```

用編輯器打開本地 `.env`，填入你的私鑰、RPC URL 與硬性風控上限（`.gitignore` 已自動忽略 `.env`，不會被推上 GitHub）：

```env
# 實盤總開關：確認完成測試要跑真錢時才改為 true
LIVE_TRADING=false

# 專用錢包 Base58 私鑰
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

## 第 4 步：安裝 Solana 官方交易簽章套件

目前模擬盤為零依賴；啟用實盤鏈上簽章需安裝官方 SDK：

```bash
npm install @solana/web3.js bs58 dotenv
```

---

## 第 5 步：實盤執行流程與安全熔斷機制

啟用 `LIVE_TRADING=true` 後，`EXECUTOR` 會依下列順序執行：

1. **熔斷檢查**：確認當日累計虧損未超過 `MAX_DAILY_LOSS_PCT`（預設 `15%`），否則自動暫停系統。
2. **Jupiter 報價檢查**：呼叫 `https://lite-api.jup.ag/swap/v1/quote`，確認滑點不超過 `MAX_SLIPPAGE_BPS`（預設 `200` = `2.0%`），且下單金額不超過 `MAX_TRADE_SOL`。
3. **取得並簽章交易**：呼叫 `https://lite-api.jup.ag/swap/v1/swap` 取得 Base64 `VersionedTransaction`，在本地用 `SOLANA_PRIVATE_KEY` 簽章。
4. **送鏈確認與監控**：透過 `SOLANA_RPC_URL` 送出並確認上鏈，持續監控價格並依 **+15% 止盈 / +5% 啟動 +1% 保本停損 / 45 分鐘時間停損 / -8% 停損** 自動賣回 `SOL`，將完整交易簽章（Tx Signature）寫入 `night.log`。

---

## 上線前最終檢查清單

- [ ] 模擬盤已穩定跑過 24 小時（20～30 筆以上已平倉紀錄）且扣成本後為正報酬
- [ ] 已使用獨立小額測試錢包（`0.25 ~ 0.5 SOL`，非主力錢包）
- [ ] 已申請專用 Helius / QuickNode Mainnet RPC URL
- [ ] `.env` 已正確填寫且確認 `git status` 未追蹤 `.env`
- [ ] 已設定 `MAX_TRADE_SOL` 與 `MAX_DAILY_LOSS_PCT` 熔斷上限
