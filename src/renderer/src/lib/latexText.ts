/**
 * LaTeX made readable by remark-math / KaTeX.
 *
 * The panel renders whatever the model wrote, and models write TeX three ways:
 * the dollar delimiters remark-math understands, TeX's own `\(…\)` / `\[…\]`,
 * and — in Antigravity's case — often Markdown emphasis around maths. This
 * module normalises the first two without touching code, where a backslash is a
 * literal character the user meant to see.
 *
 * A reply is rendered while it is still arriving, so the text routinely ends in
 * the middle of a fence or a `$$` block. `closeOpenBlocks` bounds the damage to
 * the part that is genuinely unfinished.
 */

/** Code spans and fenced blocks, where a backslash is a literal character. */
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g

/** `remark-math` reads `$…$` and `$$…$$` and nothing else. */
function rewriteTexDelimiters(text: string): string {
  let out = ''
  let i = 0

  const atLineStart = (): boolean => /(?:^|\n)[ \t]*$/.test(out)

  while (i < text.length) {
    const inline = text.startsWith('\\(', i)
    const display = text.startsWith('\\[', i)
    const close = inline ? '\\)' : '\\]'
    const end = inline || display ? text.indexOf(close, i + 2) : -1
    const body = end === -1 ? '' : text.slice(i + 2, end).trim()

    if (body) {
      // A formula butted against the previous one would close its neighbour's
      // opening `$` together with its own.
      if (out.endsWith('$')) out += ' '
      if (display) {
        out += atLineStart() ? `$$\n${body}\n$$` : `$$${body}$$`
      } else {
        out += `$${body}$`
      }
      i = end + 2
      if (text[i] === '$') out += ' '
      continue
    }

    out += text[i]
    i++
  }

  return out
}

/** The whole document, with TeX delimiters rewritten outside code. */
export function convertLatexDelimiters(markdown: string): string {
  return markdown
    .split(CODE)
    .map((part, index) => (index % 2 === 1 ? part : rewriteTexDelimiters(part)))
    .join('')
}

/**
 * Closes an unterminated fence or `$$` block.
 *
 * An odd ``` turns the remainder into one code block and an odd `$$` turns it
 * into one broken formula, so the panel shows raw Markdown — which is what "it
 * has content but typesets nothing" looks like. Closing them bounds the damage.
 */
export function closeOpenBlocks(markdown: string): string {
  let out = markdown

  if ((out.match(/^```/gm) ?? []).length % 2 === 1) out += '\n```'

  // Only prose counts: dollars inside a code block are literal characters.
  const prose = out.replace(/^```[\s\S]*?^```/gm, '')
  if ((prose.match(/\$\$/g) ?? []).length % 2 === 1) out += '\n$$'

  return out
}

/**
 * The user's prompt as a quoted block, the way a transcript shows it.
 * Escaped so Markdown cannot read a leading `#` or `>` as structure.
 */
export function promptBlock(text: string): string {
  return text
    .split('\n')
    .map((line) => (line ? `\\> ${line}` : '\\>'))
    .join('\n')
}
