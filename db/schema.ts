import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export type CourseDomain = 'math' | 'econ' | 'finance' | 'misc';
export type BlockTileType = 'standard' | 'bridge' | 'island';

export type PixelPrimitive =
  | { op: 'rect'; x: number; y: number; w: number; h: number; c?: 1 | 2 | 3 }
  | { op: 'line'; x1: number; y1: number; x2: number; y2: number; c?: 1 | 2 | 3 }
  | { op: 'circle'; cx: number; cy: number; r: number; fill?: boolean; c?: 1 | 2 | 3 }
  | { op: 'axes'; ox?: number; oy?: number }
  | { op: 'bars'; values: number[]; c?: 1 | 2 | 3 }
  | { op: 'curve'; points: [number, number][]; fillUnder?: boolean; c?: 1 | 2 | 3 }
  | { op: 'dot'; x: number; y: number; r?: number; c?: 1 | 2 | 3 };

export type PixelArtSpec = {
  caption?: string;
  primitives: PixelPrimitive[];
};

export type PracticeQuestion = {
  type: 'mcq' | 'scenario_mcq' | 'true_false' | 'fill_in_blank';
  prompt: string;
  options: string[];
  correctIndex: number;
  acceptedAnswers?: string[];
  placeholder?: string;
  explanation: string;
  pixelArt?: PixelArtSpec;
};

export type LessonLevel = {
  levelNumber: number; // 1..5 (or 1..3 for bridge tiles)
  stageTitle: string;
  biteSizedLesson: string;
  keyTakeaway: string;
  questions: PracticeQuestion[];
};

export type ReferenceSheetData = {
  formulas: string[];
  keyFacts: string[];
  watchOuts: string[];
};

export type PracticeSetData = {
  referenceSheet?: ReferenceSheetData;
  levels?: LessonLevel[];
  questions?: PracticeQuestion[];
};

export type GoldMasteryData = {
  scenarioPrompt: string;
  rubricCriteria: string[];
  referenceSolution: string;
};

export const courses = pgTable('courses', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  domain: text('domain').$type<CourseDomain>().default('misc').notNull(),
  sourceMarkdown: text('source_markdown').default('').notNull(),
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
    conceptScope: text('concept_scope').default('').notNull(),
    biomeName: text('biome_name').default('').notNull(),
    tileType: text('tile_type').$type<BlockTileType>().default('standard').notNull(),
    gridX: integer('grid_x').notNull(),
    gridY: integer('grid_y').notNull(),
    prerequisiteSlugs: jsonb('prerequisite_slugs').$type<string[]>().default([]).notNull(),
    isHydrated: boolean('is_hydrated').default(false).notNull(),
    currentLevel: integer('current_level').default(1).notNull(),
    lessonMarkdown: text('lesson_markdown').default('').notNull(),
    examples: jsonb('examples').$type<string[]>().default([]).notNull(),
    explainedSimply: text('explained_simply').default('').notNull(),
    smallHurdle: jsonb('small_hurdle')
      .$type<PracticeSetData>()
      .default({ levels: [], questions: [] })
      .notNull(),
    largeHurdle: jsonb('large_hurdle')
      .$type<GoldMasteryData>()
      .default({ scenarioPrompt: '', rubricCriteria: [], referenceSolution: '' })
      .notNull(),
    // 'clouded' | 'revealed' | 'cleared' | 'gold'
    status: text('status').default('clouded').notNull(),
    masteryScore: integer('mastery_score').default(0).notNull(),
    lastFeedback: text('last_feedback'),
    lastStudiedAt: timestamp('last_studied_at'),
  },
  (table) => ({
    coordIdx: uniqueIndex('course_coord_idx').on(table.courseId, table.gridX, table.gridY),
  })
);
