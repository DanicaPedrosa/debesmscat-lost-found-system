'use strict';
/** server.js — DEBESMSCAT Lost and Found Management System (Express entry point). */
const path = require('path');
const express = require('express');
const { attachUser, cleanExpired } = require('./middleware');

const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));
app.use(attachUser);

// expire stale sessions periodically
setInterval(cleanExpired, 6 * 3600 * 1000).unref();

app.use('/api/auth', require('./routes/auth'));
app.use('/api', require('./routes/items'));
app.use('/api', require('./routes/workflow'));
app.use('/api', require('./routes/system'));

// basic JSON 404 for unknown API paths
app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not found.' }));

// static front end
app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/app', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'app.html')));

// error handler (bad JSON bodies etc.)
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.type === 'entity.parse.failed' ? 400 : 500)
    .json({ error: err.type === 'entity.parse.failed' ? 'Invalid JSON body.' : 'Internal server error.' });
});

app.listen(PORT, () => {
  console.log(`DEBESMSCAT Lost & Found System running at http://localhost:${PORT}`);
});