import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/prisma/generated/client.js';

const SOURCE_URL =
  'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json';
const BATCH_SIZE = 100;

interface LibraryExerciseInput {
  id: string;
  name: string;
  force: string | null;
  level: string | null;
  mechanic: string | null;
  equipment: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions: string[];
  category: string | null;
  images: string[];
}

function fail(message: string): never {
  throw new Error(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalString(
  record: Record<string, unknown>,
  key: string,
  index: number,
): string | null {
  const value = record[key];
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    fail(`Exercise at index ${index} has an invalid "${key}" field`);
  }
  return value;
}

function stringArray(
  record: Record<string, unknown>,
  key: string,
  index: number,
): string[] {
  const value = record[key];
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    fail(`Exercise at index ${index} has an invalid "${key}" field`);
  }
  return value;
}

function requiredString(
  record: Record<string, unknown>,
  key: string,
  index: number,
): string {
  const value = record[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail(`Exercise at index ${index} is missing a valid "${key}" field`);
  }
  return value;
}

function parseExercises(payload: unknown): LibraryExerciseInput[] {
  if (!Array.isArray(payload)) {
    fail('Exercise dataset must be a JSON array');
  }

  const seen = new Set<string>();
  return payload.map((item, index) => {
    if (!isRecord(item)) {
      fail(`Exercise at index ${index} must be an object`);
    }
    const id = requiredString(item, 'id', index);
    if (!/^[A-Za-z0-9_-]+$/.test(id)) {
      fail(`Exercise at index ${index} has an unsupported id "${id}"`);
    }
    if (seen.has(id)) {
      fail(`Exercise dataset contains duplicate id "${id}"`);
    }
    seen.add(id);

    return {
      id,
      name: requiredString(item, 'name', index),
      force: optionalString(item, 'force', index),
      level: optionalString(item, 'level', index),
      mechanic: optionalString(item, 'mechanic', index),
      equipment: optionalString(item, 'equipment', index),
      primaryMuscles: stringArray(item, 'primaryMuscles', index),
      secondaryMuscles: stringArray(item, 'secondaryMuscles', index),
      instructions: stringArray(item, 'instructions', index),
      category: optionalString(item, 'category', index),
      images: stringArray(item, 'images', index),
    };
  });
}

async function downloadExercises(): Promise<LibraryExerciseInput[]> {
  let response: Response;
  try {
    response = await fetch(SOURCE_URL, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    fail(`Could not download exercises from ${SOURCE_URL}: ${reason}`);
  }
  if (!response.ok) {
    fail(
      `Could not download exercises from ${SOURCE_URL}: HTTP ${response.status} ${response.statusText}`,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    fail(`Exercise download from ${SOURCE_URL} was not valid JSON: ${reason}`);
  }
  return parseExercises(payload);
}

async function seed(exercises: LibraryExerciseInput[]): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    fail('DATABASE_URL is not set');
  }
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    for (let start = 0; start < exercises.length; start += BATCH_SIZE) {
      const batch = exercises.slice(start, start + BATCH_SIZE);
      const rows = batch.map((exercise) => ({
        id: exercise.id,
        name: exercise.name,
        force: exercise.force,
        level: exercise.level,
        mechanic: exercise.mechanic,
        equipment: exercise.equipment,
        primary_muscles: exercise.primaryMuscles,
        secondary_muscles: exercise.secondaryMuscles,
        instructions: exercise.instructions,
        category: exercise.category,
        images: exercise.images,
      }));
      await prisma.$executeRaw`
        INSERT INTO library_exercises (
          id, name, force, level, mechanic, equipment,
          primary_muscles, secondary_muscles, instructions, category, images
        )
        SELECT
          id, name, force, level, mechanic, equipment,
          primary_muscles, secondary_muscles, instructions, category, images
        FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS source(
          id text, name text, force text, level text, mechanic text, equipment text,
          primary_muscles text[], secondary_muscles text[], instructions text[],
          category text, images text[]
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          force = EXCLUDED.force,
          level = EXCLUDED.level,
          mechanic = EXCLUDED.mechanic,
          equipment = EXCLUDED.equipment,
          primary_muscles = EXCLUDED.primary_muscles,
          secondary_muscles = EXCLUDED.secondary_muscles,
          instructions = EXCLUDED.instructions,
          category = EXCLUDED.category,
          images = EXCLUDED.images
      `;
    }

    const total = await prisma.library_exercises.count();
    console.log(
      `Seeded ${exercises.length} library exercises (${total} rows in library_exercises).`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

try {
  const exercises = await downloadExercises();
  await seed(exercises);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Seed failed: ${message}`);
  process.exitCode = 1;
}
