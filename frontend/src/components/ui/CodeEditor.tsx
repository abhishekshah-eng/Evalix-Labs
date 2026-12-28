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
import { useEffect, useMemo, useState } from "react";

/** Code-editor colours: GitHub light and VS Code Dark+. */
const PALETTE = {
  light: {
    bg: "#ffffff",
    fg: "#1f2328",
    gutter: "#f6f8fa",
    gutterFg: "#8c959f",
    line: "#f3f4f6",
    sel: "#c8ddfb",
    key: "#0550ae",
    str: "#0a3069",
    num: "#0550ae",
    kw: "#cf222e",
    comment: "#6e7781",
    punct: "#57606a",
    cursor: "#1f2328",
  },
  dark: {
    bg: "#1e1e1e",
    fg: "#d4d4d4",
    gutter: "#1e1e1e",
    gutterFg: "#6e7681",
    line: "#2a2d2e",
    sel: "#264f78",
    key: "#9cdcfe",
    str: "#ce9178",
    num: "#b5cea8",
    kw: "#569cd6",
    comment: "#6a9955",
    punct: "#808080",
    cursor: "#aeafad",
  },
};

function themeFor(mode: "light" | "dark") {
  const c = PALETTE[mode];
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
      { dark: mode === "dark" },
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

/** Follows the app's light/dark switch (the `dark` class on <html>). */
function useDocumentTheme() {
  const read = () =>
    document.documentElement.classList.contains("dark") ? "dark" : "light";
  const [mode, setMode] = useState<"light" | "dark">(read);
  useEffect(() => {
    const obs = new MutationObserver(() => setMode(read()));
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => obs.disconnect();
  }, []);
  return mode;
}

export function CodeEditor({
  value,
  onChange,
  readOnly,
  height,
  completions,
}: {
  value: string;
  onChange?: (v: string) => void;
  readOnly?: boolean;
  height?: string;
  completions?: CompletionSource;
}) {
  const mode = useDocumentTheme();
  const extensions = useMemo(
    () => [
      yaml(),
      indentUnit.of("  "),
      EditorView.lineWrapping,
      ...themeFor(mode),
      ...(completions ? [autocompletion({ override: [completions] })] : []),
    ],
    [mode, completions],
  );
  return (
    <div className="overflow-hidden rounded-lg border border-line">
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
