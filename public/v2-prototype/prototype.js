// Three layouts for the same synthetic research handoff. Form data lives in this tab.
'use strict';

const editions = [
  {
    id: 'paired-walk', title: 'Comparing two campus walking routes',
    topic: 'Campus field study', authors: 'Maya Sen and Leo Raman',
    number: 2, date: '18 Dec 2026', project: 'The shaded walk',
    question: 'Does the shade effect hold when both routes are measured at the same time?',
    summary: 'The shaded route averaged 1.2 °C cooler in six paired walks. Both observers started at 2 p.m. The sample covers one clear day.',
    method: 'Two observers used matched, shielded thermometers and walked the routes in parallel. They took one reading per stop at six marked locations.',
    limitation: 'The readings came from one day. Wind and cloud cover could change the difference.',
    nextCheck: 'Repeat the paired walks on a cloudy day at the same hour and note wind at each stop.',
    columns: ['Conditions', 'Shaded route', 'Exposed route'],
    rows: [['Earlier walk', '31.1 °C', '34.1 °C'], ['Timed together', '32.0 °C', '33.2 °C']],
    caption: 'Mean route readings across synthetic observations',
    earlier: {
      title: 'An afternoon walk in the shade', date: '4 Dec 2026',
      summary: 'The first walk showed a 3.0 °C gap. The two routes were measured an hour apart, making time of day a plausible explanation.'
    },
    change: 'The team measured both routes at the same time. The gap fell from 3.0 °C to 1.2 °C.'
  },
  {
    id: 'library-light', title: 'Daylight at the library desks',
    topic: 'Study spaces', authors: 'Asha Iyer',
    number: 1, date: '16 Dec 2026', project: 'Library daylight',
    question: 'How much light reaches the inner library desks on cloudy mornings?',
    summary: 'Window desks were brighter than interior desks during a clear morning. Three readings were taken at each position.',
    method: 'A light meter was placed flat in the same spot on each desk and left for one minute before each reading.',
    limitation: 'The team has measurements from only one floor and one morning.',
    nextCheck: 'Repeat the three readings at both desks on a cloudy morning, using the same meter.',
    columns: ['Location', 'Mean reading'],
    rows: [['By the window', '540 lx'], ['Interior desk', '260 lx']],
    caption: 'Synthetic light readings at 10 a.m.'
  },
  {
    id: 'refill-stations', title: 'Waiting at the refill stations',
    topic: 'Campus facilities', authors: 'Nikhil Roy and Esha Das',
    number: 1, date: '12 Dec 2026', project: 'Refill stations',
    question: 'Is the refill queue longer after the afternoon lecture than before it?',
    summary: 'The median queue was three people after the lecture and one before across two sessions.',
    method: 'Two observers counted the queue at the same station every five minutes.',
    limitation: 'Both sessions were measured on the same weekday.',
    nextCheck: 'Use the same five-minute intervals on a second weekday and compare the queue counts.',
    columns: ['Time', 'Median queue'],
    rows: [['Before lecture', '1 person'], ['After lecture', '3 people']],
    caption: 'Synthetic queue counts at the main refill station'
  }
];

const layouts = { a: 'Question list', b: 'Release margin', c: 'Edition history' };
const main = document.getElementById('main');
const compare = document.getElementById('compare');
const drafts = new Map();
const responses = new Map();
let search = '';

function el(tag, attributes, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes ?? {})) {
    if (value != null) node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child != null) node.append(child);
  }
  return node;
}

const para = (text, className) => el('p', { class: className }, text);
const meta = text => para(text, 'meta');
const heading = (level, text) => el('h' + level, {}, text);
const url = (view, id = '', layout = variant()) => '#' + layout + '/' + view + (id ? '/' + id : '');
const link = (text, href, className) => el('a', { href, class: className }, text);

function route() {
  const parts = location.hash.slice(1).split('/');
  const layout = Object.hasOwn(layouts, parts[0]) ? parts.shift()
    : new URLSearchParams(location.search).get('variant');
  const [view, id] = parts;
  return { layout: Object.hasOwn(layouts, layout) ? layout : 'b', view: view || 'discover', id };
}

function variant() {
  return route().layout;
}

function citation(edition) {
  return edition.authors + ' · Edition ' + edition.number + ' · ' + edition.date;
}

function catalogItem(edition, layout) {
  const question = layout === 'a';
  const article = el('article', { class: 'catalog-item' },
    el('h2', {}, link(question ? edition.question : edition.title, url('release', edition.id))),
    para(question ? edition.title : edition.question, 'row-context'),
    meta(citation(edition)));
  if (layout === 'c') article.prepend(meta(edition.project));
  if (layout === 'b') article.classList.add('release-index-item');
  return article;
}

function discover(layout) {
  const title = layout === 'a' ? 'Open questions' : 'Discover';
  const input = el('input', {
    id: 'find-question', type: 'search', value: search,
    placeholder: 'Search questions, releases or authors'
  });
  const form = el('form', { class: 'search', role: 'search' },
    el('label', { for: 'find-question' }, 'Find a study'),
    el('div', { class: 'search-row' }, input, el('button', { type: 'submit', class: 'button secondary' }, 'Search')));
  const summary = el('p', { class: 'meta count', role: 'status' });
  const items = el('div', { class: 'catalog ' + layout });
  function filter() {
    search = input.value;
    const term = search.trim().toLowerCase();
    const matches = editions.filter(edition =>
      [edition.title, edition.question, edition.authors, edition.topic, edition.nextCheck]
        .join(' ').toLowerCase().includes(term));
    summary.textContent = matches.length + (matches.length === 1 ? ' study' : ' studies');
    items.replaceChildren(...matches.map(edition => catalogItem(edition, layout)));
    if (!matches.length) items.append(para('No studies matched your search. Try a different term.', 'empty'));
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    filter();
  });
  input.addEventListener('input', filter);
  filter();
  return [
    el('div', { class: 'intro' }, meta('Campus library'), heading(1, title),
      para('Find a published study with a question you can investigate.')),
    form, summary, items
  ];
}

function evidence(edition) {
  const rows = edition.rows.map(([label, ...values]) =>
    el('tr', {}, el('th', { scope: 'row' }, label), values.map(value => el('td', {}, value))));
  const columns = edition.columns.map(column => el('th', { scope: 'col' }, column));
  const table = el('table', {}, el('thead', {}, el('tr', {}, columns)), el('tbody', {}, rows));
  return el('section', { class: 'evidence' }, heading(2, 'Evidence'), para(edition.method),
    table, meta(edition.caption), heading(3, 'Limitations'), para(edition.limitation));
}

function nextSteps(edition) {
  const submitted = responses.has(edition.id);
  return el('section', { class: 'next' },
    heading(2, 'What to check next'), para(edition.nextCheck),
    el('div', { class: 'choices' },
      el('div', {}, link(drafts.has(edition.id) ? 'Open private draft' : 'Start a follow-up',
        url('follow-up', edition.id), 'button primary'), meta('Create a private project for your own study.')),
      el('div', {}, link(submitted ? 'View contribution receipt' : 'Contribute privately',
        url('contribute', edition.id), 'button secondary'), meta('Send an observation to the original project owner.'))));
}

function releaseHeader(edition) {
  return el('header', { class: 'intro release-title' }, meta(edition.topic),
    heading(1, edition.title), meta(citation(edition)), para(edition.summary, 'lead'));
}

function history(edition, currentBody) {
  const current = el('details', { class: 'edition', open: '' },
    el('summary', {}, el('span', {}, 'Edition ' + edition.number),
      el('span', {}, edition.title), meta(edition.date)),
    el('div', { class: 'edition-body' }, edition.change ? para(edition.change) : null, currentBody));
  const earlier = edition.earlier && el('details', { class: 'edition' },
    el('summary', {}, el('span', {}, 'Edition 1'), el('span', {}, edition.earlier.title), meta(edition.earlier.date)),
    el('div', { class: 'edition-body' }, para(edition.earlier.summary), meta(edition.authors)));
  return el('section', { class: 'history' }, heading(2, 'Edition history'), current, earlier);
}

function release(edition, layout) {
  const back = link('← Back to discover', url('discover'), 'back');
  const title = releaseHeader(edition);
  if (layout === 'a') {
    return [back, title, el('div', { class: 'reading' }, nextSteps(edition), evidence(edition))];
  }
  if (layout === 'b') {
    return [back, title, el('div', { class: 'reading with-margin' },
      el('aside', {}, nextSteps(edition),
        el('div', { class: 'source-margin' }, heading(3, 'Source edition'), para(edition.title), meta(citation(edition)))),
      evidence(edition))];
  }
  const current = el('div', { class: 'reading' }, nextSteps(edition), evidence(edition));
  return [back, title, history(edition, current)];
}

function field(label, id, control) {
  return el('div', { class: 'field' }, el('label', { for: id }, label), control);
}

function source(edition) {
  return el('section', { class: 'source' }, heading(2, 'Builds on'),
    link(edition.title, url('release', edition.id)), meta(citation(edition)));
}

function actionHeading(edition, title, description) {
  return [link('← Back to release', url('release', edition.id), 'back'),
    el('div', { class: 'intro' }, heading(1, title), para(description))];
}

function followUp(edition) {
  const draft = drafts.get(edition.id);
  if (draft) {
    return [
      ...actionHeading(edition, draft.title, 'Private project preview · Visible to you in this demo tab'),
      source(edition),
      el('section', { class: 'draft-body' }, heading(2, 'Research question'), para(draft.question)),
      el('button', { class: 'button secondary', id: 'edit-draft' }, 'Edit draft')
    ];
  }
  const form = el('form', { class: 'action-form', id: 'follow-up-form' },
    source(edition),
    field('Project title', 'draft-title', el('input', {
      id: 'draft-title', name: 'title', value: 'Follow-up on ' + edition.project, required: '', maxlength: 120
    })),
    field('Research question', 'draft-question', el('textarea', {
      id: 'draft-question', name: 'question', rows: 4, required: '', maxlength: 800
    }, edition.nextCheck)),
    el('button', { type: 'submit', class: 'button primary' }, 'Create private draft'));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const values = new FormData(form);
    const title = values.get('title').trim();
    const question = values.get('question').trim();
    if (!title || !question) {
      const invalid = form.elements.namedItem(!title ? 'title' : 'question');
      invalid.setCustomValidity('Enter text to continue.');
      invalid.reportValidity();
      return;
    }
    drafts.set(edition.id, { title, question });
    render(true);
  });
  form.addEventListener('input', event => event.target.setCustomValidity(''));
  return [
    ...actionHeading(edition, 'Start a follow-up',
      'Your project starts private. The source edition stays linked when you add your own notes and evidence.'),
    form
  ];
}

function contribution(edition) {
  const sent = responses.has(edition.id);
  const title = sent ? 'Contribution preview' : 'Contribute privately';
  const description = sent
    ? 'In Findingfold, a contribution is shared with the original project owner. This prototype recorded a preview in this tab.'
    : 'Share an observation or source with the original project owner. The response stays out of the published release.';
  if (sent) {
    return [...actionHeading(edition, title, description), source(edition),
      el('section', { class: 'draft-body' }, heading(2, 'Your observation'), para(responses.get(edition.id)))];
  }
  const form = el('form', { class: 'action-form' }, source(edition),
    field('Observation or source', 'observation', el('textarea', {
      id: 'observation', name: 'observation', rows: 5, required: '', maxlength: 1200
    })),
    el('button', { type: 'submit', class: 'button primary' }, 'Preview private contribution'));
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.elements.observation.value.trim()) {
      form.elements.observation.setCustomValidity('Enter an observation to continue.');
      form.elements.observation.reportValidity();
      return;
    }
    responses.set(edition.id, form.elements.observation.value.trim());
    render(true);
  });
  form.addEventListener('input', event => event.target.setCustomValidity(''));
  return [...actionHeading(edition, title, description), form];
}

function render(moveFocus = false) {
  const { layout, view, id } = route();
  const edition = editions.find(item => item.id === id);
  const views = { release, 'follow-up': followUp, contribute: contribution };
  const screen = edition && Object.hasOwn(views, view) ? views[view](edition, layout) : discover(layout);
  compare.replaceChildren(...Object.entries(layouts).map(([key, label]) =>
    el('a', { href: url(view, id, key), 'aria-current': key === layout ? 'page' : null, 'data-variant': key }, label)));
  document.getElementById('brand').href = url('discover');
  main.replaceChildren(...screen);
  const edit = document.getElementById('edit-draft');
  if (edit) edit.addEventListener('click', () => {
    const draft = drafts.get(id);
    drafts.delete(id);
    render();
    const title = document.getElementById('draft-title');
    title.value = draft.title;
    document.getElementById('draft-question').value = draft.question;
    title.focus();
  });
  const title = main.querySelector('h1');
  document.title = title.textContent + ' · Findingfold V2 prototype';
  if (moveFocus) {
    title.tabIndex = -1;
    title.focus();
    window.scrollTo(0, 0);
  }
}

window.addEventListener('hashchange', () => render(true));
document.querySelector('.skip').addEventListener('click', event => {
  event.preventDefault();
  const title = main.querySelector('h1');
  title.tabIndex = -1;
  title.focus();
});
render();
