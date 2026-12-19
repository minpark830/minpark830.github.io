/** Search the full project collection. The default view is a curated subset.
 * Every project remains in the HTML so bookmarks and non-JS navigation work. */
export function mountRoleFilter(): void {
  const filter = document.querySelector<HTMLFieldSetElement>('#role-filter')!;
  const search = document.querySelector<HTMLInputElement>('#project-search')!;
  const note = document.getElementById('role-note')!;
  const browse = document.getElementById('browse-all')!;
  const empty = document.getElementById('no-results')!;
  const radios = [...filter.querySelectorAll<HTMLInputElement>('input')];
  const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[‐‑–-]/g, ' ');
  const names = new Map(radios.map((r) => [r.value, r.nextElementSibling!.textContent!]));
  const items = [...document.querySelectorAll<HTMLElement>('#proj-grid article')].map((el) => {
    const roles = el.dataset['roles']!.split(' ');
    let index: string | undefined;
    const content = () => index ??= normalize([el.textContent, ...roles, ...roles.map(r => names.get(r))].join(' '));
    return { el, roles, content };
  });

  function show(role: string, save = true): void {
    const query = search.value.trim();
    const words = normalize(query).split(/\s+/);
    if (!role && query) role = 'all';
    radios.forEach((r) => { r.checked = r.value === role; });
    let count = 0;
    for (const { el, roles, content } of items) {
      const match = role ? role === 'all' || roles.includes(role) : el.hasAttribute('data-pick');
      el.hidden = !match || (!!query && !words.every((word) => content().includes(word)));
      if (!el.hidden) count++;
    }
    browse.hidden = !!role;
    empty.hidden = count !== 0;
    const suffix = !role || role === 'all' ? '' : ` for ${names.get(role)?.toLowerCase()} roles`;
    note.textContent = `Showing ${count} ${count === 1 ? 'project' : 'projects'}${suffix}.`;
    if (!save) return;
    const url = new URL(location.href);
    if (role) url.searchParams.set('for', role);
    else url.searchParams.delete('for');
    if (query) url.searchParams.set('q', query);
    else url.searchParams.delete('q');
    if (url.hash.startsWith('#project-')) url.hash = 'projects';
    history.replaceState(history.state, '', url);
  }

  function restore(): void {
    const params = new URLSearchParams(location.search);
    const requested = params.get('for') ?? '';
    let role = names.has(requested) ? requested : '';
    search.value = (params.get('q') ?? '').slice(0, search.maxLength);
    const target = items.find(({ el }) => el.id === location.hash.slice(1));
    if (target) {
      search.value = '';
      if (role ? !target.roles.includes(role) : !target.el.hasAttribute('data-pick')) role = 'all';
    }
    show(role, false);
    if (target) target.el.scrollIntoView({ behavior: 'instant' });
  }

  filter.addEventListener('change', (e) => {
    if (!(e.target instanceof HTMLInputElement)) return;
    if (!e.target.value) search.value = '';
    show(e.target.value);
  });
  search.addEventListener('input', () => show(radios.find(r => r.checked)?.value ?? ''));
  empty.querySelector('button')!.addEventListener('click', () => {
    search.value = '';
    show('all');
    search.focus();
  });
  browse.addEventListener('click', () => {
    show('all');
    const next = items.find(({ el }) => !el.hasAttribute('data-pick'))?.el;
    next?.focus({ preventScroll: true });
    next?.scrollIntoView();
  });
  search.hidden = filter.hidden = false;
  restore();
  window.addEventListener('hashchange', restore);
}
