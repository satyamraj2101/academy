import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import { remarkReader, cleanLessonText, splitChapters } from '../lib/reader';

const render = (md: string) => renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkReader] }, cleanLessonText(md)));

describe('GitHub-style callouts', () => {
  it.each([
    ['NOTE', 'Note', 'idea'], ['TIP', 'Tip', 'tip'], ['IMPORTANT', 'Important', 'important'], ['WARNING', 'Warning', 'warning'], ['CAUTION', 'Caution', 'warning'],
  ])('draws > [!%s] as a %s callout and removes the marker', (tag, label, kind) => {
    const html = render(`> [!${tag}]\n> Keep a signed copy.`);
    expect(html).toContain(`data-callout="${kind}"`);
    expect(html).toContain(`data-label="${label}"`);
    expect(html).toContain('Keep a signed copy.');
    expect(html).not.toContain('[!');
  });
  it('accepts the marker in lower case and keeps later lines of the quote', () => {
    const html = render('> [!tip]\n> First line.\n>\n> Second paragraph.');
    expect(html).toContain('data-label="Tip"');
    expect(html).toContain('Second paragraph.');
  });
  it('leaves an ordinary quote and an unknown marker as they were', () => {
    expect(render('> Just a quote')).toContain('data-label="Remember"');
    expect(render('> [!BANANA]\n> text')).toContain('[!BANANA]');
  });
});

describe('cleanLessonText', () => {
  it('gives stored text its real line breaks back (the "Documentation Standards" bug)', () => {
    const stored = 'Documentation\\n\\n> [!IMPORTANT]\\n> Name every file.';
    expect(cleanLessonText(stored)).toBe('Documentation\n\n> [!IMPORTANT]\n> Name every file.');
    expect(render(stored)).toContain('data-callout="important"');
    expect(splitChapters(cleanLessonText('## Intro\\n\\nText')).map(c => c.title)).toEqual(['Intro']);
  });
  it('does not touch a literal \\n in text that already has real line breaks, or inside a code block', () => {
    const real = 'Line one\nLine two uses \\n in code.\nLine three';
    expect(cleanLessonText(real)).toBe(real);
    const fenced = 'Before\n\n```js\nconst s = "a\\nb";\n```\n\nAfter';
    expect(cleanLessonText(fenced)).toBe(fenced);
  });
  it('turns <did-you-know> into a callout and drops other made-up tags and a lone template word', () => {
    expect(render('<did-you-know>Most contracts renew themselves.</did-you-know>')).toContain('data-label="Did you know?"');
    expect(cleanLessonText('Intro\n\ndid-you-know\n\nBody')).not.toContain('did-you-know');
    expect(cleanLessonText('<h3>Welcome</h3><p>Hi</p><p>did-you-know</p>')).toBe('<h3>Welcome</h3><p>Hi</p>');
    expect(cleanLessonText('A <fancy-box>kept text</fancy-box> here')).toBe('A kept text here');
  });
  it('can run twice with the same result', () => {
    const once = cleanLessonText('a\\n\\n<did-you-know>x</did-you-know>');
    expect(cleanLessonText(once)).toBe(once);
  });
});
