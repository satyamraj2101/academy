import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import { splitChapters, readingMinutes, countWords, remarkReader, termPairs } from '../lib/reader';

describe('splitChapters', () => {
  it('cuts at level 1 and 2 headings and keeps text before the first heading as a lead-in', () => {
    const c = splitChapters('Welcome to the lesson.\n\n## One\n\nBody one.\n\n### Sub\n\nStill one.\n\n## Two\n\nBody two.');
    expect(c.map(x => x.title)).toEqual([null, 'One', 'Two']);
    expect(c[0].body).toBe('Welcome to the lesson.');
    expect(c[1].body).toContain('### Sub');
    expect(c[1].body).toContain('Still one.');
    expect(c[2].body).toBe('Body two.');
  });
  it('does not treat a heading inside a code fence as a chapter', () => {
    const c = splitChapters('## Real\n\n```md\n## not a chapter\n```\n\nAfter.');
    expect(c).toHaveLength(1);
    expect(c[0].body).toContain('## not a chapter');
  });
  it('drops empty leading text and strips emphasis from titles', () => {
    expect(splitChapters('\n\n## **Bold** title\n\nText')[0].title).toBe('Bold title');
  });
  it('returns one untitled chapter for text with no headings', () => {
    const c = splitChapters('Just a paragraph.');
    expect(c).toHaveLength(1);
    expect(c[0].title).toBeNull();
  });
  it('keeps a heading with no body as its own chapter and returns nothing for empty text', () => {
    expect(splitChapters('## Only a title')).toEqual([{ title: 'Only a title', body: '', words: 3 }]);
    expect(splitChapters('   ')).toEqual([]);
  });
  it('handles Windows line endings', () => {
    expect(splitChapters('## A\r\nText\r\n## B\r\nMore').map(c => c.title)).toEqual(['A', 'B']);
  });
});

describe('reading time', () => {
  it('counts words and rounds to whole minutes, with no estimate for a few lines', () => {
    expect(countWords('one two  three\nfour')).toBe(4);
    expect(readingMinutes(10)).toBe(0);
    expect(readingMinutes(60)).toBe(1);
    expect(readingMinutes(1000)).toBe(5);
  });
});

const render = (md: string) => renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkReader] }, md));

describe('remarkReader', () => {
  it('turns a quote into a callout with a default label', () => {
    const html = render('> A contract nobody tracks renews itself.');
    expect(html).toContain('data-callout="idea"');
    expect(html).toContain('data-label="Remember"');
  });
  it('reads a leading label, uses it, and removes it from the text', () => {
    const html = render('> **Tip:** Put the date in your calendar.');
    expect(html).toContain('data-callout="tip"');
    expect(html).toContain('data-label="Tip"');
    expect(html).toContain('Put the date in your calendar.');
    expect(html).not.toContain('<strong>Tip');
    expect(render('> **Warning** - Auto renewals bite.')).toContain('data-callout="warning"');
  });
  it('turns bold terms with meanings into a definition list, one entry per term', () => {
    const html = render('**Obligation:** something a party promised to do. **Notice period:** the days before renewal in which you must act.');
    expect(html).toContain('<dl class="reader-defs">');
    expect(html.match(/<dt>/g)).toHaveLength(2);
    expect(html).toContain('<dt>Obligation</dt>');
    expect(html).toContain('<dd>something a party promised to do. </dd>');
  });
  it('leaves ordinary prose, mid-sentence bold, list items and labelled notes alone', () => {
    expect(render('A contract is a **journey** with stages.')).not.toContain('<dl');
    expect(render('- **Cost:** low')).not.toContain('<dl');
    expect(render('**Note:** read this.')).not.toContain('<dl');
    expect(render('**Obligation:**')).not.toContain('<dl');
    expect(render('**Why:** ' + 'long text. '.repeat(60))).not.toContain('<dl');
  });
  it('does not turn paragraphs inside a quote into definitions', () => {
    expect(render('> **Obligation:** something promised.')).not.toContain('<dl');
  });
});

describe('termPairs', () => {
  it('needs the paragraph to start with a term', () => {
    expect(termPairs([{ type: 'text', value: 'Intro ' }, { type: 'strong', children: [{ type: 'text', value: 'Term:' }] }, { type: 'text', value: ' meaning' }])).toBeNull();
  });
});
