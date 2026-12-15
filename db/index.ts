import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { sql } from 'drizzle-orm';
import * as schema from './schema';

const client = neon(process.env.DATABASE_URL!);
export const db = drizzle(client, { schema });

export async function ensureTablesExist() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS courses (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      domain TEXT NOT NULL DEFAULT 'misc',
      source_markdown TEXT NOT NULL DEFAULT '',
      character_skin TEXT NOT NULL DEFAULT 'red-knight',
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  await db.execute(sql`
    ALTER TABLE courses
    ADD COLUMN IF NOT EXISTS domain TEXT NOT NULL DEFAULT 'misc';
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS blocks (
      id SERIAL PRIMARY KEY,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      slug TEXT NOT NULL,
      title TEXT NOT NULL,
      concept_scope TEXT NOT NULL DEFAULT '',
      biome_name TEXT NOT NULL DEFAULT '',
      tile_type TEXT NOT NULL DEFAULT 'standard',
      grid_x INTEGER NOT NULL,
      grid_y INTEGER NOT NULL,
      prerequisite_slugs JSONB NOT NULL DEFAULT '[]'::jsonb,
      is_hydrated BOOLEAN NOT NULL DEFAULT FALSE,
      current_level INTEGER NOT NULL DEFAULT 1,
      lesson_markdown TEXT NOT NULL DEFAULT '',
      examples JSONB NOT NULL DEFAULT '[]'::jsonb,
      explainedSimply TEXT NOT NULL DEFAULT '',
      small_hurdle JSONB NOT NULL DEFAULT '{"levels":[],"questions":[]}'::jsonb,
      large_hurdle JSONB NOT NULL DEFAULT '{"scenarioPrompt":"","rubricCriteria":[],"referenceSolution":""}'::jsonb,
      status TEXT NOT NULL DEFAULT 'clouded',
      mastery_score INTEGER NOT NULL DEFAULT 0,
      last_feedback TEXT,
      last_studied_at TIMESTAMP
    );
  `);

  await db.execute(sql`
    ALTER TABLE blocks
    ADD COLUMN IF NOT EXISTS tile_type TEXT NOT NULL DEFAULT 'standard';
  `);

  await db.execute(sql`
    ALTER TABLE blocks
    ADD COLUMN IF NOT EXISTS biome_name TEXT NOT NULL DEFAULT '';
  `);

  await db.execute(sql`
    ALTER TABLE blocks
    ADD COLUMN IF NOT EXISTS last_studied_at TIMESTAMP;
  `);

  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS course_coord_idx
    ON blocks (course_id, grid_x, grid_y);
  `);
}
