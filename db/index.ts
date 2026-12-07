import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import * as schema from './schema';

const sql = neon(process.env.DATABASE_URL!);
export const db = drizzle(sql, { schema });

export async function ensureTablesExist() {
  await sql`
    CREATE TABLE IF NOT EXISTS courses (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      source_markdown TEXT NOT NULL DEFAULT '',
      character_skin TEXT NOT NULL DEFAULT 'red-knight',
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS blocks (
      id SERIAL PRIMARY KEY,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      slug TEXT NOT NULL,
      title TEXT NOT NULL,
      concept_scope TEXT NOT NULL DEFAULT '',
      grid_x INTEGER NOT NULL,
      grid_y INTEGER NOT NULL,
      prerequisite_slugs JSONB NOT NULL DEFAULT '[]'::jsonb,
      is_hydrated BOOLEAN NOT NULL DEFAULT FALSE,
      lesson_markdown TEXT NOT NULL DEFAULT '',
      examples JSONB NOT NULL DEFAULT '[]'::jsonb,
      explained_simply TEXT NOT NULL DEFAULT '',
      small_hurdle JSONB NOT NULL DEFAULT '{"questions":[]}'::jsonb,
      large_hurdle JSONB NOT NULL DEFAULT '{"scenarioPrompt":"","rubricCriteria":[],"referenceSolution":""}'::jsonb,
      status TEXT NOT NULL DEFAULT 'clouded',
      mastery_score INTEGER NOT NULL DEFAULT 0,
      last_feedback TEXT,
      UNIQUE(course_id, grid_x, grid_y)
    );
  `;

  await sql`ALTER TABLE courses ADD COLUMN IF NOT EXISTS source_markdown TEXT NOT NULL DEFAULT '';`;
  await sql`ALTER TABLE blocks ADD COLUMN IF NOT EXISTS concept_scope TEXT NOT NULL DEFAULT '';`;
  await sql`ALTER TABLE blocks ADD COLUMN IF NOT EXISTS is_hydrated BOOLEAN NOT NULL DEFAULT FALSE;`;
  await sql`ALTER TABLE blocks ADD COLUMN IF NOT EXISTS examples JSONB NOT NULL DEFAULT '[]'::jsonb;`;
  await sql`ALTER TABLE blocks ADD COLUMN IF NOT EXISTS explained_simply TEXT NOT NULL DEFAULT '';`;
  await sql`ALTER TABLE blocks ALTER COLUMN lesson_markdown SET DEFAULT '';`;
  await sql`ALTER TABLE blocks ALTER COLUMN small_hurdle SET DEFAULT '{"questions":[]}'::jsonb;`;
  await sql`ALTER TABLE blocks ALTER COLUMN large_hurdle SET DEFAULT '{"scenarioPrompt":"","rubricCriteria":[],"referenceSolution":""}'::jsonb;`;
  await sql`ALTER TABLE blocks ADD COLUMN IF NOT EXISTS current_level INTEGER NOT NULL DEFAULT 1;`;
}
