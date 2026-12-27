# Digital Wellness (CSC336)
## Run
1. Install PostgreSQL and create a database: `CREATE DATABASE digital_wellness;` Tables are created on first run.
2. `cd backend`, copy `.env.example` to `.env`, put your PostgreSQL password in `DATABASE_URL`, then `npm install` and `npm run dev`.
3. Second terminal: `cd frontend`, `npm install`, `npm run dev`, open http://localhost:5173.

Earlier accounts are not moved: register again.

## CDF coverage
1. Three-tier: React (presentation), Express (logic), PostgreSQL (data).
2. HTML forms, semantic elements, images.
3. CSS box model, Flexbox, Grid, responsive design, Bootstrap grid.
4. ES6+, closures, map/filter/reduce/forEach, events, regex, JSON, Promises, Fetch.
5. Express, REST, status codes, middleware, Sequelize ORM, sessions, cookies, token auth, EJS template.
6. React components, hooks, state, React Router, API integration.
7. Helmet, rate limiting, scrypt hashing, httpOnly SameSite cookie, validation.

## Deploy and domain
Host the repo on a Node host. Build: `cd frontend && npm install && npm run build && cd ../backend && npm install`. Start: `cd backend && npm start`. Set `NODE_ENV=production`, `DATABASE_URL` (hosted PostgreSQL) and `CLIENT_ORIGIN` (your site URL). Add your domain in the host settings and point its DNS record there. HTTPS is required.

Sleep ranges are general guidance, not medical advice.
