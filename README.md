# FreshMart Supermarket POS (TiDB Cloud)

Node.js + Express + TiDB (MySQL-compatible) with a plain HTML/JS frontend.

## Setup
1. `npm install`
2. Copy `.env.example` to `.env` and fill in your TiDB Cloud details
   (TiDB Cloud -> your cluster -> **Connect**): `TIDB_HOST`, `TIDB_PORT`, `TIDB_USER`, `TIDB_PASSWORD`, `TIDB_DATABASE`.
3. `npm start` (or `npm run dev`)
4. Open http://localhost:3000 and press **First-time setup** to create the admin account.

Tables are created automatically on the first start.

## Notes
- Connection uses TLS, which TiDB Cloud requires. Set `TIDB_SSL=false` only for a local MySQL.
- Forgot the admin password: `node scripts/reset-admin.js`
- Deleting a product removes it from the database; past sales keep their own copy of the item.
