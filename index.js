const express = require('express');
const axios = require('axios');
const app = express();
app.use(express.json());
app.use((req,res,next)=>{res.header('Access-Control-Allow-Origin','*');res.header('Access-Control-Allow-Headers','Content-Type, Authorization');if(req.method==='OPTIONS')return res.sendStatus(200);next();});

const FINMIND_TOKEN = process.env.FINMIND_TOKEN || process.env.finmind_token || '';
const FINMIND_BASE = 'https://api.finmindtrade.com/api/v4';
const headers = () => FINMIND_TOKEN ? { Authorization: `Bearer ${FINMIND_TOKEN}` } : {};
let stockInfoCache = { at: 0, data: [] };

function dateNDaysAgo(n){const d=new Date();d.setDate(d.getDate()-n);return d.toISOString().slice(0,10)}
async function finmindData(params){const {data}=await axios.get(`${FINMIND_BASE}/data`,{params,headers:headers(),timeout:20000});if(data.status && data.status!==200) throw new Error(data.msg || 'FinMind error');return data.data || []}
async function getStockInfo(){const now=Date.now();if(stockInfoCache.data.length && now-stockInfoCache.at<24*3600*1000)return stockInfoCache.data;const data=await finmindData({dataset:'TaiwanStockInfo'});stockInfoCache={at:now,data};return data}

app.get('/',(req,res)=>res.json({status:'ok',service:'twstock-watch-proxy',token:FINMIND_TOKEN?'set':'missing'}));

app.get('/search',async(req,res)=>{try{const q=String(req.query.query||'').trim().toLowerCase();if(!q)return res.json({stocks:[]});const all=await getStockInfo();const results=all.filter(s=>String(s.stock_id||'').toLowerCase().includes(q)||String(s.stock_name||'').toLowerCase().includes(q)).filter(s=>['twse','tpex','上市','上櫃','股票'].some(t=>String(s.type||s.industry_category||'').includes(t)) || /^\d{4}$/.test(String(s.stock_id))).slice(0,12).map(s=>({stock_id:String(s.stock_id),stock_name:s.stock_name||s.stock_id,industry_category:s.industry_category,type:s.type}));res.json({stocks:results,coins:results.map(s=>({symbol:s.stock_id,name:s.stock_name}))});}catch(e){console.error('[search]',e.message);res.json({stocks:[],coins:[]});}});

app.get('/klines',async(req,res)=>{try{const symbol=String(req.query.symbol||req.query.stock_id||'').trim();const limit=Math.min(parseInt(req.query.limit||'160',10)||160,300);if(!symbol)return res.status(400).json({error:'missing symbol'});const start_date=req.query.start_date || dateNDaysAgo(Math.ceil(limit*2.2));const end_date=req.query.end_date || new Date().toISOString().slice(0,10);let rows=await finmindData({dataset:'TaiwanStockPrice',data_id:symbol,start_date,end_date});rows=rows.sort((a,b)=>String(a.date).localeCompare(String(b.date))).slice(-limit);res.json(rows);}catch(e){console.error('[klines]',e.message);res.json([]);}});

app.get('/prices',async(req,res)=>{try{const symbols=String(req.query.symbols||'').split(',').map(s=>s.trim()).filter(Boolean);if(!symbols.length)return res.status(400).json({error:'missing symbols'});const result={RAW:{}};await Promise.all(symbols.map(async sym=>{try{const rows=await finmindData({dataset:'TaiwanStockPrice',data_id:sym,start_date:dateNDaysAgo(20),end_date:new Date().toISOString().slice(0,10)});const sorted=rows.sort((a,b)=>String(a.date).localeCompare(String(b.date)));const last=sorted[sorted.length-1],prev=sorted[sorted.length-2];if(last){result.RAW[sym]={TWD:{PRICE:+last.close,CHANGEPCT24H:prev?((+last.close-+prev.close)/+prev.close*100):0,VOLUME24HOURTO:+last.Trading_money||0,LASTUPDATE:last.date}}}}catch(e){}}));res.json(result);}catch(e){console.error('[prices]',e.message);res.json({RAW:{}});}});

app.get('/usage',async(req,res)=>{try{const {data}=await axios.get('https://api.web.finmindtrade.com/v2/user_info',{headers:headers(),timeout:10000});res.json(data);}catch(e){res.status(500).json({error:e.response?.data||e.message});}});

const port=process.env.PORT||3000;
app.listen(port,()=>console.log(`TWStock proxy running on ${port}`));
