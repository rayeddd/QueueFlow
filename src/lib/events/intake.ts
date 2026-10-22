import { z } from "zod";

export const MAX_INTAKE_QUESTIONS = 10;
export const MIN_DROPDOWN_OPTIONS = 2;
export const MAX_DROPDOWN_OPTIONS = 10;
export const MAX_QUESTION_LABEL_LENGTH = 120;
export const MAX_DROPDOWN_OPTION_LENGTH = 60;
export const MAX_TEXT_ANSWER_LENGTH = 500;

export const INTAKE_QUESTION_TYPES = ["TEXT", "DROPDOWN"] as const;
export type IntakeQuestionType = (typeof INTAKE_QUESTION_TYPES)[number];

export interface IntakeQuestion {
  id: string;
  type: IntakeQuestionType;
  label: string;
  required: boolean;
  options?: string[];
}

export interface IntakeResponseInput {
  questionId: string;
  answer: string;
}

export interface IntakeResponseSnapshot {
  questionId: string;
  questionLabel: string;
  type: IntakeQuestionType;
  answer: string;
  options?: string[];
}

export class IntakeValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IntakeValidationError";
  }
}

/**
 * Validates a single IntakeQuestion definition configured by an event host.
 */
export const intakeQuestionSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(1, "Question ID is required")
      .max(50, "Question ID cannot exceed 50 characters"),
    type: z.enum(INTAKE_QUESTION_TYPES, {
      message: "Question type must be TEXT or DROPDOWN",
    }),
    label: z
      .string()
      .trim()
      .min(1, "Question label is required")
      .max(
        MAX_QUESTION_LABEL_LENGTH,
        `Question label cannot exceed ${MAX_QUESTION_LABEL_LENGTH} characters`
      ),
    required: z.boolean(),
    options: z
      .array(
        z
          .string()
          .trim()
          .min(1, "Option cannot be blank")
          .max(
            MAX_DROPDOWN_OPTION_LENGTH,
            `Option cannot exceed ${MAX_DROPDOWN_OPTION_LENGTH} characters`
          )
      )
      .optional(),
  })
  .superRefine((question, ctx) => {
    if (question.type === "DROPDOWN") {
      if (!question.options || question.options.length < MIN_DROPDOWN_OPTIONS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Dropdown questions must have at least ${MIN_DROPDOWN_OPTIONS} options`,
          path: ["options"],
        });
        return;
      }

      if (question.options.length > MAX_DROPDOWN_OPTIONS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Dropdown questions cannot have more than ${MAX_DROPDOWN_OPTIONS} options`,
          path: ["options"],
        });
        return;
      }

      const normalizedOptions = question.options.map((opt) => opt.trim().toLowerCase());
      const uniqueOptions = new Set(normalizedOptions);
      if (uniqueOptions.size !== normalizedOptions.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Dropdown options must be unique",
          path: ["options"],
        });
      }
    } else if (question.type === "TEXT") {
      if (question.options && question.options.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Text questions must not have dropdown options",
          path: ["options"],
        });
      }
    }
  });

/**
 * Validates the full list of IntakeQuestions for an event.
 * Enforces maximum question count and ID uniqueness.
 */
export const intakeSchemaValidator = z
  .array(intakeQuestionSchema)
  .max(
    MAX_INTAKE_QUESTIONS,
    `Cannot have more than ${MAX_INTAKE_QUESTIONS} intake questions per event`
  )
  .superRefine((questions, ctx) => {
    const ids = new Set<string>();
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (ids.has(q.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate question ID: ${q.id}`,
          path: [i, "id"],
        });
      }
      ids.add(q.id);
    }
  });

/**
 * Validates attendee response submission DTO for a single question.
 */
export const intakeResponseInputSchema = z.object({
  questionId: z
    .string()
    .trim()
    .min(1, "Question ID is required")
    .max(50, "Question ID cannot exceed 50 characters"),
  answer: z
    .string()
    .max(
      MAX_TEXT_ANSWER_LENGTH,
      `Answer cannot exceed ${MAX_TEXT_ANSWER_LENGTH} characters`
    ),
});

/**
 * Validates attendee response list DTO.
 */
export const intakeResponsesInputSchema = z
  .array(intakeResponseInputSchema)
  .max(
    MAX_INTAKE_QUESTIONS,
    `Cannot submit more than ${MAX_INTAKE_QUESTIONS} responses`
  )
  .superRefine((responses, ctx) => {
    const ids = new Set<string>();
    for (let i = 0; i < responses.length; i++) {
      const r = responses[i];
      if (ids.has(r.questionId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate response for question ID: ${r.questionId}`,
          path: [i, "questionId"],
        });
      }
      ids.add(r.questionId);
    }
  });

/**
 * Generates a stable client-side unique question identifier compatible with QueueFlow.
 */
export function generateQuestionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `q_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
  }
  return `q_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 8)}`;
}

/**
 * Sanitizes and normalizes an intake schema for Firestore storage,
 * stripping empty/undefined fields so that Firestore Admin SDK writes succeed cleanly.
 */
export function sanitizeIntakeSchema(questions: IntakeQuestion[]): IntakeQuestion[] {
  return questions.map((q) => {
    if (q.type === "DROPDOWN") {
      return {
        id: q.id.trim(),
        type: "DROPDOWN" as const,
        label: q.label.trim(),
        required: Boolean(q.required),
        options: (q.options || []).map((opt) => opt.trim()),
      };
    }
    return {
      id: q.id.trim(),
      type: "TEXT" as const,
      label: q.label.trim(),
      required: Boolean(q.required),
    };
  });
}

/**
 * Validates attendee intake responses against the authoritative event schema
 * loaded from Firestore.
 *
 * Rules:
 * - Every submitted question ID must exist in authoritativeSchema.
 * - Every required question must have a non-empty, trimmed answer.
 * - Text answers must be strings not exceeding MAX_TEXT_ANSWER_LENGTH.
 * - Dropdown answers must exactly match one of the authoritative options.
 * - Rejects duplicate response question IDs.
 * - Optional questions with blank/unanswered answers are omitted from the snapshots.
 * - Snapshots strictly use the server's question labels, types, and options.
 */
export function validateAndSnapshotIntakeResponses(
  authoritativeSchema: unknown,
  rawResponses: unknown
): IntakeResponseSnapshot[] {
  const schema: IntakeQuestion[] = Array.isArray(authoritativeSchema)
    ? (authoritativeSchema as IntakeQuestion[])
    : [];
  const responses: IntakeResponseInput[] = Array.isArray(rawResponses)
    ? (rawResponses as IntakeResponseInput[])
    : [];

  const schemaMap = new Map<string, IntakeQuestion>(
    schema.map((q) => [q.id, q])
  );

  // 1. Check duplicate response IDs and malformed items
  const seenResponseIds = new Set<string>();
  const responseMap = new Map<string, string>();

  for (const resp of responses) {
    if (typeof resp !== "object" || resp === null || typeof resp.questionId !== "string") {
      throw new IntakeValidationError("Malformed intake response structure");
    }
    const qId = resp.questionId.trim();
    if (seenResponseIds.has(qId)) {
      throw new IntakeValidationError(`Duplicate response for question ID: ${qId}`);
    }
    seenResponseIds.add(qId);

    // 2. Question ID must exist in event's schema
    if (!schemaMap.has(qId)) {
      throw new IntakeValidationError(`Unknown question ID: "${qId}"`);
    }

    if (typeof resp.answer !== "string") {
      throw new IntakeValidationError(`Answer for question ID "${qId}" must be a string`);
    }

    responseMap.set(qId, resp.answer);
  }

  // 3. Validate answers against authoritative schema
  const snapshots: IntakeResponseSnapshot[] = [];

  for (const question of schema) {
    const hasResponse = responseMap.has(question.id);
    const rawAnswer = hasResponse ? responseMap.get(question.id)! : "";
    const trimmedAnswer = rawAnswer.trim();

    if (question.required) {
      if (!hasResponse || trimmedAnswer.length === 0) {
        throw new IntakeValidationError(
          `Answer is required for question: "${question.label}"`
        );
      }
    }

    if (hasResponse && trimmedAnswer.length > 0) {
      if (question.type === "TEXT") {
        if (trimmedAnswer.length > MAX_TEXT_ANSWER_LENGTH) {
          throw new IntakeValidationError(
            `Answer for question "${question.label}" cannot exceed ${MAX_TEXT_ANSWER_LENGTH} characters`
          );
        }

        snapshots.push({
          questionId: question.id,
          questionLabel: question.label,
          type: "TEXT",
          answer: trimmedAnswer,
        });
      } else if (question.type === "DROPDOWN") {
        const validOptions = question.options ?? [];
        if (!validOptions.includes(rawAnswer.trim())) {
          throw new IntakeValidationError(
            `Invalid option "${rawAnswer.trim()}" selected for question: "${question.label}"`
          );
        }

        snapshots.push({
          questionId: question.id,
          questionLabel: question.label,
          type: "DROPDOWN",
          answer: rawAnswer.trim(),
          ...(validOptions.length > 0 ? { options: validOptions } : {}),
        });
      }
    }
  }

  return snapshots;
}
