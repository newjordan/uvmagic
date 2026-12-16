const paths = {
  cube: 'M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5m-9 5v10',
  split: 'M3 5q0-1 1-1h16q1 0 1 1v14q0 1-1 1H4q-1 0-1-1z M12 2v20M6 8v8m3-8v8',
  plus: 'M5 12h14M12 5v14', minus: 'M5 12h14',
  reset: 'M3 10a9 9 0 1 1 2 8M3 4v6h6',
  play: 'M7 4v16l13-8Z', pause: 'M6 5h4v14H6Zm8 0h4v14h-4Z',
  body: 'M9 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0ZM5 11l4-1h6l4 1m-7 3v2M7 21l5-5 5 5M12 10v4',
  head: 'M5 12V9a7 7 0 0 1 14 0v3l-1 4-4 5h-4l-4-5z M9 12v1m6-1v1',
  hand: 'M6 14V6a1.7 1.7 0 0 1 3.4 0v5-7a1.7 1.7 0 0 1 3.4 0v7-6a1.7 1.7 0 0 1 3.4 0v7-4a1.7 1.7 0 0 1 3.4 0v7c0 8-10 9-13 4l-4-6q0-3 3.4 1Z',
  focus: 'M9 3H5q-2 0-2 2v4m12-6h4q2 0 2 2v4M3 15v4q0 2 2 2h4m6 0h4q2 0 2-2v-4M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0Z',
  help: 'M3 5q4-2 9 0 5-2 9 0v15q-4-2-9 0-5-2-9 0ZM12 5v15',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  down: 'M6 9l6 6 6-6', info: 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0ZM12 11v5m0-9v.4',
  expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  wire: 'M3 3h18v18H3zM12 3v18M3 12h18M3 3l18 18M12 3l9 9M3 12l9 9',
  move: 'M2 12h20M12 2v20M5 9l-3 3 3 3m14-6 3 3-3 3M9 5l3-3 3 3M9 19l3 3 3-3',
  mouse: 'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0zM12 6v4',
  arrows: 'M9 7l-5 5 5 5m6 0 5-5-5-5', close: 'M5 5l14 14M5 19 19 5',
};
export function icon(name) {
  const fill = ['play', 'pause'].includes(name) ? 'currentColor' : 'none';
  return `<svg viewBox="0 0 24 24" aria-hidden="true" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" stroke="currentColor" fill="${fill}"><path d="${paths[name]}"/></svg>`;
}
