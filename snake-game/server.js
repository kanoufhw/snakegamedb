import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function normalizeSupabaseUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('Missing SUPABASE_URL environment variable.');
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('SUPABASE_URL is not a valid URL.');
  }

  // Convert a Supabase Dashboard URL (if provided) into the Project API URL.
  if (parsed.hostname === 'supabase.com') {
    const match = parsed.pathname.match(/^\/dashboard\/project\/([a-z0-9-]+)(?:\/|$)/i);
    if (match) {
      const apiUrl = `https://${match[1]}.supabase.co`;
      console.warn(
        `[config] SUPABASE_URL was a dashboard URL; normalized to Project API URL: ${apiUrl}`
      );
      return apiUrl;
    }
  }

  return parsed.origin;
}

const SUPABASE_URL = normalizeSupabaseUrl(process.env.SUPABASE_URL);
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY?.trim();

if (!SUPABASE_SECRET_KEY) {
  throw new Error('Missing SUPABASE_SECRET_KEY environment variable.');
}

// Server-only Supabase admin client (never exposed to browser code)
const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false
  }
});

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '16kb' }));

// Handle malformed JSON request bodies cleanly
app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body must be valid JSON.' });
  }
  return next(err);
});

app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

async function findOrCreatePlayer(playerName) {
  const { data: existingRows, error: findError } = await supabase
    .from('player')
    .select('player_id, player_name')
    .eq('player_name', playerName)
    .limit(1);

  if (findError) {
    throw findError;
  }

  if (existingRows && existingRows.length > 0) {
    return existingRows[0];
  }

  const { data: createdPlayer, error: createError } = await supabase
    .from('player')
    .insert({ player_name: playerName })
    .select('player_id, player_name')
    .single();

  // If a unique constraint exists on player_name and two requests raced, re-fetch
  if (createError?.code === '23505') {
    const { data: retryRows, error: retryError } = await supabase
      .from('player')
      .select('player_id, player_name')
      .eq('player_name', playerName)
      .limit(1);

    if (retryError) {
      throw retryError;
    }
    if (retryRows && retryRows.length > 0) {
      return retryRows[0];
    }
  }

  if (createError) {
    throw createError;
  }

  return createdPlayer;
}

app.post('/api/scores', async (req, res) => {
  try {
    const { player_name, score } = req.body ?? {};

    if (typeof player_name !== 'string') {
      return res.status(400).json({ error: 'Player name is required.' });
    }

    const trimmedName = player_name.trim();
    if (trimmedName.length === 0) {
      return res.status(400).json({ error: 'Player name cannot be empty.' });
    }

    if (trimmedName.length > 100) {
      return res.status(400).json({
        error: 'Player name must be 100 characters or fewer.'
      });
    }

    if (typeof score !== 'number' || !Number.isSafeInteger(score) || score < 0) {
      return res.status(400).json({
        error: 'Score must be a nonnegative integer.'
      });
    }

    const player = await findOrCreatePlayer(trimmedName);

    const { data: insertedScore, error: scoreError } = await supabase
      .from('game_score')
      .insert({
        player_id: player.player_id,
        score,
        played_at: new Date().toISOString()
      })
      .select('score_id, player_id, score, played_at')
      .single();

    if (scoreError) {
      throw scoreError;
    }

    return res.status(201).json({
      message: 'Score saved successfully.',
      entry: {
        score_id: insertedScore.score_id,
        player_id: insertedScore.player_id,
        player_name: player.player_name,
        score: insertedScore.score,
        played_at: insertedScore.played_at
      }
    });
  } catch (err) {
    console.error('[POST /api/scores] Error:', err?.message || err);
    return res.status(500).json({
      error: 'Unable to save score to the database. Please try again.'
    });
  }
});

app.get('/api/leaderboard', async (req, res) => {
  try {
    const rawLimit = Number.parseInt(String(req.query.limit ?? '10'), 10);
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(rawLimit, 1), 50)
      : 10;

    // Inner join game_score -> player on player_id, ordered by score DESC
    const { data, error } = await supabase
      .from('game_score')
      .select('score_id, player_id, score, played_at, player!inner(player_name)')
      .order('score', { ascending: false })
      .order('played_at', { ascending: true })
      .limit(limit);

    if (!error) {
      const leaderboard = (data ?? []).map((row) => {
        const joinedPlayer = Array.isArray(row.player) ? row.player[0] : row.player;
        return {
          score_id: row.score_id,
          player_id: row.player_id,
          player_name: joinedPlayer?.player_name ?? 'Unknown',
          score: row.score,
          played_at: row.played_at
        };
      });

      return res.json({ leaderboard });
    }

    // Fallback if the database has no foreign key constraint defined between game_score and player
    if (error.code === 'PGRST200') {
      const { data: scores, error: scoresErr } = await supabase
        .from('game_score')
        .select('score_id, player_id, score, played_at')
        .order('score', { ascending: false })
        .order('played_at', { ascending: true })
        .limit(limit);

      if (scoresErr) throw scoresErr;

      const playerIds = [...new Set((scores ?? []).map((s) => s.player_id))];
      if (playerIds.length === 0) {
        return res.json({ leaderboard: [] });
      }

      const { data: players, error: playersErr } = await supabase
        .from('player')
        .select('player_id, player_name')
        .in('player_id', playerIds);

      if (playersErr) throw playersErr;

      const playerMap = new Map(
        (players ?? []).map((p) => [p.player_id, p.player_name])
      );

      const leaderboard = (scores ?? [])
        .filter((row) => playerMap.has(row.player_id))
        .map((row) => ({
          score_id: row.score_id,
          player_id: row.player_id,
          player_name: playerMap.get(row.player_id),
          score: row.score,
          played_at: row.played_at
        }));

      return res.json({ leaderboard });
    }

    throw error;
  } catch (err) {
    console.error('[GET /api/leaderboard] Error:', err?.message || err);
    return res.status(500).json({
      error: 'Unable to load leaderboard from the database.'
    });
  }
});

app.listen(PORT, () => {
  console.log(`Snake server running at http://localhost:${PORT}`);
});
