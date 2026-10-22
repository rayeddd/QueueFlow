"use client";

import React from "react";
import { AlertCircle, ChevronDown, FileText } from "lucide-react";
import {
  type IntakeQuestion,
  type IntakeResponseInput,
  MAX_TEXT_ANSWER_LENGTH,
} from "@/lib/events/intake";

export interface IntakeValidationResult {
  isValid: boolean;
  errors: Record<string, string>;
  formattedResponses: IntakeResponseInput[];
}

/**
 * Pure helper to format attendee answers into canonical IntakeResponseInput payloads.
 * Only non-empty trimmed answers are included so optional blank answers are not snapshotted.
 */
export function formatIntakeResponses(
  questions: IntakeQuestion[],
  answers: Record<string, string>
): IntakeResponseInput[] {
  const result: IntakeResponseInput[] = [];
  for (const q of questions) {
    const raw = answers[q.id];
    if (typeof raw === "string") {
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

/**
 * Pure validation helper for attendee intake responses against the event's intakeSchema.
 * Enforces:
 * - All required questions must have non-empty, trimmed answers.
 * - Text answers must not exceed MAX_TEXT_ANSWER_LENGTH (500 chars).
 * - Dropdown answers must match one of the event's configured options.
 *
 * Returns validation status, error messages mapped by question ID, and formatted responses.
 */
export function validateAttendeeIntake(
  questions: IntakeQuestion[],
  answers: Record<string, string>
): IntakeValidationResult {
  const errors: Record<string, string> = {};

  for (const q of questions) {
    const raw = answers[q.id] ?? "";
    const trimmed = raw.trim();

    // 1. Check required
    if (q.required && trimmed.length === 0) {
      errors[q.id] = `"${q.label || "This question"}" is required.`;
      continue;
    }

    // 2. Validate content if present
    if (trimmed.length > 0) {
      if (q.type === "TEXT") {
        if (raw.length > MAX_TEXT_ANSWER_LENGTH) {
          errors[q.id] = `Answer cannot exceed ${MAX_TEXT_ANSWER_LENGTH} characters (currently ${raw.length}).`;
        }
      } else if (q.type === "DROPDOWN") {
        const validOptions = q.options ?? [];
        if (!validOptions.includes(trimmed)) {
          errors[q.id] = `Please select a valid option from the dropdown list.`;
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

export interface IntakeQuestionnaireProps {
  questions: IntakeQuestion[];
  answers: Record<string, string>;
  errors?: Record<string, string>;
  onChange: (questionId: string, value: string) => void;
  disabled?: boolean;
  className?: string;
}

export function IntakeQuestionnaire({
  questions,
  answers,
  errors = {},
  onChange,
  disabled = false,
  className = "",
}: IntakeQuestionnaireProps) {
  // If event has no questions configured, gracefully render nothing
  if (!questions || questions.length === 0) {
    return null;
  }

  return (
    <div
      className={`space-y-4 pt-4 border-t border-white/10 ${className}`}
      aria-label="Event Intake Questions"
    >
      <div className="flex items-center gap-2 pb-1">
        <FileText className="w-4 h-4 text-cyan-400 shrink-0" />
        <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-400">
          Intake Questions
        </h3>
      </div>

      <div className="space-y-4">
        {questions.map((q) => {
          const value = answers[q.id] ?? "";
          const error = errors[q.id];
          const inputId = `intake-${q.id}`;
          const errorId = `intake-error-${q.id}`;
          const isOverLimit = q.type === "TEXT" && value.length > MAX_TEXT_ANSWER_LENGTH;

          return (
            <div key={q.id} className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor={inputId}
                  className="block text-xs font-semibold text-slate-300"
                >
                  {q.label}
                  {q.required ? (
                    <span className="text-rose-400 ml-1" title="Required">
                      *
                    </span>
                  ) : (
                    <span className="text-slate-500 text-[10px] ml-1.5 font-normal">
                      (optional)
                    </span>
                  )}
                </label>
              </div>

              {q.type === "TEXT" ? (
                <div>
                  <textarea
                    id={inputId}
                    rows={2}
                    value={value}
                    disabled={disabled}
                    onChange={(e) => onChange(q.id, e.target.value)}
                    placeholder="Enter your answer..."
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? errorId : undefined}
                    aria-required={q.required}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 bg-black/40 border ${
                      error
                        ? "border-rose-500/60 focus:border-rose-400 focus:ring-rose-400/30"
                        : "border-white/10 focus:border-cyan-400 focus:ring-cyan-400/30"
                    } rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-1 transition-all resize-none disabled:opacity-50 disabled:cursor-not-allowed`}
                  />
                  <div className="flex justify-between items-center mt-1 text-[11px] text-slate-500 px-0.5">
                    {error ? (
                      <span id={errorId} role="alert" className="text-rose-400 flex items-center gap-1 font-medium">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        {error}
                      </span>
                    ) : (
                      <span />
                    )}
                    <span className={isOverLimit ? "text-rose-400 font-semibold" : "text-slate-500"}>
                      {value.length}/{MAX_TEXT_ANSWER_LENGTH}
                    </span>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="relative">
                    <select
                      id={inputId}
                      value={value}
                      disabled={disabled}
                      onChange={(e) => onChange(q.id, e.target.value)}
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? errorId : undefined}
                      aria-required={q.required}
                      className={`w-full min-h-[44px] pl-3.5 pr-10 py-2.5 bg-black/40 border ${
                        error
                          ? "border-rose-500/60 focus:border-rose-400 focus:ring-rose-400/30"
                          : "border-white/10 focus:border-cyan-400 focus:ring-cyan-400/30"
                      } rounded-xl text-sm text-white focus:outline-none focus:ring-1 transition-all appearance-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}
                    >
                      <option value="" className="bg-[#131127] text-slate-400">
                        -- Select an option --
                      </option>
                      {(q.options || []).map((opt) => (
                        <option key={opt} value={opt} className="bg-[#131127] text-white">
                          {opt}
                        </option>
                      ))}
                    </select>
                    <div className="absolute inset-y-0 right-0 pr-3.5 flex items-center pointer-events-none text-slate-400">
                      <ChevronDown className="w-4 h-4" />
                    </div>
                  </div>
                  {error && (
                    <span
                      id={errorId}
                      role="alert"
                      className="text-rose-400 text-[11px] font-medium flex items-center gap-1 mt-1 px-0.5"
                    >
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      {error}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default IntakeQuestionnaire;
