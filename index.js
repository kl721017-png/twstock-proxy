const express = require("express");
const axios = require("axios");

const app = express();
app.use(express.json());
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.sendStatus(200);
  next();
});

const FINMIND_TOKEN = process.env.FINMIND_TOKEN || process.env.finmind_token || "";
const FINMIND_BASE = "https://api.finmindtrade.com/api/v4/data";

function ymd(d) { return d.toISOString().slice(0, 10); }
function daysAgo(n) { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); }
function withToken(params) { return FINMIND_TOKEN ? { ...params, token: FINMIND_TOKEN } : params; }

async function finmind(params) {
  const { data } = await axios.get(FINMIND_BASE, { params: withToken(params), timeout: 15000 });
  if (!data || data.status !== 200) {
    throw new Error(data?.msg || "FinMind API error");
  }
  return data.data || [];
}

// 搜尋台股 / ETF：/search?query=2330 或 /search?query=台積電
app.get("/search", async (req, res) => {
  const q = String(req.query.query || "").trim().toUpperCase();
  if (!q) return res.status(400).json({ error: "缺少 query" });
  try {
    const rows = await finmind({ dataset: "TaiwanStockInfo" });
    const stocks = rows
      .filter(s => {
        const id = String(s.stock_id || "").toUpperCase();
        const name = String(s.stock_name || "").toUpperCase();
        const type = String(s.type || "");
        return (id.includes(q) || name.includes(q)) && !id.includes(".") && (type.includes("twse") || type.includes("tpex") || type.includes("etf") || true);
      })
      .slice(0, 12)
      .map(s => ({ symbol: String(s.stock_id), name: s.stock_name || s.stock_id, industry: s.industry_category || "" }));
    res.json({ stocks, coins: stocks });
  } catch (e) {
    res.json({ stocks: [], coins: [] });
  }
});

// 取得追蹤股最近價格：/prices?symbols=2330,0050
app.get("/prices", async (req, res) => {
  const symbols = String(req.query.symbols || "").split(",").map(s => s.trim()).filter(Boolean).slice(0, 50);
  if (!symbols.length) return res.status(400).json({ error: "缺少 symbols" });
  const out = { RAW: {} };
  await Promise.all(symbols.map(async (sym) => {
    try {
      const rows = await finmind({ dataset: "TaiwanStockPrice", data_id: sym, start_date: daysAgo(14), end_date: ymd(new Date()) });
      const clean = rows.filter(r => r.close != null).sort((a,b) => String(a.date).localeCompare(String(b.date)));
      const last = clean[clean.length - 1];
      const prev = clean[clean.length - 2];
      if (!last) return;
      const price = Number(last.close);
      const prevClose = prev ? Number(prev.close) : price;
      const changePct = prevClose ? ((price - prevClose) / prevClose) * 100 : 0;
      out.RAW[sym] = {
        TWD: {
          PRICE: price,
          CHANGEPCT24HOUR: changePct,
          TOTALVOLUME24HTO: Number(last.Trading_money || last.trading_money || 0),
          VOLUME24HOUR: Number(last.Trading_Volume || last.trading_volume || 0),
          LASTUPDATE: last.date
        }
      };
    } catch (e) {}
  }));
  res.json(out);
});

// 日 K：/klines?symbol=2330&interval=1D&limit=120
// 目前 FinMind 免費常用資料以日資料為主；1H/4H 先回傳日K，前端第一版只顯示日線。
app.get("/klines", async (req, res) => {
  const symbol = String(req.query.symbol || "").trim();
  const limit = Math.min(parseInt(req.query.limit || "120", 10), 300);
  if (!symbol) return res.status(400).json({ error: "缺少 symbol" });
  try {
    const rows = await finmind({ dataset: "TaiwanStockPrice", data_id: symbol, start_date: daysAgo(Math.max(limit * 2, 220)), end_date: ymd(new Date()) });
    const data = rows
      .filter(r => r.open != null && r.max != null && r.min != null && r.close != null)
      .sort((a,b) => String(a.date).localeCompare(String(b.date)))
      .slice(-limit)
      .map(r => ({
        time: r.date,
        open: Number(r.open),
        high: Number(r.max),
        low: Number(r.min),
        close: Number(r.close),
        volume: Number(r.Trading_Volume || r.trading_volume || 0)
      }));
    res.json(data);
  } catch (e) {
    res.json([]);
  }
});

app.get("/", (req, res) => res.json({ status: "ok", source: "FinMind", token: FINMIND_TOKEN ? "set" : "not_set" }));
app.listen(process.env.PORT || 3000, () => console.log("TW Stock Watch proxy started"));
