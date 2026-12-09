import { defineLanguageFacet, Language, languageDataProp } from "@codemirror/language";

import {
  type Input,
  NodeSet,
  NodeType,
  Parser,
  type PartialParse,
  Tree,
  type TreeFragment,
} from "@lezer/common";

import { styleTags, type Tag, tags } from "@lezer/highlight";

import { tokenize } from "rangi";

import type { Extension } from "../types.ts";
import { grammars } from "./grammars.ts";

/**
 * rangi's fifteen token types, as the tags a CodeMirror highlight style colours — so
 * the theme picks the colours and rangi's own themes never enter the bundle. Exported for
 * the hover tooltip, which paints a fence through the same map rather than a table of its own.
 */
export const TOKEN_TAGS: Record<string, Tag> = {
  bool: tags.bool,
  class: tags.className,
  cmnt: tags.comment,
  deleted: tags.deleted,
  err: tags.invalid,
  esc: tags.escape,
  func: tags.function(tags.variableName),
  insert: tags.inserted,
  kwd: tags.keyword,
  num: tags.number,
  oper: tags.operator,
  section: tags.heading,
  str: tags.string,
  type: tags.typeName,
  var: tags.variableName,
};

const NAMES = Object.keys(TOKEN_TAGS);

/** Node ids index `NODES`: 0 is lezer's own placeholder, 1 the document, the rest the tokens. */
const IDS: Record<string, number> = Object.fromEntries(NAMES.map((name, i) => [name, i + 2]));

const DATA = defineLanguageFacet();

const TOP = NodeType.define({
  id: 1,
  name: "Document",
  top: true,
  props: [[languageDataProp, DATA]],
});

const NODES = new NodeSet([
  NodeType.none,
  TOP,
  ...NAMES.map((name, i) => NodeType.define({ id: i + 2, name })),
]).extend(styleTags(TOKEN_TAGS));

/**
 * `tokenize` returns tokens in order, raw and gapless, so offsets are the running
 * length. Untyped runs are left out — a gap in the tree just reads as unstyled text.
 */
function parse(code: string, lang: string, from: number): Tree {
  const buffer: number[] = [];
  let pos = from;

  for (const token of tokenize(code, { lang, languages: grammars() })) {
    const id = token.type ? IDS[token.type] : undefined;
    if (id) buffer.push(id, pos, pos + token.text.length, 4);
    pos += token.text.length;
  }

  return Tree.build({ buffer, nodeSet: NODES, topID: 1, start: from, length: code.length });
}

/**
 * rangi tokenizes the whole document in one pass; a token can span line breaks (a
 * block comment, a template literal), so a fragment parsed alone mis-highlights.
 */
class RangiParse implements PartialParse {
  parsedPos: number;
  stoppedAt: number | null = null;

  #input: Input;
  #lang: string;
  #from: number;
  #to: number;

  constructor(input: Input, lang: string, from: number, to: number) {
    this.#input = input;
    this.#lang = lang;
    this.#from = from;
    this.#to = to;
    this.parsedPos = from;
  }

  advance(): Tree {
    const to = this.stoppedAt === null ? this.#to : Math.min(this.#to, this.stoppedAt);
    this.parsedPos = to;
    return parse(this.#input.read(this.#from, to), this.#lang, this.#from);
  }

  stopAt(pos: number): void {
    this.stoppedAt = pos;
  }
}

class RangiParser extends Parser {
  #lang: string;

  constructor(lang: string) {
    super();
    this.#lang = lang;
  }

  createParse(
    input: Input,
    _fragments: readonly TreeFragment[],
    ranges: readonly { from: number; to: number }[],
  ): PartialParse {
    return new RangiParse(
      input,
      this.#lang,
      ranges[0]?.from ?? 0,
      ranges.at(-1)?.to ?? input.length,
    );
  }
}

const CACHE = new Map<string, Language>();

/**
 * A name rangi does not know highlights nothing rather than failing, so any file
 * extension can be handed over as is.
 */
export function rangiLanguage(lang: string): Language {
  let language = CACHE.get(lang);
  if (!language) CACHE.set(lang, (language = new Language(DATA, new RangiParser(lang), [], lang)));
  return language;
}

/** The extension for `lang`, or nothing at all when no language is given. */
export function rangiLanguageExtension(lang?: string): Extension {
  return lang ? rangiLanguage(lang).extension : [];
}
