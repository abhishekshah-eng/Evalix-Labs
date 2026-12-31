import {
  autocompletion,
  type CompletionSource,
} from "@codemirror/autocomplete";
import { yaml } from "@codemirror/lang-yaml";
import {
  HighlightStyle,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import CodeMirror from "@uiw/react-codemirror";
import { useMemo } from "react";

/** Black background with BenchLM-style green and white text. */
const C = {
  bg: "#0a0a0a",
  fg: "#ededed",
  gutter: "#0a0a0a",
  gutterFg: "#525252",
  line: "#161616",
  sel: "#14532d",
  key: "#4ade80",
  str: "#f5f5f5",
  num: "#86efac",
  kw: "#22c55e",
  comment: "#737373",
  punct: "#a3a3a3",
  cursor: "#4ade80",
};

/** Synthwave: deep purple with neon pink, yellow and cyan, for read-only samples. */
const SYNTH: typeof C = {
  bg: "#1a1033",
  fg: "#f8f8f2",
  gutter: "#1a1033",
  gutterFg: "#7a68b0",
  line: "#241546",
  sel: "#4b2a7a",
  key: "#ff7edb",
  str: "#fede5d",
  num: "#f97e72",
  kw: "#36f9f6",
  comment: "#9a8fc8",
  punct: "#c4bfe6",
  cursor: "#ff7edb",
};

function themeFor(palette: "default" | "synthwave") {
  const c = palette === "synthwave" ? SYNTH : C;
  return [
    EditorView.theme(
      {
        "&": { backgroundColor: c.bg, color: c.fg, fontSize: "13px" },
        ".cm-content": {
          fontFamily:
            "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
          caretColor: c.cursor,
          padding: "10px 0",
        },
        ".cm-cursor": { borderLeftColor: c.cursor },
        ".cm-gutters": {
          backgroundColor: c.gutter,
          color: c.gutterFg,
          border: "none",
          paddingRight: "4px",
        },
        ".cm-activeLine": { backgroundColor: c.line },
        ".cm-activeLineGutter": { backgroundColor: c.line, color: c.fg },
        "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection":
          { backgroundColor: `${c.sel} !important` },
        ".cm-tooltip": {
          backgroundColor: c.bg,
          color: c.fg,
          border: `1px solid ${c.gutterFg}55`,
        },
        ".cm-tooltip-autocomplete ul li[aria-selected]": {
          backgroundColor: c.sel,
          color: c.fg,
        },
        ".cm-completionDetail": {
          color: c.comment,
          fontStyle: "normal",
          marginLeft: "1em",
        },
      },
      { dark: true },
    ),
    syntaxHighlighting(
      HighlightStyle.define([
        { tag: [t.propertyName, t.definition(t.propertyName)], color: c.key },
        { tag: [t.string, t.special(t.string), t.content], color: c.str },
        { tag: [t.number, t.integer, t.float], color: c.num },
        { tag: [t.bool, t.null, t.keyword, t.atom], color: c.kw },
        {
          tag: [t.comment, t.lineComment],
          color: c.comment,
          fontStyle: "italic",
        },
        {
          tag: [t.punctuation, t.separator, t.squareBracket, t.brace],
          color: c.punct,
        },
      ]),
    ),
  ];
}

export function CodeEditor({
  value,
  onChange,
  readOnly,
  height,
  completions,
  palette = "default",
}: {
  value: string;
  onChange?: (v: string) => void;
  readOnly?: boolean;
  height?: string;
  completions?: CompletionSource;
  palette?: "default" | "synthwave";
}) {
  const extensions = useMemo(
    () => [
      yaml(),
      indentUnit.of("  "),
      EditorView.lineWrapping,
      ...themeFor(palette),
      ...(completions ? [autocompletion({ override: [completions] })] : []),
    ],
    [completions, palette],
  );
  return (
    <div
      className={`overflow-hidden rounded-lg border ${palette === "synthwave" ? "border-[#6d28d9]" : "border-[#262626]"}`}
    >
      <CodeMirror
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        editable={!readOnly}
        height={height}
        theme="none"
        extensions={extensions}
        basicSetup={{
          foldGutter: true,
          highlightActiveLine: !readOnly,
          highlightActiveLineGutter: !readOnly,
          autocompletion: false,
        }}
      />
    </div>
  );
}
