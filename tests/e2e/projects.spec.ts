import { expect, test } from '@playwright/test';

const visibleCards = (page: import('@playwright/test').Page) => page.locator('#proj-grid > article:visible');

test('choosing a role filters the projects and updates the address', async ({ page }) => {
  await page.goto('/');
  const filter = page.getByRole('group', { name: 'Show projects for' });
  await expect(filter).toBeVisible();
  await expect(visibleCards(page)).toHaveCount(6);

  await filter.getByRole('radio', { name: /Controls/ }).check();
  await expect(page).toHaveURL(/\?for=controls$/);
  await expect(visibleCards(page)).toHaveCount(11);
  await expect(page.locator('#role-note')).toContainText('Showing 11 projects for controls roles.');
  await expect(page.locator('#browse-all')).toBeHidden();

  await filter.getByRole('radio', { name: /All roles/ }).check();
  await expect(page).toHaveURL(/\?for=all$/);
  await expect(visibleCards(page)).toHaveCount(38);
  await filter.getByRole('radio', { name: 'Featured' }).check();
  await expect(page).toHaveURL(/\/$/);
  await expect(visibleCards(page)).toHaveCount(6);
});

test('a link with ?for= opens the page already filtered', async ({ page }) => {
  await page.goto('/?for=electrical');
  await expect(page.getByRole('radio', { name: /Electrical/ })).toBeChecked();
  await expect(visibleCards(page)).toHaveCount(14);
  await expect(page.locator('#project-dac')).toBeVisible();
});

test('a video loads the YouTube player only when asked', async ({ page }) => {
  // Keep the test offline: answer the player request with an empty page.
  await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ body: '' }));
  await page.goto('/');
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.getByRole('link', { name: 'Play video: Crazyflie swarm controller demo' }).click();
  const player = page.locator('iframe[title="Crazyflie swarm controller demo"]');
  await expect(player).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/4RDGtc2B57w/);
});

test('the pump project opens a working replay on the portfolio', async ({ page }) => {
  await page.goto('/?for=software');
  await page.getByRole('link', { name: 'Replay pump cycles' }).click();
  await expect(page).toHaveURL(/\/pump-leakage\/$/);
  await expect(page.locator('#cycle')).toHaveValue('987');
  await expect(page.locator('#tree')).toContainText('No leakage');
  await expect(page.locator('#cnn')).toContainText('Weak leakage');
  await page.getByRole('button', { name: 'Reveal test label' }).click();
  await expect(page.locator('#truth')).toHaveText('Weak leakage');
  await page.getByRole('link', { name: 'Minwoo Park · Projects' }).click();
  await expect(page.locator('#project-pump-leakage')).toBeInViewport();
});

test('the pump replay paints first and says so if its cycles fail to load', async ({ page }) => {
  await page.route('**/data/pump-cycles.json', (route) => route.fulfill({ status: 503, body: '' }));
  await page.goto('/pump-leakage/');
  // the summary is on the page itself, so the startup plot and test results still show
  await expect(page.locator('#startup-healthy')).not.toBeEmpty();
  await expect(page.locator('#scores tr')).toHaveCount(6);
  await expect(page.locator('#matrix-summary')).toContainText('across 526 cycles');
  await expect(page.locator('#available')).toHaveText('The test cycles did not load. Reload the page to try again.');
  await expect(page.locator('#cycle')).toBeDisabled();
});

test('Model Atlas opens all nine lessons and recalculates the GPT-2 example', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Explore Model Atlas' }).click();
  await expect(page).toHaveURL(/\/ml-field-guide\/$/);
  await expect(page.locator('#nav .chapter')).toHaveCount(9);
  for (const lesson of [
    'Linear regression', 'Logistic classification', 'Gradient descent', 'Generalization',
    'Neural networks', 'Backpropagation', 'Tokenization', 'Causal self-attention', 'Next-token prediction',
  ]) {
    if (lesson !== 'Linear regression') await page.locator('#next').click();
    await expect(page.locator('#title')).toHaveText(lesson);
    await expect(page.locator('#arithmetic li').first()).toBeVisible();
    await expect(page.locator('#derivation math').first()).toBeVisible();
  }
  const startingProbability = await page.locator('#metric').innerText();
  await page.getByRole('slider', { name: 'Temperature' }).press('End');
  await expect(page.locator('#metric')).not.toHaveText(startingProbability);
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.locator('#metric')).toHaveText(startingProbability);
});

test('hardware and machine learning links open the relevant evidence', async ({ page }) => {
  await page.goto('/?for=hardware#project-digital-design-lab');
  await expect(page.getByRole('radio', { name: /Hardware/ })).toBeChecked();
  await expect(page.locator('#project-pcb-design')).toBeVisible();
  await expect(page.locator('#project-digital-design-lab')).toBeVisible();
  await expect(page.locator('#project-pump-leakage')).toBeHidden();

  await page.goto('/?for=ml#projects');
  await expect(page.getByRole('radio', { name: /Machine learning/ })).toBeChecked();
  await expect(page.locator('#project-pump-leakage')).toBeVisible();
  await expect(page.locator('#project-model-atlas')).toBeVisible();
  await expect(page.locator('#project-demand-forecast')).toBeVisible();
  await expect(page.locator('#project-evidence-search')).toBeVisible();
  await expect(page.locator('#project-pcb-design')).toBeHidden();
});

test('without WebGL, the board falls back to still renders that switch with the keyboard', async ({ page }) => {
  // Refuse the mesh, as a browser without WebGL would never ask for it.
  await page.route('**/spectra.mesh*', (route) => route.abort());
  await page.goto('/');
  const viewer = page.getByRole('group', { name: 'PCB render view' });
  const assembled = viewer.getByRole('radio', { name: 'PCB' });
  const exploded = viewer.getByRole('radio', { name: 'Explode' });

  const closed=viewer.getByRole('radio',{name:'Case'});
  await expect(closed).toBeChecked();
  await expect(viewer.getByRole('img',{name:/silver enclosure/})).toBeVisible();
  await closed.press('ArrowRight');
  await expect(viewer.getByRole('img',{name:/Open case/})).toBeVisible();
  await viewer.getByRole('radio',{name:'Open'}).press('ArrowRight');
  await expect(assembled).toBeChecked();
  await expect(viewer.getByRole('img', { name: /Three-dimensional render/ })).toBeVisible();
  await assembled.focus();
  await assembled.press('ArrowRight');
  await expect(exploded).toBeChecked();
  const layers = viewer.getByRole('img', { name: /Exploded render/ });
  await expect(layers).toBeVisible();
  await expect.poll(() => layers.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  await viewer.getByRole('link', { name: /view PCB design/i }).click();
  await expect(page).toHaveURL(/\/hardware\/spectra\/$/);
});

test('with WebGL, the live board replaces the still and names its layers when exploded', async ({ page, isMobile }) => {
  await page.goto('/');
  const webgl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
  test.skip(!webgl, 'this browser has no WebGL 2');
  const viewer = page.getByRole('group', { name: 'PCB render view' });
  // A desktop responds to hover. A phone can begin by picking a view.
  await expect(viewer).not.toHaveAttribute('data-live', '');
  if (!isMobile) {
    await viewer.hover();
    await expect(viewer).toHaveAttribute('data-live', '');
  }

  const closed=viewer.getByRole('radio',{name:'Case'});
  await expect(closed).toBeChecked();
  await viewer.getByRole('radio',{name:'Open'}).check();
  await expect(viewer).toHaveAttribute('data-live','');
  await expect(viewer.getByRole('img',{name:/Open case/})).toBeHidden();
  await expect(page.locator('#phase')).toBeVisible();
  await viewer.getByRole('radio', { name: 'Explode' }).check();
  await expect(viewer).toHaveAttribute('data-live', '');
  await expect(viewer.getByRole('img', { name: /drawn live in 3D/ })).toBeVisible();
  await expect(viewer.getByRole('img', { name: /Exploded render/ })).toBeHidden();
  const groups = viewer.getByRole('group', { name: 'Isolate a layer or component group' });
  await expect(groups.getByRole('button')).toHaveCount(8);
  await expect(groups.getByRole('button',{name:/^L[1-4] · /})).toHaveCount(4);
  const layers=viewer.getByRole('slider',{name:'Layer spacing'});
  const lift=viewer.getByRole('slider',{name:'Component lift'});
  await layers.press('Home');
  await expect(lift).toHaveValue('100');
  await lift.press('Home');
  await layers.press('End');
  await expect(lift).toHaveValue('0');
  const ground=groups.getByRole('button',{name:'L2 · Ground'});
  await ground.click();
  await expect(ground).toHaveAttribute('aria-pressed','true');
  await expect(viewer).toHaveAttribute('data-focus','2');
  const pixels=groups.getByRole('button',{name:'128 LEDs'});
  await pixels.click();
  await expect(ground).toHaveAttribute('aria-pressed','false');
  await expect(viewer).toHaveAttribute('data-focus','5');
  await groups.getByRole('button',{name:'Full stack'}).click();
  await expect(viewer).toHaveAttribute('data-focus','-1');
  await viewer.getByRole('radio', { name: 'PCB' }).check();
  await expect(groups).toBeHidden();
  await expect(page.getByRole('slider',{name:'Wave frame'})).toBeVisible();
});

test('turning the dial sets the speed and pressing changes mode', async ({page,isMobile}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/#board');
  const dial=page.getByRole('button',{name:/Mode and speed dial/});
  const frame=page.locator('#phase');
  const viewer=page.locator('.board');
  await expect(dial).toBeEnabled();
  await dial.scrollIntoViewIfNeeded();
  const b=(await dial.boundingBox())!;
  const x=b.x+b.width/2, y=b.y+b.height/2, r=b.width*.36;
  // From twelve to three o'clock is six clicks. Include a first-touch
  // gesture before the phone has fetched the WebGL mesh.
  if (isMobile) {
    const cdp=await page.context().newCDPSession(page);
    const touch = (type:'touchStart'|'touchMove'|'touchEnd',x:number,y:number) =>
      cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
    await touch('touchStart',x,y-r);
    await touch('touchMove',x+r,y);
    await touch('touchEnd',x+r,y);
  } else {
    await page.mouse.move(x,y-r);
    await page.mouse.down();
    await page.mouse.move(x+r,y,{steps:5});
    await page.mouse.up();
  }
  const mode=page.getByRole('combobox',{name:'Display mode'});
  const speed=page.getByRole('combobox',{name:'Animation speed'});
  await expect(speed).toHaveValue('10'); // 1× + 6 × 0.25×
  await expect(mode).toHaveValue('Wave');
  await expect(viewer).toHaveAttribute('data-live','');
  await expect(page.locator('#play')).toHaveAccessibleName('Pause wave');
  await expect(frame).not.toHaveValue('26');
  await dial.press('ArrowLeft');
  await expect(speed).toHaveValue('9');
  if(isMobile) await dial.tap();
  else await dial.click();
  await expect(mode).toHaveValue('Ripple');
  await expect(speed).toHaveValue('9');
  await expect(page.locator('#play')).toHaveAccessibleName('Pause ripple');
  await speed.selectOption('0');
  await expect(page.locator('#play')).toHaveAccessibleName('Play ripple');
  for(const name of ['Comets','Rain','Aurora','Marquee','Wave']) {
    await dial.press('Enter');
    await expect(mode).toHaveValue(name);
    await expect(frame).toHaveValue('0');
  }
  await dial.press('ArrowDown');
  await expect(speed).toHaveValue('0');
  await dial.press('ArrowUp');
  await expect(speed).toHaveValue('1');
  await expect(frame).not.toHaveValue('0');
  await speed.selectOption('12');
  await dial.press('ArrowRight');
  await expect(speed).toHaveValue('12');
  await viewer.getByRole('radio',{name:'PCB'}).check();
  await expect(dial).toBeHidden();
});

test('the dial can animate the 2D case without WebGL and share a paused pattern',async ({page})=>{
  await page.route('**/spectra.mesh*',route=>route.abort());
  await page.goto('/#board');
  const dial=page.getByRole('button',{name:/Mode and speed dial/});
  await dial.press('Enter');
  const face=page.locator('canvas.case');
  await expect(face).toBeVisible();
  await page.locator('#speed').selectOption('0');
  const image=()=>face.evaluate((el:HTMLCanvasElement)=>el.toDataURL());
  const first=await image();
  await dial.press('Space');
  await expect(page.locator('#mode')).toHaveValue('Comets');
  expect((await image())!==first).toBe(true);
  await page.locator('#phase').press('End');
  const lit=await page.locator('#lit').textContent();
  await page.getByRole('link',{name:/view PCB design/i}).click();
  await expect(page.locator('#pattern')).toHaveText('Comets frame');
  await expect(page.locator('#frame')).toHaveValue('63');
  await expect(page.locator('#count')).toHaveText(lit!);
  await expect(page.locator('#speed')).toHaveValue('0');
});

test('the direct stack link opens an exploded board on the Spectra page', async ({page}) => {
  await page.goto('/hardware/spectra/#stack');
  const viewer=page.getByRole('group',{name:'PCB render view'});
  await expect(viewer.getByRole('radio',{name:'Explode'})).toBeChecked();
  await expect(viewer.getByRole('button',{name:'L3 · 5 V'})).toBeVisible();
  await expect(page.getByRole('link',{name:/Download case STEP/})).toHaveAttribute('href','/assets/hardware/spectra-enclosure.step');
  await expect(page.getByRole('link',{name:/Download design ZIP/})).toHaveAttribute('href','/assets/hardware/spectra-4layer.zip');
});

test('a project search works across all roles and survives a reload', async ({ page }) => {
  await page.goto('/#projects');
  const search = page.getByRole('searchbox');
  await search.fill('Transformer NumPy');
  await expect(visibleCards(page)).toHaveCount(1);
  await expect(page.locator('#project-scratch-transformer')).toBeVisible();
  await page.reload();
  await expect(search).toHaveValue('Transformer NumPy');
  await expect(visibleCards(page)).toHaveCount(1);
  await search.fill('no matching skill');
  await expect(visibleCards(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'clear filters' }).click();
  await expect(visibleCards(page)).toHaveCount(38);
  await expect(search).toBeFocused();
});

test('show all reveals the rest of the collection and bookmarks open hidden projects', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'View all 38 projects' }).click();
  await expect(visibleCards(page)).toHaveCount(38);
  await page.goto('/#project-ekf-slam');
  await expect(page.locator('#project-ekf-slam')).toBeInViewport();
  await expect(page.getByRole('radio', { name: /All roles/ })).toBeChecked();
});

test('the hero wave carries through to the matching pixel in the logic inspector', async ({ page }) => {
  await page.goto('/');
  const frame = page.locator('#phase');
  await expect(page.locator('#lit')).toHaveText('70');
  await page.getByRole('button', {name: 'Play wave'}).click();
  await expect(frame).not.toHaveValue('26');
  await page.getByRole('button', {name: 'Pause wave'}).click();
  await frame.press('End');
  const count = await page.locator('#lit').innerText();
  await page.getByRole('link', { name: /view PCB design/i }).click();
  await expect(page.locator('#frame')).toHaveValue('63');
  await expect(page.locator('#count')).toHaveText(count);
  await page.locator('#pixel').press('End');
  await expect(page.locator('#d')).toHaveText('D128');
  await expect(page.locator('#pin')).toHaveText('GP8');
  await expect(page.locator('#bits')).toHaveText('361–384');
  await expect(page.locator('#bytes')).toHaveText('1 · 2 · 24');
  await page.locator('#pixel').press('Home');
  await expect(page.locator('#pin')).toHaveText('GP15');
  await expect(page.locator('#bits')).toHaveText('1–24');
});
