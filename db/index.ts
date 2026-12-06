import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import * as schema from './schema';

const sql = neon(process.env.DATABASE_URL!);
export const db = drizzle(sql, { schema });

// Ensures tables exist in Neon without needing CLI drizzle-kit push
export async function ensureTablesExist() {
  await sql`
    CREATE TABLE IF NOT EXISTS courses (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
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
      grid_x INTEGER NOT NULL,
      grid_y INTEGER NOT NULL,
      prerequisite_slugs JSONB NOT NULL DEFAULT '[]'::jsonb,
      lesson_markdown TEXT NOT NULL,
      small_hurdle JSONB NOT NULL,
      large_hurdle JSONB NOT NULL,
      status TEXT NOT NULL DEFAULT 'clouded',
      mastery_score INTEGER NOT NULL DEFAULT 0,
      last_feedback TEXT,
      UNIQUE(course_id, grid_x, grid_y)
    );
  `;
}
