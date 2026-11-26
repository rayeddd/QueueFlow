export const MAX_TEXT_ANSWER_LENGTH = 500;

export type IntakeQuestionType = 'TEXT' | 'DROPDOWN';

export interface IntakeQuestion {
  id: string;
  type: IntakeQuestionType | string;
  label: string;
  required: boolean;
  options?: string[];
}

export interface IntakeResponseInput {
  questionId: string;
  answer: string;
}

export interface IntakeValidationResult {
  isValid: boolean;
  errors: Record<string, string>;
  formattedResponses: IntakeResponseInput[];
}

export function formatIntakeResponses(
  questions: IntakeQuestion[],
  answers: Record<string, string>
): IntakeResponseInput[] {
  const result: IntakeResponseInput[] = [];
  for (const q of questions) {
    const raw = answers[q.id];
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (trimmed.length > 0) {
        result.push({
          questionId: q.id,
          answer: trimmed,
        });
      }
    }
  }
  return result;
}

export function validateAttendeeIntake(
  questions: IntakeQuestion[],
  answers: Record<string, string>
): IntakeValidationResult {
  const errors: Record<string, string> = {};

  for (const q of questions) {
    const raw = answers[q.id] ?? '';
    const trimmed = raw.trim();

    if (q.required && trimmed.length === 0) {
      errors[q.id] = `"${q.label || 'This question'}" is required.`;
      continue;
    }

    if (trimmed.length > 0) {
      if (q.type === 'TEXT') {
        if (raw.length > MAX_TEXT_ANSWER_LENGTH) {
          errors[q.id] = `Answer cannot exceed ${MAX_TEXT_ANSWER_LENGTH} characters (currently ${raw.length}).`;
        }
      } else if (q.type === 'DROPDOWN') {
        const validOptions = q.options ?? [];
        if (!validOptions.includes(trimmed)) {
          errors[q.id] = 'Please select a valid option from the dropdown list.';
        }
      }
    }
  }

  const isValid = Object.keys(errors).length === 0;
  const formattedResponses = isValid ? formatIntakeResponses(questions, answers) : [];

  return {
    isValid,
    errors,
    formattedResponses,
  };
}

