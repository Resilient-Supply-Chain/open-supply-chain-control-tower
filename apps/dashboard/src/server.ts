import express from 'express';
import cors from 'cors';
import fs from 'fs/promises';
import path from 'path';

// Serves the static site assembled by scripts/build-site.mjs.
//
// The page itself only needs static files (it fetches site/data/*.json), so the
// same folder also runs on any static host. The /api routes below are kept for
// backward compatibility and read the same generated files.

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// dist/server.js -> ../site
const SITE_DIR = path.resolve(__dirname, '../site');
const DATA_DIR = path.join(SITE_DIR, 'data');

app.use(cors());
app.get('/favicon.ico', (_req, res) => res.status(204).end());
app.use(express.static(SITE_DIR));

async function readJson(file: string): Promise<unknown> {
    return JSON.parse(await fs.readFile(file, 'utf-8'));
}

app.get('/api/dates', async (_req, res) => {
    try {
        res.json(await readJson(path.join(DATA_DIR, 'dates.json')));
    } catch (e) {
        console.error('Error loading dates:', e);
        res.status(500).json({ error: 'Failed to load dates' });
    }
});

app.get('/api/risks', async (req, res) => {
    try {
        const { dates, default: def } = await readJson(path.join(DATA_DIR, 'dates.json')) as { dates: string[]; default: string };
        const requested = typeof req.query.date === 'string' ? req.query.date : '';
        // Only dates listed in dates.json map to files, which also rules out path tricks.
        const date = dates.includes(requested) ? requested : def;
        res.json(await readJson(path.join(DATA_DIR, 'risks', `${date}.json`)));
    } catch (e) {
        console.error('Error loading risks:', e);
        res.status(500).json({ error: 'Failed to retrieve risk data' });
    }
});

app.get('/api/highways', async (_req, res) => {
    try {
        res.json(await readJson(path.join(DATA_DIR, 'highways.json')));
    } catch {
        res.status(500).json({ error: 'Failed to load highway data' });
    }
});

app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
    console.log(`Serving ${SITE_DIR}`);
});
