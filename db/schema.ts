import { pgTable, serial, text, integer, boolean, jsonb, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

// 1. Courses (e.g., "Real Analysis", "Advanced Materials Supply Chains")
export const courses = pgTable('courses', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  characterSkin: text('character_skin').default('red-knight').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. Square Concept Blocks placed on a 2D Tile Grid
export const blocks = pgTable('blocks', {
  id: serial('id').primaryKey(),
  courseId: integer('course_id').references(() => courses.id, { onDelete: 'cascade' }).notNull(),
  slug: text('slug').notNull(),
  title: text('title').notNull(),
  gridX: integer('grid_x').notNull(), // 2D coordinate X
  gridY: integer('grid_y').notNull(), // 2D coordinate Y
  prerequisiteSlugs: jsonb('prerequisite_slugs').$type<string[]>().default([]).notNull(),
  
  // Learning Content
  lessonMarkdown: text('lesson_markdown').notNull(),
  
  // Two-Tier Hurdles
  smallHurdle: jsonb('small_hurdle').$type<{
    questions: { prompt: string; options: string[]; correctIndex: number; explanation: string }[];
  }>().notNull(),
  
  largeHurdle: jsonb('large_hurdle').$type<{
    scenarioPrompt: string;
    rubricCriteria: string[]; // Key concepts that MUST be demonstrated to leave zero gaps
    referenceSolution: string;
  }>().notNull(),

  // Fog-of-War & Progression State
  // 'clouded' | 'revealed' (adjacent to unlocked) | 'small_cleared' | 'mastered'
  status: text('status').default('clouded').notNull(),
  masteryScore: integer('mastery_score').default(0).notNull(),
  lastFeedback: text('last_feedback'),
}, (table) => ({
  coordIdx: uniqueIndex('course_coord_idx').on(table.courseId, table.gridX, table.gridY),
}));
