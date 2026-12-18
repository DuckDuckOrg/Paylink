# PayLink frontend

Thin React client for the demo flows. No business rules live here: every action
is one API call to the S1 gateway and the raw response is shown.

```bash
cd frontend
npm install
npm run dev   # http://localhost:5173, proxies /api to http://localhost:3000
```

Set `VITE_API_URL` to point the dev proxy at another gateway. Pages: login/OTP,
wallet (balance, history, top-up), billers and required fields, inquiry and pay,
payment search/detail/history, admin fee and limit rules, notifications.
