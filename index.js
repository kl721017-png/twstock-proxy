const express = require("express");
const axios = require("axios");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const FINMIND_TOKEN = process.env.FINMIND_TOKEN || "";
const FINMIND_BASE = "https://api.finmindtrade.com/api/v4";

function authHeaders() {
  return FINMIND_TOKEN ? { Authorization: `Bearer ${FINMIND_TOKEN}` } : {};
}

function formatDate(d) {
  return d.toISOString().slice(0, 10);
}

function getDateRange(days = 240) {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - days);
  return {
    start_date: formatDate(start),
    end_date: formatDate(end),
  };
}

app.get("/", (req, res) => {
  res.json({
    status: "ok",
    service: "twstock-watch-proxy",
    token: FINMIND_TOKEN ? "set" : "missing",
    routes: ["/stock/:stockId", "/search?q=2330"]
  });
});

app.get("/search", async (req, res) => {
  try {
    const q = String(req.query.q || "").trim();

    const resp = await axios.get(`${FINMIND_BASE}/data`, {
      headers: authHeaders(),
      params: { dataset: "TaiwanStockInfo" },
      timeout: 20000,
    });

    const rows = resp.data?.data || [];

    const filtered = rows
      .filter(x => {
        const id = String(x.stock_id || "");
        const name = String(x.stock_name || "");
        const type = String(x.type || "");
        return (
          (id.includes(q) || name.includes(q)) &&
          (type.includes("twse") || type.includes("tpex") || type.includes("上市") || type.includes("上櫃") || type === "")
        );
      })
      .slice(0, 20)
      .map(x => ({
        stock_id: x.stock_id,
        stock_name: x.stock_name,
        industry_category: x.industry_category,
        type: x.type,
      }));

    res.json({ status: "ok", data: filtered });
  } catch (err) {
    res.status(500).json({
      status: "error",
      message: err.response?.data || err.message,
    });
  }
});

app.get("/stock/:stockId", async (req, res) => {
  try {
    const stockId = String(req.params.stockId || "").trim();
    const { start_date, end_date } = getDateRange(260);

    const priceReq = axios.get(`${FINMIND_BASE}/data`, {
      headers: authHeaders(),
      params: {
        dataset: "TaiwanStockPrice",
        data_id: stockId,
        start_date,
        end_date,
      },
      timeout: 30000,
    });

    const chipReq = axios.get(`${FINMIND_BASE}/data`, {
      headers: authHeaders(),
      params: {
        dataset: "TaiwanStockInstitutionalInvestorsBuySell",
        data_id: stockId,
        start_date,
        end_date,
      },
      timeout: 30000,
    }).catch(() => ({ data: { data: [] } }));

    const [priceResp, chipResp] = await Promise.all([priceReq, chipReq]);

    res.json({
      status: "ok",
      stockId,
      price: priceResp.data?.data || [],
      chip: chipResp.data?.data || [],
    });
  } catch (err) {
    res.status(500).json({
      status: "error",
      message: err.response?.data || err.message,
    });
  }
});

app.listen(PORT, () => {
  console.log(`twstock-watch-proxy running on ${PORT}`);
});
