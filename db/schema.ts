import { pgTable, serial, text, integer, jsonb, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

export type SmallHurdleQuestion = {
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
};

export type SmallHurdleData = {
  questions: SmallHurdleQuestion[];
};

export type LargeHurdleData = {
  scenarioPrompt: string;
  rubricCriteria: string[];
  referenceSolution: string;
};

export const courses = pgTable('courses', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  characterSkin: text('character_skin').default('red-knight').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const blocks = pgTable(
  'blocks',
  {
    id: serial('id').primaryKey(),
    courseId: integer('course_id')
      .references(() => courses.id, { onDelete: 'cascade' })
      .notNull(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    gridX: integer('grid_x').notNull(),
    gridY: integer('grid_y').notNull(),
    prerequisiteSlugs: jsonb('prerequisite_slugs').$type<string[]>().default([]).notNull(),
    lessonMarkdown: text('lesson_markdown').notNull(),
    smallHurdle: jsonb('small_hurdle').$type<SmallHurdleData>().notNull(),
    largeHurdle: jsonb('large_hurdle').$type<LargeHurdleData>().notNull(),
    // 'clouded' | 'revealed' | 'small_cleared' | 'mastered'
    status: text('status').default('clouded').notNull(),
    masteryScore: integer('mastery_score').default(0).notNull(),
    lastFeedback: text('last_feedback'),
  },
  (table) => ({
    coordIdx: uniqueIndex('course_coord_idx').on(table.courseId, table.gridX, table.gridY),
  })
);
