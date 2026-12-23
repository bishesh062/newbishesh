/** Renders site-page blocks as plain text elements (never as HTML). */
export function PageBlocks({ blocks }) {
  return blocks.map((b, i) => {
    if (b.type === 'heading') return <h2 key={i}>{b.text}</h2>;
    if (b.type === 'list') return <ul key={i}>{b.items.map((item, j) => <li key={j}>{item}</li>)}</ul>;
    return <p key={i}>{b.text}</p>;
  });
}
