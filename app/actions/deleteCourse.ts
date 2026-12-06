'use server';

import { db } from '@/db';
import { courses } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

export async function deleteCourse(courseId: number) {
  await db.delete(courses).where(eq(courses.id, courseId));
  revalidatePath('/');
  redirect('/');
}
