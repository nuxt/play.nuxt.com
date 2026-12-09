import type { ShjLanguageDefinition, ShjLanguages } from "rangi";

/**
 * Grammars rangi was not built with, handed to `tokenize` as its `languages` option — which
 * merges them over the bundled registry, so a name here is one rangi has and a name it has
 * never heard of is one more language the editor paints.
 *
 * **The page's rather than a workbench's**, unlike everything a manifest contributes
 * ({@link ../extensions/api/languages.ts}): what tokenizes is a CodeMirror parser, and a
 * parser has no host to ask. Two things keep that honest — a name already registered is left
 * alone, so nothing here is ever a second answer about one language, and whoever registers
 * one takes it away again. Nothing registers on a server: a converted grammar arrives with an
 * install ({@link ../extensions/vsix/grammar.ts}), and a server render has no install.
 */
const REGISTERED: ShjLanguages = {};

/** What every `tokenize` call passes; empty until something has been installed. */
export const grammars = (): ShjLanguages => REGISTERED;

/**
 * Paint `lang` with these rules until the disposer is called. First wins, as a container and
 * a command do — and a name rangi already carries is never one of these, the converter
 * refusing a language this workbench can already highlight.
 */
export function registerGrammar(lang: string, rules: ShjLanguageDefinition): () => void {
  if (REGISTERED[lang]) return () => {};
  REGISTERED[lang] = rules;
  return () => {
    delete REGISTERED[lang];
  };
}

/**
 * Where a language id is not a name rangi already knows. Everything else is one of its
 * grammars or an alias of one, which is why this is four rows rather than a second table.
 * Plain text is no grammar at all rather than rangi's `plain`: a parser that highlights
 * nothing still parses, and the whole document at that.
 */
const GRAMMARS: Record<string, string> = {
  javascriptreact: "jsx",
  plaintext: "",
  shellscript: "bash",
  typescriptreact: "tsx",
};

/**
 * What highlights a language: rangi's own name for it, where the ids are VSCode's
 * ({@link ../extensions/api/languages.ts | languageIdOf}).
 *
 * Beside the registry rather than beside the editor's own highlighting, since a view is not the
 * only thing that paints — the chat pane paints a tool's answer in the language of the file it
 * named ({@link ../extensions/chat/index.ts}), and one table is what keeps the two agreeing.
 */
export const grammarOf = (id: string): string => GRAMMARS[id] ?? id;
