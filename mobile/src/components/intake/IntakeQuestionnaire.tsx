import type { FC } from 'react';
import { AlertCircle, ChevronDown, FileText } from 'lucide-react';
import { MAX_TEXT_ANSWER_LENGTH, type IntakeQuestion } from '../../lib/intake';

export interface IntakeQuestionnaireProps {
  questions: IntakeQuestion[];
  answers: Record<string, string>;
  errors?: Record<string, string>;
  onChange: (questionId: string, value: string) => void;
  disabled?: boolean;
}

export const IntakeQuestionnaire: FC<IntakeQuestionnaireProps> = ({
  questions,
  answers,
  errors = {},
  onChange,
  disabled = false,
}) => {
  if (!questions || questions.length === 0) {
    return null;
  }

  return (
    <div className="space-y-4 pt-3 border-t border-white/10" data-testid="mobile-intake-questionnaire">
      <div className="flex items-center gap-2">
        <FileText className="w-4 h-4 text-cyan-400 shrink-0" />
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
          Required &amp; Event Details
        </h3>
      </div>

      <div className="space-y-3.5">
        {questions.map((q) => {
          const val = answers[q.id] ?? '';
          const err = errors[q.id];
          const inputId = `intake-${q.id}`;

          return (
            <div key={q.id} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={inputId} className="text-xs font-semibold text-slate-200">
                  {q.label}
                  {q.required ? (
                    <span className="text-rose-400 ml-1" aria-hidden="true">*</span>
                  ) : (
                    <span className="text-slate-500 font-normal ml-1.5">(Optional)</span>
                  )}
                </label>
                {q.type === 'TEXT' && (
                  <span className="text-[10px] text-slate-500 shrink-0">
                    {val.length}/{MAX_TEXT_ANSWER_LENGTH}
                  </span>
                )}
              </div>

              {q.type === 'DROPDOWN' ? (
                <div className="relative">
                  <select
                    id={inputId}
                    value={val}
                    disabled={disabled}
                    onChange={(e) => onChange(q.id, e.target.value)}
                    aria-required={q.required}
                    aria-invalid={Boolean(err)}
                    className="w-full min-h-[44px] appearance-none rounded-xl bg-[#0B0A1A] border border-white/10 px-3.5 py-2.5 pr-9 text-xs text-white focus:outline-none focus:ring-2 focus:ring-cyan-500 disabled:opacity-50"
                  >
                    <option value="">Select an option...</option>
                    {(q.options ?? []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                </div>
              ) : (
                <textarea
                  id={inputId}
                  value={val}
                  disabled={disabled}
                  maxLength={MAX_TEXT_ANSWER_LENGTH}
                  rows={2}
                  onChange={(e) => onChange(q.id, e.target.value)}
                  placeholder="Enter your answer..."
                  aria-required={q.required}
                  aria-invalid={Boolean(err)}
                  className="w-full rounded-xl bg-[#0B0A1A] border border-white/10 px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500 resize-none disabled:opacity-50"
                />
              )}

              {err && (
                <p role="alert" className="text-[11px] text-rose-300 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
                  <span>{err}</span>
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

