import type { Lang, Speech } from "./types";

export const referenceMarker: Record<Lang, string> = { id: "[[REFERENSI]]", en: "[[REFERENCES]]" };

// The marker is the contract. Also accept common headings in manually pasted responses.
const marker = /\[\[\s*(?:referensi|references|sources|rujukan|sumber)\s*\]\]/i;
const heading = /^[ \t#*_–—-]*(?:referensi|daftar pustaka|daftar (?:sumber|rujukan)|rujukan|sumber|sources?|references|bibliography)[ \t]*(?:\([^\n)]{1,60}\))?[*_–—-]*(?::[ \t*_]*|[ \t]*$)/im;
const footnoteList = /(?:^|\n)[ \t]*\[\^?\d+\](?=[: \t]+\S)/;
const speechLabel = /^[ \t#*_]*(?:naskah(?: (?:pidato|lisan))?|pidato|speech|spoken text)[ \t*_]*(?::[ \t*_]*|\n)/i;
const url = /(?:https?:\/\/|www\.)[^\s<>"\]]+|(?:doi\s*:\s*)?10\.\d{4,9}\/[^\s<>"\]]+/gi;
const authorYear = /\([A-ZÀ-ÖØ-Þ][^()\n]{0,100}?,\s*(?:19|20)\d{2}[a-z]?(?:[,;][^()\n]{1,100})?\)/g;
const footnote = /\[(?:\^?\d+(?:\s*[,–-]\s*\d+)*)\]|【[^】\n]*†[^】\n]*】/g;

/** Accept plain speech, or a complete pasted model response with a trailing source block. */
export function splitSpeech(raw: string, existing?: string): Speech {
  const text = raw.replace(/\r\n?/g, "\n").trim()
    .replace(/^```[^\n]*\n|(?:\n)?```$/g, "").trim()
    .replace(speechLabel, "");
  const boundary = marker.exec(text) ?? heading.exec(text);
  const list = !boundary && footnoteList.exec(text);
  let content = boundary ? text.slice(0, boundary.index).trim() : text;
  const notes: string[] = [];
  const add = (value: string) => {
    if (value.trim()) notes.push(value.trim());
  };
  if (boundary) {
    add(text.slice(boundary.index + boundary[0].length).replace(/^[ \t:*_]+/, ""));
    content = content.replace(/(?:^|\n)[ \t#*_–—-]+$/, "").trim()
      .replace(/(?:^|\n)[ \t]*---+$/, "").trim();
  } else if (list) {
    add(text.slice(list.index));
    content = text.slice(0, list.index).trim();
  }
  if (typeof existing === "string") add(existing);

  // Keep the visible prose of links and move explicit citation syntax out of the voice track.
  // Ordinary years, percentages, legal provisions and substantive parentheses stay intact.
  const previous = content;
  content = content
    .replace(/\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)/gi, (_, label: string, link: string) => {
      add(link);
      return /^(?:\d+|sumber|referensi|source|link|https?:\/\/.*)$/i.test(label) ? "" : label;
    })
    .replace(authorYear, (match) => { add(match); return ""; })
    .replace(url, (match) => {
      const address = match.replace(/[.,!?;:)\u201d]+$/, "");
      add(address);
      return match.slice(address.length);
    })
    .replace(footnote, (match) => {
      if (match.startsWith("【")) add(match);
      return "";
    });
  if (content !== previous) {
    content = content.replace(/\([ \t]*\)/g, "")
      .replace(/([.!?])[ \t]+\./g, "$1")
      .replace(/[ \t]+([.,!?;:])/g, "$1")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/^[ \t]*[.,;:]+[ \t]*$/gm, "")
      .trim();
  }
  const references = [...new Set(notes)].join("\n");
  return { content, references: references || undefined };
}

/** Non-destructive view of legacy speeches that still have a bibliography in their content. */
export function speechOf(turn: Speech): Speech {
  return splitSpeech(turn.content, turn.references);
}

/** A stream may stop halfway through the marker. Don't flash a partial marker in the speech. */
export function previewSpeech(raw: string): string {
  return splitSpeech(raw.replace(/\[{1,2}[\w \t]*\]?$/, "")).content;
}

// Structural check only. Source quality and the inference remain for the judges.
export function evidenceError(speech: Speech) {
  const notes = speech.references?.trim();
  if (!notes || /^(?:-|n\/?a|none|tidak ada|tanpa sumber|tidak tersedia|nihil)[.! ]*$/i.test(notes))
    return "Catatan bukti belum ada. Minta AI menyertakan temuan dan sumber atau dasar penalaran setelah [[REFERENSI]] / [[REFERENCES]].";
  return "";
}
