import { describe, expect, it } from 'vitest'
import {
  clampPanelWidth,
  conversationMarkdown,
  panelWidthLimit,
} from './MathPanel'
import { closeOpenBlocks, convertLatexDelimiters, promptBlock } from '../lib/latexText'

describe('promptBlock', () => {
  it('escapes the glyph so Markdown does not read a block quote', () => {
    expect(promptBlock('# heading')).toBe('\\> # heading')
  })

  it('keeps an empty line as a bare glyph', () => {
    expect(promptBlock('a\n\nb')).toBe('\\> a\n\\>\n\\> b')
  })
})

describe('conversationMarkdown', () => {
  it('puts prompts in quotes and replies as written', () => {
    const md = conversationMarkdown([
      { role: 'user', text: 'q', at: 0 },
      { role: 'assistant', text: '**a**', at: 1 },
    ])
    expect(md).toBe('\\> q\n\n**a**')
  })
})

describe('convertLatexDelimiters', () => {
  it('rewrites inline TeX delimiters', () => {
    expect(convertLatexDelimiters('see \\(x^2\\) here')).toBe('see $x^2$ here')
  })

  it('gives a line-start display formula its own lines', () => {
    expect(convertLatexDelimiters('\\[a+b\\]')).toBe('$$\na+b\n$$')
  })

  it('keeps a mid-line display formula inline', () => {
    expect(convertLatexDelimiters('so \\[a+b\\] end')).toBe('so $$a+b$$ end')
  })

  it('separates a formula from an adjacent dollar', () => {
    expect(convertLatexDelimiters('$a$ \\(b\\)')).toBe('$a$ $b$')
  })

  it('leaves code spans and fences untouched', () => {
    expect(convertLatexDelimiters('`\\(x\\)`')).toBe('`\\(x\\)`')
    expect(convertLatexDelimiters('```\n\\(x\\)\n```')).toBe('```\n\\(x\\)\n```')
  })

  it('leaves an unterminated delimiter as text', () => {
    expect(convertLatexDelimiters('a \\(b')).toBe('a \\(b')
  })
})

describe('closeOpenBlocks', () => {
  it('closes an odd fence', () => {
    expect(closeOpenBlocks('text\n```js\nx')).toBe('text\n```js\nx\n```')
  })

  it('closes an odd display block', () => {
    expect(closeOpenBlocks('a\n$$\nx')).toBe('a\n$$\nx\n$$')
  })

  it('leaves a balanced document alone', () => {
    const doc = '```\nx\n```\n$$a$$'
    expect(closeOpenBlocks(doc)).toBe(doc)
  })

  it('counts dollars in prose only, not inside code', () => {
    expect(closeOpenBlocks('```\n$$\n```')).toBe('```\n$$\n```')
  })
})

describe('panel width', () => {
  it('never squeezes the terminal below its minimum', () => {
    expect(panelWidthLimit(1000)).toBe(680)
    expect(panelWidthLimit(700)).toBe(380)
    expect(panelWidthLimit(400)).toBe(320)
  })

  it('clamps a dragged width to the limits', () => {
    expect(clampPanelWidth(100, 1200)).toBe(320)
    expect(clampPanelWidth(9999, 1200)).toBe(720)
    expect(clampPanelWidth(500.4, 1200)).toBe(500)
  })
})
