import clsx from "clsx";
import { ChevronRight } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Card, CardHeader } from "@/components/ui/Card";

/** General advice for writing prompts that cache well and parse cleanly. */
export function PromptGuide({ defaultOpen }: { defaultOpen?: string }) {
  const [open, setOpen] = useState<string | null>(defaultOpen ?? null);
  const section = (id: string, title: string, body: ReactNode) => (
    <div key={id} className="border-t border-line first:border-t-0">
      <button
        type="button"
        onClick={() => setOpen((o) => (o === id ? null : id))}
        aria-expanded={open === id}
        className="flex w-full items-center gap-1.5 px-5 py-3 text-left text-sm font-medium text-stone-800 hover:bg-subtle"
      >
        <ChevronRight
          className={clsx(
            "h-4 w-4 shrink-0 transition-transform",
            open === id && "rotate-90",
          )}
        />
        {title}
      </button>
      {open === id && (
        <div className="space-y-2 px-5 pb-4 text-sm leading-relaxed text-stone-600">
          {body}
        </div>
      )}
    </div>
  );

  return (
    <Card>
      <CardHeader
        title="Writing an optimised prompt"
        subtitle="Order it for caching, and write it so answers are easy to score."
      />
      {section(
        "order",
        "Fixed first, changing last",
        <>
          <p>
            Providers cache the start of a prompt that is exactly the same as an
            earlier request. The first character that differs ends the cached
            part, so put things in this order:
          </p>
          <ol className="list-decimal space-y-0.5 pl-5">
            <li>System prompt: role, rules and output format.</li>
            <li>Fixed instructions and any reference material.</li>
            <li>
              Few-shot examples, looping over <code>{"{{ examples }}"}</code>:
              the same for almost every record.
            </li>
            <li>
              The record's fields, e.g. <code>{"{{ question }}"}</code> and its
              choices.
            </li>
            <li>
              A short closing cue, e.g. <code>Answer:</code>
            </li>
          </ol>
          <p>
            Keep the fixed part byte for byte the same: no dates, times, IDs or
            random values, and no record fields in the system prompt.
          </p>
        </>,
      )}
      {section(
        "clear",
        "Write clearly",
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Say the task and the exact answer format, e.g. “Answer with a single
            letter, A to D.”
          </li>
          <li>Give the role and rules once, in the system prompt.</li>
          <li>
            Mark record data off with delimiters, e.g.{" "}
            <code>{"<question>{{ question }}</question>"}</code>, so it can't be
            mistaken for instructions.
          </li>
          <li>
            Write few-shot examples in the same format as the real question and
            answer.
          </li>
          <li>Ask for the answer last, so a short reply is easy to parse.</li>
          <li>
            Remove instructions that contradict each other; one clear rule beats
            three similar ones.
          </li>
        </ul>,
      )}
      {section(
        "example",
        "Before and after",
        <>
          <p>
            It starts with the question, so nothing can be cached, and the
            examples come last:
          </p>
          <pre className="whitespace-pre-wrap rounded-md border border-line bg-subtle p-2.5 font-mono text-xs text-stone-800">
            {
              "{{ question }}\n{% for c in choices %}{{ letters[loop.index0] }}. {{ c }}\n{% endfor %}\nYou are a careful expert. Think about each option, then answer with one letter.\n{% for e in examples %}{{ e.input.question }}\nAnswer: {{ e.reference.answer }}\n\n{% endfor %}"
            }
          </pre>
          <p>Rules in the system prompt, examples next, the record last:</p>
          <pre className="whitespace-pre-wrap rounded-md border border-line bg-subtle p-2.5 font-mono text-xs text-stone-800">
            {
              "System: You are a careful expert. Answer with a single letter.\n\n{% for e in examples %}{{ e.input.question }}\nAnswer: {{ e.reference.answer }}\n\n{% endfor %}<question>{{ question }}</question>\n{% for c in choices %}{{ letters[loop.index0] }}. {{ c }}\n{% endfor %}\nAnswer:"
            }
          </pre>
        </>,
      )}
      {section(
        "providers",
        "How providers cache",
        <>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <span className="font-medium text-stone-800">Anthropic:</span> the
              request has to ask for it with <code>cache_control</code>. The
              cache lives 5 minutes, refreshed on every hit, or 1 hour at a
              higher write price. Minimum 512 tokens on current Claude models,
              1,024 to 4,096 on older ones. Evalix doesn't send{" "}
              <code>cache_control</code> yet, so Anthropic runs aren't cached.
            </li>
            <li>
              <span className="font-medium text-stone-800">OpenAI:</span>{" "}
              automatic. Minimum 1,024 tokens on GPT-5.6 and later, kept at
              least 30 minutes (12 hours on request).
            </li>
            <li>
              <span className="font-medium text-stone-800">Google:</span>{" "}
              implicit caching is automatic on Gemini 2.5 and later. Minimum
              4,096 tokens on Gemini 3 and 4, 2,048 on Gemini 2.5.
            </li>
          </ul>
          <p className="text-xs text-stone-500">
            From the{" "}
            <a
              className="link"
              href="https://platform.claude.com/docs/en/build-with-claude/prompt-caching"
              target="_blank"
              rel="noreferrer"
            >
              Anthropic
            </a>
            ,{" "}
            <a
              className="link"
              href="https://developers.openai.com/api/docs/guides/prompt-caching"
              target="_blank"
              rel="noreferrer"
            >
              OpenAI
            </a>{" "}
            and{" "}
            <a
              className="link"
              href="https://aistudio.google.com/docs/caching"
              target="_blank"
              rel="noreferrer"
            >
              Google
            </a>{" "}
            docs, December 2026.
          </p>
        </>,
      )}
    </Card>
  );
}
