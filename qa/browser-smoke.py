import re, subprocess, sys, os, json, time, selectors
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root=Path(__file__).resolve().parents[1]
shots=Path(sys.argv[1] if len(sys.argv)>1 else '/tmp/findingfold-browser-proof').resolve()
shots.mkdir(parents=True,exist_ok=True)
server=subprocess.Popen(['node','scripts/demo.mjs'],cwd=root,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,bufsize=1)
sel=selectors.DefaultSelector()
sel.register(server.stdout,selectors.EVENT_READ)
origin=None
deadline=time.monotonic()+15
lines=[]
output=''
try:
  url=None
  while time.monotonic()<deadline:
    if not sel.select(1): continue
    output+=os.read(server.stdout.fileno(),65536).decode('utf-8',errors='replace')
    lines=output.splitlines()
    matches=re.findall(r'Findingfold listening on (http://127\.0\.0\.1:\d+)',output)
    if matches and 'Findingfold sample workspace' in output:
      origin=matches[-1]
      break
    if server.poll() is not None:break
  assert origin,lines
  errors=[]
  bad_requests=[]
  with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),
      args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-zygote'])
    desktop=browser.new_context(viewport={'width':1440,'height':1000},reduced_motion='reduce')
    page=desktop.new_page()
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    page.goto(origin)
    expect(page.get_by_role('heading',level=1)).to_be_visible()
    expect(page).to_have_title(re.compile('Findingfold'))
    expect(page.locator('.brand')).to_contain_text('Findingfold')
    expect(page.get_by_text('Research others can pick up, check, and build on.',exact=True)).to_be_visible()
    expect(page.get_by_text('A protocol for checking shade',exact=True)).to_be_visible()
    page.screenshot(path=str(shots/'library.png'),animations='disabled',full_page=True)
    releases=page.request.get(origin+'/api/snapshots').json()['snapshots']
    release_id=releases[0]['id']
    page.goto(origin+'/#/release/'+release_id)
    expect(page.get_by_role('heading',level=1)).to_have_text('A protocol for checking shade')
    expect(page.get_by_text('Open interpretation',exact=True)).to_have_count(0)
    page.screenshot(path=str(shots/'release.png'),animations='disabled',full_page=True)
    page.goto(origin+'/#/signin')
    page.locator('input[type=email]').fill('maya@example.test')
    page.locator('input[type=password]').fill('example-only-3915')
    page.locator('form').get_by_role('button',name=re.compile('sign in',re.I)).click()
    expect(page.get_by_text('The shaded walk',exact=True)).to_be_visible()
    data=page.request.get(origin+'/api/projects').json()['projects']
    project_id=data[0]['id']
    page.goto(origin+'/#/projects/'+project_id+'/overview')
    expect(page.get_by_role('heading',level=1)).to_contain_text('The shaded walk')
    page.screenshot(path=str(shots/'workspace.png'),animations='disabled',full_page=True)
    for hashpart,needle in [('notebook','Walk protocol'),('evidence','Example evidence entry'),('discussion','What would disconfirm the shade effect?'),('tasks','Run a second observer through the protocol'),('people','Leo Raman'),('releases','A protocol for checking shade')]:
      page.goto(origin+'/#/projects/'+project_id+'/'+hashpart)
      expect(page.get_by_text(needle,exact=True).first).to_be_visible()
    project_path=origin+'/#/projects/'+project_id
    page.goto(project_path+'/notebook')
    page.get_by_role('link',name=re.compile('Walk protocol')).click()
    page.get_by_role('button',name='Revision history').click()
    expect(page.get_by_role('dialog')).to_contain_text('v2')
    page.keyboard.press('Escape')
    page.get_by_role('button',name='Edit document').click()
    page.get_by_label('Document text').fill('Synthetic acceptance check. A browser saved this revision.')
    page.get_by_label('Revision note (optional)').fill('Check browser editing.')
    page.get_by_role('checkbox',name=re.compile('Example evidence entry')).check()
    page.get_by_role('button',name='Save revision').click()
    expect(page.get_by_text('Synthetic acceptance check. A browser saved this revision.',exact=True)).to_be_visible()
    page.goto(project_path+'/releases')
    page.get_by_role('button',name='Publish release').click()
    modal=page.get_by_role('dialog')
    modal.get_by_label('Release title').fill('Browser QA edition')
    modal.get_by_label(re.compile('Earlier edition')).select_option(release_id)
    modal.get_by_label(re.compile('What changed and why')).fill('A browser QA follow-up retains the earlier edition.')
    modal.get_by_label(re.compile('What to check next',re.I)).fill('Repeat the experiment with a second observer.')
    modal.get_by_role('checkbox',name=re.compile('Walk protocol')).check()
    expect(modal.get_by_text('Sources still needed')).to_be_visible()
    modal.get_by_role('checkbox',name=re.compile('Example evidence entry')).check()
    modal.get_by_role('checkbox',name=re.compile('I have permission')).check()
    modal.get_by_role('button',name='Publish release').click()
    expect(page.get_by_role('heading',level=1)).to_have_text('Browser QA edition')
    expect(page.get_by_text('Repeat the experiment with a second observer.',exact=True)).to_be_visible()
    expect(page.get_by_text('Synthetic acceptance check. A browser saved this revision.',exact=True)).to_be_visible()
    expect(page.locator('a[href*="?source="]').filter(has_text='Example evidence entry').first).to_be_visible()
    browser_release=page.url
    with page.expect_download() as citation:
      page.get_by_role('button',name='Download citation (CSL JSON)').click()
    cited=json.loads(Path(citation.value.path()).read_text())[0]
    assert cited['title']=='Browser QA edition' and cited['URL']==browser_release and cited['type']=='report',cited
    assert cited['publisher']=='Findingfold' and cited['id'].startswith('findingfold-'),cited
    assert citation.value.suggested_filename.startswith('findingfold-citation-'),citation.value.suggested_filename
    expect(page.get_by_role('link',name='A protocol for checking shade')).to_be_visible()
    page.goto(origin+'/#/release/'+release_id)
    expect(page.get_by_role('link',name='Browser QA edition')).to_be_visible()
    page.goto(browser_release)
    newcomer=browser.new_context(viewport={'width':1024,'height':900},reduced_motion='reduce')
    reader=newcomer.new_page();reader.on('pageerror',lambda e:errors.append(str(e)))
    reader.goto(browser_release)
    reader.get_by_role('link',name='Sign in to contribute').click()
    reader.locator('input[type=email]').fill('sam@example.test')
    reader.locator('input[type=password]').fill('example-only-3915')
    reader.locator('form').get_by_role('button',name=re.compile('sign in',re.I)).click()
    expect(reader.get_by_role('heading',level=1)).to_have_text('Browser QA edition')
    reader.get_by_role('button',name='Contribute privately').click()
    dialog=reader.get_by_role('dialog')
    dialog.get_by_label('Observation or proposed check').fill('Compare the two walks at the same hour.')
    dialog.get_by_role('checkbox',name=re.compile('Share this with the project owner')).check()
    dialog.get_by_role('button',name='Send privately').click()
    expect(reader.get_by_text('Compare the two walks at the same hour.',exact=True)).to_be_visible()
    page.goto(project_path+'/releases')
    expect(page.get_by_role('link',name=re.compile('Releases',re.I)).first).to_be_visible()
    prop=page.locator('article').filter(has_text='Compare the two walks at the same hour.')
    expect(prop).to_be_visible()
    prop.get_by_role('button',name='Accept',exact=True).click()
    accept=page.get_by_role('dialog')
    accept.get_by_label('Reason for your decision').fill('This controls for time of day.')
    accept.get_by_role('button',name='Accept contribution').click()
    expect(page.get_by_text('This controls for time of day.',exact=True)).to_be_visible()
    reader.reload()
    expect(reader.get_by_text('This controls for time of day.',exact=True)).to_be_visible()
    page.screenshot(path=str(shots/'responses.png'),animations='disabled',full_page=True)
    release=page.locator('.release-row').filter(has_text='Browser QA edition')
    release.get_by_role('button',name='Withdraw',exact=True).click()
    page.get_by_role('dialog').get_by_role('button',name='Withdraw release').click()
    expect(page.get_by_text(re.compile('Withdrawn',re.I)).first).to_be_visible()
    reader.get_by_role('link',name='My contributions').click()
    expect(reader.get_by_role('heading',level=1)).to_have_text('My contributions')
    expect(reader.get_by_text('This controls for time of day.',exact=True)).to_be_visible()
    expect(reader.get_by_text('Browser QA edition',exact=True)).to_have_count(0)
    page.goto(project_path+'/overview')
    page.get_by_role('button',name='Archive project').click()
    page.get_by_role('dialog').get_by_role('button',name='Archive project').click()
    expect(page.get_by_text('Archived project.',exact=True)).to_be_visible()
    expect(page.get_by_role('button',name='New document')).to_have_count(0)
    mobile=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=1,reduced_motion='reduce')
    small=mobile.new_page();small.on('pageerror',lambda e:errors.append(str(e)))
    small.goto(origin)
    expect(small.get_by_role('heading',level=1)).to_be_visible()
    assert small.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    small.screenshot(path=str(shots/'mobile.png'),animations='disabled',full_page=True)
    for width in (320,390,768,1024,1440):
      page.set_viewport_size({'width':width,'height':900})
      assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),width
    assert not errors,errors
    browser.close()
  print('Browser PASS: public library and release, sign-in UI, six workspace tabs, browser edit/history/publish and private contribution decision, five viewport widths, no page or console errors.')
finally:
  server.terminate()
  try:server.wait(timeout=10)
  except subprocess.TimeoutExpired:server.kill();server.wait()
