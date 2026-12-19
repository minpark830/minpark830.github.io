import {test,expect} from '@playwright/test';

test('gallery and role shortcuts open the six experiments',async({page})=>{
  await page.goto('/#projects');
  await page.getByRole('link',{name:'Engineering lab',exact:false}).click();
  await expect(page.locator('.catalog a')).toHaveCount(6);
  for(const [role,id] of [['quant','risk'],['fpga','decode'],['ml-research','drift'],['ml-engineering','service']] as const){
    await page.goto('/?for='+role+'#projects');
    const project=page.locator('#project-'+id);
    await expect(project).toBeVisible();
    await expect(project.locator('a')).toHaveAttribute('href','/lab/'+id+'/');
    await expect(page.locator('#project-desk-dozer')).toBeHidden();
  }
  await page.goto('/?for=all#projects');
  const images=page.locator('img[src*="/assets/figures/"],img[src*="/assets/lab/"]');
  await expect(images).toHaveCount(11);
  await images.evaluateAll(async list=>Promise.all(list.map(async el=>{
    const img=el as HTMLImageElement;
    img.loading='eager';
    await img.decode();
  })));
});

for(const [id,initial,second] of [
  ['line','16/16','0/16'],['decode','11','9'],['tracking','2.55 cm','1.80 cm'],
  ['drift','80.8%','75.4%'],['service','12','6'],['risk','250','252']
] as const) {
  test(id+' updates the plot, measures, sample and reset',async({page})=>{
    await page.goto('/lab/'+id+'/');
    const metric=page.locator('#metric0');
    await expect(metric).toHaveText(initial);
    const path=page.locator('#line0');
    const before=await path.getAttribute('d');
    await page.locator('#options input').nth(1).check();
    await expect(metric).toHaveText(second);
    await expect(path).not.toHaveAttribute('d',before!);
    const range=page.locator('#scrub');
    await range.press('Home');
    await expect(range).toHaveValue('0');
    await range.press('ArrowRight');
    await expect(range).toHaveValue('1');
    const plot=page.locator('#plot');
    const box=await plot.boundingBox();
    const max=Number(await range.getAttribute('max'));
    await plot.click({position:{x:box!.width*.8,y:30}});
    // Browser coordinates can round by a CSS pixel. Some phone plots have
    // more than one sample per pixel, so test the projected position.
    const sample=Number(await range.inputValue());
    expect(Math.abs(sample-.8*max)).toBeLessThanOrEqual(.5+1.5*max/box!.width);
    await range.press('End');
    await expect(range).toHaveValue(String(max));
    await page.locator('.series button').first().click();
    await expect(path).toBeHidden();
    await page.locator('#replay').click();
    await expect(page.locator('#replay')).toHaveText('Pause');
    await expect(range).not.toHaveValue('0');
    await page.locator('#reset-trace').click();
    await expect(metric).toHaveText(initial);
    await expect(path).toHaveAttribute('d',before!);
    await expect(page.locator('#replay')).toHaveText('Play trace');
    await page.locator('.challenge summary').click();
    await expect(page.locator('.challenge p')).toBeVisible();
    if(id==='drift') await expect(page.locator('#recall3')).toHaveText('0.83%');
    if(id==='service') await expect(page.locator('#detail')).toContainText('HTTP 200');
  });
}
